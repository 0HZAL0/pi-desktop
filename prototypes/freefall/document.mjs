import {execFileSync,spawn} from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import supervise from '../../desktop/desktop-agent/process-group.cjs'
import {launch,environment} from './runtime.mjs'

export async function document({electron,variant},signal,stop){
  const system=path.join(environment.SystemRoot,'System32')
  const exe=electron?path.join(environment.LOCALAPPDATA,'Programs/Microsoft VS Code/Code.exe'):path.join(system,'notepad.exe')
  if(!electron&&/notepad\.exe/i.test(execFileSync(path.join(system,'tasklist.exe'),
    ['/fi','IMAGENAME eq notepad.exe','/fo','csv','/nh'],{windowsHide:true,encoding:'utf8',env:environment})))throw Error('已有记事本，拒绝连接')
  if(!fs.existsSync(exe))throw Error('未安装测试程序')
  signal.throwIfAborted()
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-ff-doc-'))
  const name=path.basename(dir)+'.txt',file=path.join(dir,name)
  const record=variant?'测试资料 编号 672 仓库 西安 城市 天津':'测试资料 城市 杭州 记录 157'
  fs.writeFileSync(file,electron?record:'')
  const args=[file]
  if(electron){
    const profile=path.join(dir,'data')
    fs.mkdirSync(path.join(profile,'User'),{recursive:true})
    fs.writeFileSync(path.join(profile,'User/settings.json'),JSON.stringify({'editor.accessibilitySupport':'on',
      'update.mode':'none','telemetry.telemetryLevel':'off','workbench.startupEditor':'none','chat.disableAIFeatures':true}))
    args.unshift('--user-data-dir='+profile,'--extensions-dir='+path.join(dir,'extensions'),'--new-window',
      '--disable-extensions','--skip-welcome','--skip-release-notes','--force-renderer-accessibility')
  }
  const child=spawn(exe,args,{env:environment,stdio:'ignore',cwd:dir})
  let closing=false,reader
  child.on('error',()=>stop(Error('测试程序未启动')))
  const done=new Promise(resolve=>child.once('close',resolve))
  child.once('exit',()=>{if(!closing)stop(Error('专用文档进程已退出'))})
  supervise(child)
  async function close(){
    closing=true
    await reader?.close()
    if(child.exitCode===null)child.kill()
    await done
    await wait(180)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
  }
  try{
    reader=launch(path.join(system,'WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('./document.ps1',import.meta.url)),
        '-Launcher',String(child.pid),'-Name',name,...(electron?['-Code']:[])],stop)
    const initial=await reader.call()
    return {close,name,pid:initial.pid,async observe(){
      signal.throwIfAborted()
      const state=await reader.call({op:'read'})
      if(electron&&state.text!==record)throw Error('测试文件正文范围无法核实')
      return {text:state.text,version:state.text,items:electron||state.text?[]:[{kind:'fill',label:'记事本空白正文'}],
        evidence:{elements:state.items}}
    },async act(item,text){
      signal.throwIfAborted()
      if(electron||item.kind!=='fill'||!/^[\p{L}\p{N}][\p{L}\p{N} .-]{0,78}$/u.test(text))throw Error('未授权操作')
      const state=await reader.call({op:'fill',text})
      if(state.text!==text)throw Error('回读不符')
    }}
  }catch(e){await close();throw e}
}
