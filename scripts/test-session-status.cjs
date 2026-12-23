const {app,ipcMain}=require('electron')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('仅允许临时配置')
const smoke=require('../desktop/smoke.cjs')
const handle=ipcMain.handle.bind(ipcMain),opens=[]
let startup=true,block,failNext=false,reuse,snapshot
const processes=require('node:child_process'),spawn=processes.spawn
let exitNext=false
processes.spawn=(exe,args,options)=>{
  if(exitNext&&args?.includes('rpc')){
    exitNext=false
    return spawn(exe,['-e',"console.error('模拟引擎退出 token=fixture-private');process.exit(1)"],options)
  }
  return spawn(exe,args,options)
}
ipcMain.handle=(name,handler)=>handle(name,name!=='pi'?handler:async(e,method,arg)=>{
  if(method==='startup'&&startup){startup=false;throw Error('模拟启动配置不可用')}
  if(method!=='open')return handler(e,method,arg)
  opens.push(arg)
  if(block)await block.promise
  if(failNext){failNext=false;throw Error('模拟工作目录不可访问')}
  // Only reuse a response when reopening the very same test session.
  if(reuse){assert.equal(snapshot.chat.id,arg.id);return snapshot}
  snapshot=await handler(e,method,arg)
  return snapshot
})
smoke.check=async win=>{
  assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
  const wc=win.webContents,js=s=>wc.executeJavaScript(s)
  const dir=path.resolve('dist/session-status-qa',process.argv.includes('--smoke-dark')?'dark':'light')
  fs.mkdirSync(dir,{recursive:true})
  const shot=async name=>{await delay(300);fs.writeFileSync(path.join(dir,name+'.png'),(await wc.capturePage()).toPNG())}
  const wait=async s=>{
    for(let i=0;i<240;i++){if(await js(s))return;await delay(50)}
    throw Error('timeout '+s)
  }
  const text="by('session-status').textContent"
  const retry="$('#session-status button')"
  const silent="!by('session-status').childElementCount&&!by('session-status').offsetHeight"
  const loading=text+"==='正在准备会话…'"
  const start=async()=>{
    block=Promise.withResolvers()
    await js("window.started=performance.now();void openChat(chat.title?chat.id:null,chat.mode,chat.folder,true,false)")
  }
  const release=()=>{block.resolve();block=null}
  try{
    win.setSize(960,650)
    await wait("typeof opening!=='undefined'&&!!"+retry)
    assert.equal(await js(text),'会话准备失败 · 模拟启动配置不可用重试')
    await shot('startup')
    block=Promise.withResolvers()
    await js(retry+".click()")
    await wait("opening&&"+loading)
    release()
    await wait('ready&&!opening&&'+silent)
    assert.equal(opens.length,1)
    console.log('PASS startup failure, one retry, delayed status removed')
    await js("input.value='模拟历史会话';input.oninput();submit()")
    await wait("!busy&&ready&&article.innerText.includes('Hello Pi')")
    const request=smoke.lastRequest()
    await js('openChat(chat.id)')
    await js("input.value='保留的草稿';input.oninput();addFiles([new File(['文本'],'草稿.txt')]).then(()=>true)")
    await wait("files.length===1")
    await delay(320)
    const top="by('box').getBoundingClientRect().top"
    const initial=await js(top)
    reuse=true
    await js("window.seen=[];new MutationObserver(()=>seen.push("+text+")).observe(by('session-status'),{subtree:true,childList:true});void openChat(chat.id,chat.mode,chat.folder,true,false)")
    await wait('ready&&!opening')
    await delay(1150)
    assert.deepEqual(await js('seen'),[])
    assert.equal(await js(top),initial)
    assert.ok(await js("!document.body.innerText.includes('正在连接')"))
    console.log('PASS quick open, unchanged composer position, no late status')
    await start()
    await delay(700)
    assert.ok(await js(silent))
    assert.equal(await js(top),initial)
    await wait(loading)
    assert.ok(await js('performance.now()-started>=990'))
    await shot('slow')
    assert.ok(await js("!ready&&by('send').disabled"))
    release()
    await wait('ready&&'+silent)
    assert.equal(await js(top),initial)
    console.log('PASS one second threshold, slow success, layout restored')
    reuse=false
    failNext=true
    await js('void switchMode(2)')
    await wait("!opening&&!!"+retry)
    assert.equal(await js(text),'会话准备失败 · 模拟工作目录不可访问重试')
    assert.ok(await js("!ready&&input.value==='保留的草稿'&&files[0].name==='草稿.txt'"))
    const target=opens.at(-1),before=opens.length
    block=Promise.withResolvers()
    await js("window.btn="+retry+";btn.focus();btn.click();btn.click()")
    await wait('opening&&'+loading)
    assert.equal(opens.length,before+1)
    assert.deepEqual(opens.at(-1),target)
    release()
    await wait("ready&&chat.mode===2&&"+silent)
    assert.ok(await js("!input.value&&!files.length&&document.activeElement===input"))
    await js("switchMode(0)")
    await wait("ready&&chat.mode===0&&"+silent)
    assert.ok(await js("input.value==='保留的草稿'&&files[0]?.name==='草稿.txt'"))
    console.log('PASS error detail, one click retry, target mode and draft isolation')
    await js("features.set('runStatus',false);applyFeatures()")
    failNext=true
    await start()
    await delay(1320)
    assert.ok(await js(silent))
    release()
    await wait("!opening&&!!"+retry)
    win.setSize(760,550)
    await shot('error')
    assert.ok(await js("by('session-status').scrollWidth<=by('session-status').clientWidth"))
    await js(retry+".click()")
    await wait('ready&&'+silent)
    assert.equal(smoke.lastRequest(),request)
    console.log('PASS hidden run status, errors still actionable, narrow window, no model requests')
    exitNext=true
    await js('openChat(chat.id)')
    await wait('!opening&&!!'+retry)
    assert.match(await js(text),/模拟引擎退出/)
    assert.doesNotMatch(await js(text),/fixture-private/)
    assert.equal(await js("by('notice').textContent"),'')
    await js(retry+".click()")
    await wait('ready&&'+silent)
    assert.ok(await js("input.value==='保留的草稿'&&files[0]?.name==='草稿.txt'"))
    assert.equal(smoke.lastRequest(),request)
    console.log('PASS engine exit, redacted error, no duplicate notice, retry without resending')
    app.exit(0)
  }catch(e){console.error(e,await js("document.body.innerText.slice(-450)"));await shot('failure');app.exit(1)}
}
require('../desktop/main.cjs')
