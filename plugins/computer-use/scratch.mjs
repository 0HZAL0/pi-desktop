// Disposable Windows editor fixtures. No user profiles or previously running editors are targeted.
import * as c from '@trycua/cua-driver'
import {structuredLine} from './fields.mjs'
import {pointInFrame} from './pointer.mjs'
import {spawn,execFileSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export async function openDocument({electron,variant,baseline},signal,io,pointer){
  const exe=electron?path.join(process.env.LOCALAPPDATA,'Programs/Microsoft VS Code/Code.exe'):
    path.join(process.env.SystemRoot,'System32/notepad.exe')
  if(!fs.existsSync(exe))throw Error('测试软件未安装')
  if(!electron&&/notepad\.exe/i.test(execFileSync(path.join(process.env.SystemRoot,'System32/tasklist.exe'),
    ['/fi','IMAGENAME eq notepad.exe','/fo','csv','/nh'],{windowsHide:true,encoding:'utf8'})))throw Error('检测到已有记事本，不接管')
  signal.throwIfAborted()
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-cu-test-'))
  const session=path.basename(dir)
  const name=session+'.txt',file=path.join(dir,name)
  const record=variant==='shipment'?'测试资料 编号 451 发货地 大连 收货地 成都 城市 北京':
    variant?'测试资料 编号 672 仓库 西安 城市 天津':'测试资料 城市 杭州 记录 157'
  fs.writeFileSync(file,electron?record:'')
  const args=[file]
  if(electron){
    fs.mkdirSync(path.join(dir,'data/User'),{recursive:true})
    fs.writeFileSync(path.join(dir,'data/User/settings.json'),JSON.stringify({
      'workbench.startupEditor':'none','workbench.tips.enabled':false,'update.mode':'none',
      'telemetry.telemetryLevel':'off','editor.accessibilitySupport':'on','chat.disableAIFeatures':true,
      'window.restoreWindows':'none','workbench.welcomePage.walkthroughs.openOnInstall':false
    }))
    args.unshift('--new-window','--disable-extensions','--user-data-dir='+path.join(dir,'data'),
      '--extensions-dir='+path.join(dir,'extensions'),'--force-renderer-accessibility','--skip-welcome','--skip-release-notes')
  }
  const driver=c.CuaDriver.create()
  // Electron's fork may set ELECTRON_RUN_AS_NODE. A new VS Code window needs
  // the GUI runtime, and must not inherit any of the worker's IPC flags.
  const env=Object.fromEntries(['SystemRoot','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)']
    .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  const child=spawn(exe,args,{stdio:'ignore',cwd:dir,env})
  child.on('error',()=>{})
  const exited=new Promise(resolve=>child.once('close',resolve))
  let window,owner=child.pid
  function notepadProcess(script){
    return execFileSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true,timeout:5000}).trim()
  }
  async function windowsFor(pid){
    const {windows}=await driver.listWindows(c.ListWindowsInput.new({pid,onScreenOnly:false}),{signal})
    return windows.filter(w=>w.pid===pid&&w.isOnScreen&&w.title&&w.appName.toLowerCase()===path.basename(exe).toLowerCase())
  }
  const matches=async()=>{
    signal.throwIfAborted()
    if(!child.pid||child.exitCode!==null)throw Error('编辑器启动器已退出，无法绑定独立实例')
    return windowsFor(owner)
  }
  async function close(){
    if(child.pid&&child.exitCode===null&&electron)child.kill()
    if(!electron&&window&&child.exitCode===null){
      const {windows}=await driver.listWindows(c.ListWindowsInput.new({pid:owner,onScreenOnly:false}))
      const shown=windows.filter(w=>w.isOnScreen&&w.title)
      if(shown.length===1&&shown[0].windowId===window.windowId&&shown[0].title.includes(session)){
        notepadProcess(`$p=Get-Process -Id ${owner};if($p.MainWindowTitle -like '*${session}*' -and !$p.MainWindowTitle.StartsWith('*')){$p.CloseMainWindow()}`)
      }
    }
    try{await driver.endSession(c.EndSessionInput.new({session}))}finally{
      await driver.shutdown()
      driver.uniffiDestroy()
      await Promise.race([exited,delay(2000,null,{ref:false})])
      if(child.exitCode!==null||child.signalCode!==null)
        fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:300})
    }
  }
  try{
    await driver.startSession(c.StartSessionInput.new({session}))
    for(let i=0;i<60&&!window;i++){
      await delay(300,null,{signal})
      if(!electron&&owner===child.pid&&i%4===2){
        const id=Number(notepadProcess(`(Get-CimInstance Win32_Process -Filter "Name='Notepad.exe' AND ParentProcessId=${child.pid}").ProcessId`))
        if(Number.isSafeInteger(id)&&id>0&&(await windowsFor(id)).some(w=>w.title.includes(session)))owner=id
      }
      const list=await matches()
      if(list.length===1&&list[0].title.includes(session))window=list[0]
    }
    if(!window)throw Error('无法确认新建的文档窗口')
    const identity={pid:owner,windowId:window.windowId}
    async function read(menuOpen=false,phase='move'){
      const list=await matches()
      // WinUI exposes the File menu as an extra top-level popup. Still address only
      // the original document, and check the menu belongs to its accessibility tree.
      if(list.length>(menuOpen?2:1)||!list.some(w=>w.windowId===identity.windowId&&w.title.includes(session)))
        throw Error('文档窗口已变化')
      const state=await driver.getWindowState(c.GetWindowStateInput.new({...identity,session,
        includeAccessibilityTree:true,includeScreenshot:false,maxElements:800}),{signal})
      if(state.pid!==identity.pid||state.windowId!==identity.windowId)throw Error('编辑器身份已变化')
      const rows=state.elements.filter(e=>!e.isPassword)
      if(electron){
        const line=rows.flatMap(e=>[e.value,e.label]).find(t=>t?.includes('测试资料'))
        if(!line)return null
        pointInFrame(pointer,rows.find(e=>e.value===line||e.label===line)?.frame,phase,true)
        const visible=line.slice(0,100)
        return baseline?visible:structuredLine(visible)
      }
      if(rows.filter(e=>e.role==='TabItem').length>1)throw Error('记事本中存在其他标签页')
      const docs=rows.filter(e=>e.role==='Document')
      if(docs.length!==1)return null
      if(!menuOpen)pointInFrame(pointer,docs[0].frame,phase,true)
      return (docs[0].value??'').trimEnd()
    }
    return {close,async observe(){
      for(let i=0;i<12;i++){
        const text=await read()
        if(text!==null)return {text,version:text,items:electron||text?[]:[{kind:'fill',label:'临时空白记事本正文',lowRisk:true}]}
        await delay(400,null,{signal})
      }
      throw Error('无法读取独立正文')
    },async act(item,text,abort){
      if(electron||item.kind!=='fill'||await read(false,'fill')!=='')throw Error('记事本不可写')
      abort.throwIfAborted()
      if(io)await io.send(identity,{action:'type_text',text},abort)
      else await driver.typeText(c.TypeTextInput.new({target:c.ActionTarget.Window.new(identity),session,text}),{signal:abort})
      await delay(750,null,{signal:abort})
      if(await read()!==text)throw Error('记事本内容未核实')
      for(const labels of [['文件','File'],['保存','Save']]){
        if(await read(labels[0]==='保存')!==text)throw Error('保存前正文已变化')
        const state=await driver.getWindowState(c.GetWindowStateInput.new({...identity,session,
          includeAccessibilityTree:true,includeScreenshot:false,maxElements:600}),{signal:abort})
        const buttons=state.elements.filter(e=>e.role==='MenuItem'&&labels.includes(e.label)&&e.elementToken)
        if(buttons.length!==1)throw Error('未找到唯一菜单项')
        pointInFrame(pointer,buttons[0].frame,'click')
        abort.throwIfAborted()
        const result=await driver.click(c.ClickInput.new({target:c.ActionTarget.Window.new(identity),session,
          position:c.ClickPosition.Element.new({elementToken:buttons[0].elementToken}),
          deliveryMode:c.InputDeliveryMode.Background}),{signal:abort})
        if(result.isError)throw Error('菜单操作未核实')
        await delay(300,null,{signal:abort})
      }
      await delay(500,null,{signal:abort})
      if(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')!==text)throw Error('记事本重新读档不符')
    }}
  }catch(e){await close().catch(()=>{});throw e}
}
