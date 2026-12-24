import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import * as c from '@trycua/cua-driver'

export function tableValues(text){
  let rows
  try{rows=JSON.parse(text)}catch{}
  if(!Array.isArray(rows)||rows.length!==2||rows.some(row=>!Array.isArray(row)||row.length!==2||
    row.some(value=>typeof value!=='string'||!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,26}$/u.test(value)))){
    throw Error('请提供两行两列的 JSON 字符串数组，仅限短文本，不允许公式')
  }
  return rows.flat()
}

export async function openExcel(signal,io,table=false,pointer){
  const shell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe')
  const session='pi-cu-'+randomUUID().slice(0,8)
  const driver=c.CuaDriver.create()
  const child=spawn(shell,['-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('excel-fixture.ps1',import.meta.url)),...table?['-Table']:[]],{
    windowsHide:true,env:Object.fromEntries(['SystemRoot','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)']
      .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))})
  child.stdin.on('error',()=>{})
  child.on('error',()=>{})
  child.stderr.resume()
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  const exited=new Promise(resolve=>child.once('close',resolve))
  async function close(){
    child.stdin.end('exit\n')
    try{
      await driver.endSession(c.EndSessionInput.new({session}))
    }finally{
      await driver.shutdown()
      driver.uniffiDestroy()
      await Promise.race([exited,delay(5000,null,{ref:false})])
    }
  }
  async function state(first=false,command='read'){
    signal.throwIfAborted()
    if(!first)child.stdin.write(command+'\n')
    const {value}=await Promise.race([lines.next(),delay(18000,{}, {signal,ref:false})])
    if(!value)throw Error('无法读取独立 Excel 工作簿')
    return JSON.parse(value)
  }
  try{
    const initial=await state(true)
    const {pid,caption}=initial
    const windowId=BigInt(initial.windowId)
    const target=c.ActionTarget.Window.new({pid,windowId})
    await driver.startSession(c.StartSessionInput.new({session}))
    const check=async (command,phase='move')=>{
      const current=await state(false,command)
      const {windows}=await driver.listWindows(c.ListWindowsInput.new({pid,onScreenOnly:false}),{signal})
      if(!windows.some(w=>w.windowId===windowId&&w.pid===pid&&w.appName.toLowerCase()==='excel.exe'&&
        w.title.includes(caption))||current.windowId!==initial.windowId||current.pid!==pid)
        throw Error('工作簿已变化')
      signal.throwIfAborted()
      if(pointer)pointer(Number.isFinite(current.x)&&Number.isFinite(current.y)?
        {x:current.x,y:current.y,phase}:null)
      return current
    }
    if(table){
      const equals=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
      const key=async(key,abort)=>{
        abort.throwIfAborted()
        const status=await driver.pressKey(c.PressKeyInput.new({target,session,key}),{signal:abort})
        if(status.isError)throw Error('工作表按键未核实')
        await delay(200,null,{signal:abort})
      }
      return {close,async observe(){
        const {values,address,saved,cells}=await check()
        return {text:JSON.stringify({range:'A1:B2',values,saved}),version:JSON.stringify([values,address,cells,saved]),
          items:!saved&&address==='$A$1'&&cells===4&&values.every(v=>!v)?[
            {kind:'fill',label:'工作表 A1:B2。text 为两行两列 JSON 数组，四个值均为字符串，按行排列，写入后自动核对临时副本。',lowRisk:true}]:[]}
      },async act(item,raw,abort){
        if(item.kind!=='fill')throw Error('只能填写表格')
        const values=tableValues(raw)
        const expected=['','','','']
        for(const [i,address] of ['$A$1','$B$1','$A$2','$B$2'].entries()){
          const current=await check(undefined,'fill')
          if(current.address!==address||current.cells!==4||!equals(current.values,expected))throw Error('目标单元格已变化')
          abort.throwIfAborted()
          const result=await driver.typeText(c.TypeTextInput.new({target,session,text:values[i]}),{signal:abort})
          if(result.isError)throw Error('单元格输入未核实')
          await key(i%2?'enter':'tab',abort)
          expected[i]=values[i]
          const updated=await check()
          if(!equals(updated.values,expected))throw Error('表格回读不一致')
          if(i===1&&updated.address==='$B$2')await key('left',abort)
        }
        abort.throwIfAborted()
        const final=await check('verify')
        if(!equals(final.saved,values))throw Error('表格副本重新打开后内容不符')
      }}
    }
    return {close,async observe(){
      const {value,address,cells}=await check()
      return {text:'A1='+value,version:JSON.stringify([value,address,cells]),
        items:address==='$A$1'&&!value&&cells===1?[{kind:'fill',label:'空白工作表 A1，限单行文本',lowRisk:true}]:[]}
    },async act(item,text,abort){
      const {address,value,cells}=await check(undefined,'fill')
      if(address!=='$A$1'||value||cells!==1||item.kind!=='fill'||!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,32}$/u.test(text))
        throw Error('需要空白工作簿和简短普通文本')
      abort.throwIfAborted()
      if(io)await io.send({pid,windowId},{action:'type_text',text},abort)
      else await driver.typeText(c.TypeTextInput.new({target,session,text}),{signal:abort})
      abort.throwIfAborted()
      if(io)await io.send({pid,windowId},{action:'key',key:'enter'},abort)
      else await driver.pressKey(c.PressKeyInput.new({target,session,key:'enter'}),{signal:abort})
      await delay(350,null,{signal:abort})
      const current=await check()
      if(current.value!==text||current.cells!==1)throw Error('Excel 单元格回读不一致')
    }}
  }catch(e){await close();throw e}
}
