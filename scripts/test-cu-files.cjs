// Isolated, local Windows integration test. No provider or existing editor profile.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {spawn}=require('node:child_process')
const {setTimeout:delay}=require('node:timers/promises')
const {env}=require('./cu-office-real.cjs')
const {createSession}=require('../desktop/cu/chat.cjs')
const {startWorker}=require('../desktop/cu/host.cjs')
async function main(){
  assert.ok(process.argv.includes('--scratch'),'Requires --scratch')
  const exe=path.join(process.env.LOCALAPPDATA,'Programs/Microsoft VS Code/Code.exe')
  assert.ok(fs.existsSync(exe),'需要 VS Code 用户安装版')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cu-file-check-'))
  const input=path.join(dir,'source.txt'),report=path.join(dir,'report.txt')
  const marker=path.basename(dir)
  const original='原稿 '+randomUUID(),text='已核对 '+randomUUID()
  const files=path.join(dir,'data/User')
  fs.mkdirSync(files,{recursive:true})
  fs.writeFileSync(path.join(files,'settings.json'),JSON.stringify({
    'workbench.startupEditor':'none','update.mode':'none','telemetry.telemetryLevel':'off',
    'editor.accessibilitySupport':'on','chat.disableAIFeatures':true,'window.restoreWindows':'none',
    'workbench.welcomePage.walkthroughs.openOnInstall':false,'files.hotExit':'off','files.autoSave':'off',
    'window.title':'${activeEditorShort} - '+marker+' - ${dirty}'
  }))
  fs.writeFileSync(input,original)
  const child=spawn(exe,['--new-window','--disable-extensions','--user-data-dir='+path.join(dir,'data'),
    '--extensions-dir='+path.join(dir,'extensions'),'--force-renderer-accessibility','--skip-welcome','--skip-release-notes',input],
    {stdio:'ignore',cwd:dir,env})
  let session
  function chat(instruction){
    session?.stop()
    session=createSession({instruction,level:'full',model:{id:'local'},execPath:process.execPath,
      valid:()=>child.exitCode===null,open:async()=>path.resolve('plugins/computer-use'),
      begin:()=>new AbortController(),end(){}},{
      show:async()=>()=>{},pick:async()=>{throw Error('没有唯一目标')},
      start:async opts=>{
        const worker=await startWorker(opts)
        let found
        return {...worker,async run(step){
          if(step.action==='list'){
            const all=await worker.run(step)
            found=all.filter(w=>w.pid===child.pid&&w.title.includes(marker)&&w.app.toLowerCase()==='code.exe')
            return found
          }
          if(step.action==='bind')assert.ok(found.some(w=>w.index===step.index))
          return worker.run(step)
        }}
      }
    })
  }
  const run=async (action,params)=>JSON.parse(await session.run({action,...params}))
  try{
    await delay(6000)
    chat('请在 VS Code 中另存为“'+report+'”')
    assert.ok((await run('select',{query:'VS Code'})).window.includes('source.txt'))
    await run('hotkey',{keys:'Ctrl+A'})
    await run('type_text',{text:'初稿'})
    const saved=await run('save_file',{path:report})
    assert.equal(saved.savedBytes,Buffer.byteLength('初稿'))
    assert.ok(saved.window.includes('report.txt'))
    assert.equal(fs.readFileSync(report,'utf8'),'初稿')
    session.stop()
    await delay(1200)
    chat('在 VS Code 中修改并保存当前文件，然后打开“'+input+'”，再打开“'+report+'”')
    assert.ok((await run('select',{query:'VS Code'})).window.includes('report.txt'))
    await run('hotkey',{keys:'Ctrl+A'})
    await run('type_text',{text})
    await run('save_file')
    assert.equal(fs.readFileSync(report,'utf8'),text)
    assert.ok((await run('open_file',{path:input})).window.includes('source.txt'))
    const reopen=await run('open_file',{path:report})
    assert.ok(reopen.window.includes('report.txt'))
    assert.ok(JSON.stringify(reopen.items).includes(text),'未从重新打开的编辑器读到正确文字')
    assert.equal(fs.readFileSync(input,'utf8'),original)
    console.log('PASS VS Code 另存为、中文输入、Ctrl+S、重新打开回读，原稿不变')
  }finally{
    session?.stop()
    if(child.exitCode===null)child.kill()
    await delay(800)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:300})
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1})
