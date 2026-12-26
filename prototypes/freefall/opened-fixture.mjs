import {spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {environment,launch} from './runtime.mjs'
import {document} from './document.mjs'
import supervise from '../../desktop/desktop-agent/process-group.cjs'
const root=fileURLToPath(new URL('../../',import.meta.url))

export async function fixture(kind,signal,stop){
  if(kind.startsWith('excel')){
    const shell=launch(path.join(environment.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile','-NonInteractive','-File',path.join(root,'prototypes/freefall/sheet.ps1'),'-Triple',...(kind==='excel'?[]:['-SelectRange']),...(kind==='excelGrid'?['-Grid']:[])],stop)
    try{
      const {pid,hwnd}=await shell.call()
      return {pid,shrink:()=>shell.call({op:'shrink'}),matches:w=>w.pid===pid&&w.window===hwnd,close:shell.close,read:async()=>{const {values}=await shell.call({op:'read'});return kind==='excelGrid'?values.slice(0,2).join('|')+';'+values.slice(2).join('|'):kind==='excelRow'?values.join('|'):values[0]}}
    }catch(e){await shell.close();throw e}
  }
  if(kind==='notepad'){
    const doc=await document({},signal,stop)
    return {pid:doc.pid,name:doc.name,matches:w=>w.title.includes(doc.name)&&w.pid===doc.pid,close:doc.close,read:async()=> (await doc.observe()).text}
  }
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-ff-existing-'))
  const exe=kind==='edge'?path.join(environment['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe'):
    path.join(environment.ProgramFiles,'Google/Chrome/Application/chrome.exe')
  const child=spawn(exe,['--user-data-dir='+dir,'--no-first-run','--no-default-browser-check','--disable-extensions',
    '--disable-sync','--disable-background-networking','--force-renderer-accessibility','--lang=en-US',
    '--window-size=1220,900','https://www.selenium.dev/selenium/web/web-form.html'],
    {env:environment,windowsHide:false,stdio:'ignore'})
  child.on('error',()=>stop(Error('浏览器启动失败')))
  const done=new Promise(resolve=>child.once('close',resolve))
  supervise(child)
  return {pid:child.pid,matches:w=>w.pid===child.pid&&/Web form/i.test(w.title),close:async()=>{
    if(child.exitCode===null)child.kill()
    await done
    await wait(400)
    fs.rmSync(dir,{force:true,recursive:true,maxRetries:6})
  }}
}
