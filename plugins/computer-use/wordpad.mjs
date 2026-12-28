import {spawn} from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import * as c from '@trycua/cua-driver'
import {pointInFrame} from './pointer.mjs'

// Scratch documents only. Never attach to an existing editor or send global keystrokes.
export async function openWordPad(signal,io,pointer){
  const name='pi-cu-'+randomUUID().slice(0,8)
  const exe=path.join(process.env.ProgramFiles,'Windows NT','Accessories','wordpad.exe')
  if(!fs.existsSync(exe))throw Error('此系统没有写字板')
  const driver=c.CuaDriver.create()
  const child=spawn(exe,[],{stdio:'ignore',env:Object.fromEntries(
    ['SystemRoot','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles']
      .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))})
  child.on('error',()=>{})
  const session=name
  let window,closed=false
  async function close(){
    if(closed)return
    closed=true
    if(child.exitCode===null)child.kill()
    try{await driver.endSession(c.EndSessionInput.new({session}))}finally{
      await driver.shutdown()
      driver.uniffiDestroy()
    }
  }
  async function bound(){
    signal.throwIfAborted()
    if(!child.pid||child.exitCode!==null)throw Error('测试程序已退出')
    const {windows}=await driver.listWindows(c.ListWindowsInput.new({pid:child.pid,onScreenOnly:false}))
    return windows.filter(w=>w.pid===child.pid&&w.appName.toLowerCase()==='wordpad.exe'&&w.isOnScreen&&w.title)
  }
  try{
    await driver.startSession(c.StartSessionInput.new({session}))
    for(let i=0;i<40&&!window;i++){
      await delay(150,null,{signal})
      const list=await bound()
      if(list.length===1&&list[0].title.includes(' - '))window=list[0]
    }
    if(!window)throw Error('无法绑定独立写字板实例')
    const identity={pid:child.pid,windowId:window.windowId}
    async function check(){
      const list=await bound()
      if(list.length!==1||list[0].windowId!==identity.windowId||list[0].title!==window.title)throw Error('窗口已变化')
      signal.throwIfAborted()
    }
    async function read(phase='move'){
      await check()
      const state=await driver.getWindowState(c.GetWindowStateInput.new({...identity,session,
        includeAccessibilityTree:true,includeScreenshot:false,maxElements:250}),{signal})
      if(state.pid!==identity.pid||state.windowId!==identity.windowId)throw Error('窗口已变化')
      const docs=state.elements?.filter(e=>e.role==='Document'&&!e.isPassword)
      if(docs?.length!==1)throw Error('没有唯一可读的正文控件')
      pointInFrame(pointer,docs[0].frame,phase,true)
      return (docs[0].value??'').replace(/\r\n?/g,'\n').trimEnd()
    }
    return {close,async observe(){
      const text=await read()
      return {version:JSON.stringify([window.title,text]),text,items:text?[]:
        [{kind:'fill',label:'空白写字板正文，只能填写一次',lowRisk:true}]}
    },async act(item,text,abort){
      if(item.kind!=='fill'||await read('fill'))throw Error('目标不再为空')
      await check()
      abort.throwIfAborted()
      if(io)await io.send(identity,{action:'type_text',text},abort)
      else await driver.typeText(c.TypeTextInput.new({session,target:c.ActionTarget.Window.new(identity),text}),{signal:abort})
      // UIA may lag a completed background input. Retry only observation,
      // and stop immediately for any change other than the expected prefix.
      const expected=text.trimEnd()
      for(let i=0;i<20;i++){
        await delay(150,null,{signal:abort})
        const actual=await read()
        if(actual===expected)return
        if(!expected.startsWith(actual))break
      }
      throw Error('正文回读不一致')
    }}
  }catch(e){await close().catch(()=>{});throw e}
}
