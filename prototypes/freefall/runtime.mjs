import {spawn} from 'node:child_process'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createInterface} from 'node:readline'
import {setTimeout as wait} from 'node:timers/promises'
import supervise from '../../desktop/desktop-agent/process-group.cjs'

const bin=fileURLToPath(new URL('../../dist/freefall-rust/target/release/pi-freefall.exe',import.meta.url))
export const environment=Object.fromEntries(['SystemRoot','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)']
  .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))

// A private Excel COM server can be slow to create its first workbook.
// Never extend the deadline for an operation sent after startup.
export function responseTimeout(args,data){
  const script=args.indexOf('-File')
  return data===undefined&&script>=0&&path.basename(args[script+1]||'').toLowerCase()==='sheet.ps1'?60000:15000
}
export function launch(file,args,stop){
  const child=spawn(file,args,{stdio:['pipe','pipe','ignore'],windowsHide:!file.endsWith('wordpad.exe'),env:environment})
  const done=new Promise(resolve=>child.once('close',resolve))
  child.stdin.on('error',()=>{})
  child.once('error',()=>stop(Error('无法启动辅助进程')))
  let closing=false,expired=false
  child.once('exit',code=>{if(!closing)stop(Error(code===42?'已停止，双击 Esc':'辅助进程已退出'))})
  supervise(child)
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  return {child,async call(data){
    if(expired)throw Error('辅助进程响应超时，不可复用')
    const timeout=responseTimeout(args,data)
    if(data)child.stdin.write(JSON.stringify(data)+'\n')
    let timer,line
    try{
      line=await Promise.race([lines.next(),new Promise(resolve=>{
        timer=setTimeout(resolve,timeout)
        timer.unref()
      })])
    }finally{clearTimeout(timer)}
    if(!line){
      expired=true
      throw Error(data===undefined?'辅助进程启动超时':'辅助进程响应超时')
    }
    if(!line.value)throw Error('辅助进程未返回状态')
    const result=JSON.parse(line.value)
    if(result.error)throw Error(result.error)
    return result
  },async close(){
    closing=true
    child.stdin.end()
    if(!args.length||child.exitCode!==null)child.kill()
    await Promise.race([done,wait(3500,null,{ref:false})])
    if(child.exitCode===null)child.kill()
  }}
}

export async function native(scope,signal,stop){
  const guard=launch(bin,[],stop)
  let pad,sheet,initial,binding,revision
  const close=async()=>{
    await Promise.allSettled([pad?.close(),sheet?.close(),guard.close()])
  }
  try{
    if(scope.editor)pad=launch(path.join(environment.ProgramFiles,'Windows NT/Accessories/wordpad.exe'),[],stop)
    if(scope.excel){
      sheet=launch(path.join(environment.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
        ['-NonInteractive','-NoProfile','-File',fileURLToPath(new URL('./sheet.ps1',import.meta.url)),...(scope.triple?['-Triple']:[])],stop)
      initial=await sheet.call()
    }
    if(!pad&&!sheet)return {close}
    const pid=pad?.child.pid||initial.pid
    for(let i=0;i<30;i++){
      await wait(180,null,{signal})
      try{binding=await guard.call({op:'bind',pid,wordpad:!!pad});break}
      catch(e){if(i===29||!/ambiguous|popup|not wordpad|找不到/.test(e.message))throw e}
    }
    if(sheet&&initial.hwnd!==binding.hwnd)throw Error('Excel 窗口标识不一致')
    const label=pad?'临时写字板正文':scope.triple?'A1:C1，按顺序填三项，text 为三个字符串组成的 JSON 数组':'临时表格 A1'
    return {pid,close,async observe(){
      signal.throwIfAborted()
      const s=await guard.call({op:'observe'})
      if(s.hwnd!==binding.hwnd||!s.width||!s.height||!s.state)throw Error('原生窗口无法核实')
      revision=s.revision
      const values=pad?[s.text]:(await sheet.call({op:'read'})).values
      const text=pad?s.text:scope.triple?JSON.stringify(values):'A1='+values[0]
      return {text,items:values.every(v=>v==='')?[{kind:'fill',label}]:[],
        version:JSON.stringify([binding.hwnd,s.width,s.height,text]),evidence:{width:s.width,height:s.height,elements:s.elements}}
    },async act(item,text){
      if(item.kind!=='fill'||typeof text!=='string')throw Error('拒绝未授权的输入')
      const values=scope.triple?JSON.parse(text):[text]
      if(!Array.isArray(values)||values.length!==(scope.triple?3:1)||
        !values.every(v=>typeof v==='string'&&/^[\p{L}\p{N}][\p{L}\p{N} ._@-]{0,79}$/u.test(v)))throw Error('只允许普通短文本')
      await guard.call({op:'check'})
      signal.throwIfAborted()
      if(pad)await guard.call({op:'fill',text,revision})
      else await sheet.call({op:'fill',values})
    }}
  }catch(e){await close();throw e}
}
