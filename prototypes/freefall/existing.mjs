import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {environment} from './runtime.mjs'
import {lockDesktop} from './lock.mjs'
import {validate} from './control.mjs'
import {selectedTask} from './selected.mjs'
import supervise from '../../desktop/desktop-agent/process-group.cjs'

const file=fileURLToPath(new URL('./existing.ps1',import.meta.url))
function pipe(signal){
  signal.throwIfAborted()
  const child=spawn(path.join(environment.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-File',file],{stdio:['pipe','pipe','ignore'],windowsHide:true,env:environment})
  child.stdin.on('error',()=>{})
  child.on('error',()=>{})
  supervise(child)
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  const close=()=>{
    signal.removeEventListener('abort',close)
    child.stdin.end()
    if(child.exitCode===null&&!child.killed)child.kill()
  }
  signal.addEventListener('abort',close,{once:true})
  let busy=false
  return {close,async call(request){
    signal.throwIfAborted()
    if(busy||child.killed)throw Error('目标不可用')
    busy=true
    const timeout=setTimeout(close,18000)
    try{
      child.stdin.write(JSON.stringify(request)+'\n')
      const {value}=await lines.next()
      signal.throwIfAborted()
      if(!value)throw Error('窗口助手未响应')
      const row=JSON.parse(value)
      if(row.error)throw Error(row.error)
      return row
    }finally{clearTimeout(timeout);busy=false}
  }}
}
export async function openedWindows(signal=AbortSignal.timeout(12000)){
  const io=pipe(signal)
  try{return (await io.call({op:'list'})).windows}finally{io.close()}
}
export function validateExisting(info,index,action,text){
  if(info.kind==='code')throw Error('VS Code 仅允许预览或用作来源')
  if(!['inspect','background'].includes(action))throw Error('已有窗口仅允许观察和后台填写')
  validate(action,text)
  if(!Number.isInteger(index)||index<0||index>=(info.browser?info.fields.length:1))throw Error('请选择可用控件')
  if(info.kind==='excel'&&action==='background'){
    const rows=text.split(';').map(row=>row.split('|'))
    if(rows.length!==info.rows||rows.some(row=>row.length!==info.cols||
      row.some(s=>!/^[\p{L}\p{N}][\p{L}\p{N} ._@-]{0,79}$/u.test(s))))throw Error('请按选区行列输入纯文本，列用 | 分隔，行用英文分号分隔，不允许公式')
  }
}
export async function bindExisting(choice,signal){
  if(!['edge','chrome','excel','notepad','code'].includes(choice?.kind))throw Error('未知窗口类型')
  const io=pipe(signal)
  try{
    const bound=await io.call({op:'bind',choice})
    const browser=['edge','chrome'].includes(choice.kind)
    const info={...bound,browser,kind:choice.kind}
    let taken=false
    return {info,close:io.close,async append(rows){
      if(taken||info.append||info.kind!=='excel'||!Number.isInteger(rows)||rows<1||rows>10)throw Error('请指定追加行数 1–10')
      const result=await io.call({op:'append',rows})
      if(result.rows!==rows||result.cols!==info.cols||result.append!==true)throw Error('追加范围不匹配')
      Object.assign(info,result,{label:'追加到 '+result.label})
      return info
    },async probe(){
      if(taken||info.append||!['excel','notepad'].includes(info.kind))throw Error('无效目标')
      return io.call({op:'probe'})
    },async snapshot(){
      if(taken)throw Error('授权已使用')
      const {preview,truncated}=await io.call({op:'snapshot'})
      return {text:truncated?preview.slice(0,2000):preview,truncated}
    },async preview(external){
      if(taken)throw Error('授权已使用')
      taken=true
      external.throwIfAborted()
      const unlock=lockDesktop()
      external.addEventListener('abort',io.close,{once:true})
      try{
        const {preview}=await io.call({op:'preview'})
        external.throwIfAborted()
        return preview
      }finally{external.removeEventListener('abort',io.close);io.close();unlock()}
    },async select(index,action,text,external){
      if(taken)throw Error('授权已使用')
      taken=true
      validateExisting(info,index,action,text)
      external.throwIfAborted()
      const unlock=lockDesktop()
      const close=()=>{io.close();unlock();external.removeEventListener('abort',close)}
      external.addEventListener('abort',close,{once:true})
      try{
        const state=await io.call({op:'select',index})
        if(action==='background'&&!state.empty)throw Error('目标已有内容，拒绝覆盖')
        const target=browser?'web':choice.kind==='excel'?'excel':'editor'
        let sent=false
        const execute=async(_,op,value,active)=>{
          active.throwIfAborted()
          if(op==='inspect')return io.call({op:'read'})
          if(sent||op!=='background'||action!==op||value!==text)throw Error('未授权操作')
          sent=true
          try{return await io.call({op:'fill',text})}
          catch{throw Error('结果未核实，请检查目标，禁止自动重试')}
        }
        const task=selectedTask(choice,action,text,external,()=>{},execute,target)
        return {task,close,target,get sent(){return sent}}
      }catch(e){close();throw e}
    }}
  }catch(e){io.close();throw e}
}
