// Two independent Electron processes, one disposable profile and a loopback model.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.versions.electron){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-prefs-'))
  for(const phase of ['save','restore']){
    const result=require('node:child_process').spawnSync(require('electron'),[__filename,'--smoke',phase],{
      timeout:120000,windowsHide:true,encoding:'utf8',env:{...process.env,PI_TEST_QUOTES:dir}
    })
    if(result.error)throw result.error
    console.log(result.stdout)
    assert.equal(result.status,0,result.stderr)
    assert.ok(result.stdout.includes('PASS '+phase))
  }
}else{
  const {app}=require('electron')
  const phase=process.argv.at(-1),dir=process.env.PI_TEST_QUOTES
  assert.ok(process.argv.includes('--smoke')&&['save','restore'].includes(phase))
  assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()))
  assert.match(path.basename(dir),/^pi-test-prefs-\w{6}$/)
  if(phase==='restore')app.once('browser-window-created',(_,win)=>win.setContentSize(760,550))
  const setPath=app.setPath.bind(app)
  app.setPath=(key,value)=>setPath(key,key==='userData'?dir:value)
  require('../desktop/smoke.cjs').check=async win=>{
    const js=s=>win.webContents.executeJavaScript(s)
    async function wait(s){
      for(let i=0;i<350;i++){if(await js(s))return;await new Promise(r=>setTimeout(r,70))}
      throw Error(s+' '+await js("document.body.innerText.slice(-350)"))
    }
    try{
      await wait('ready&&!!model')
      const ids=path.join(dir,'quote-ids.json')
      if(phase==='save'){
        await js("openChat(null,0,info.root)")
        await js("input.value='保留原文 68409';void submit()")
        await wait("ready&&!!chat.title&&!busy&&!submitting&&!!document.querySelector('.question[data-message-key]')")
        const source=await js('chat.id')
        await js("openChat(null,1,info.root)")
        await js("chatFinder.open(true);by('filter').value='68409';by('filter').oninput()")
        await wait("!!document.querySelector('.finder-match button')")
        await js("document.querySelector('.finder-match button').click()")
        await wait("files.length===1&&!files[0].pending")
        await js("modal.close();input.value='重新核对';void submit()")
        await wait("ready&&!!chat.title&&!busy&&!submitting&&files.length===0")
        const target=await js("chat.id")
        assert.notEqual(target,source)
        const wire=JSON.stringify(require('../desktop/smoke.cjs').lastRequest().messages)
        assert.ok(!wire.includes(source)&&!wire.includes('quoteRef')&&wire.includes('重新核对'))
        await js("openChat(null,0,info.root)")
        for(let i=0;i<8;i++){
          await js("input.value='长会话测试 "+i+" '+ '独立测试数据 '.repeat(160);void submit()")
          await wait("ready&&!!chat.title&&!busy&&!submitting&&input.value===''")
        }
        await wait('feed.scrollHeight>feed.clientHeight*2')
        const longId=await js('feed.scrollTop=0;chat.id')
        await js("openChat(null,0,info.root)")
        await js("localStorage.piBrowserWidth='900'")
        fs.writeFileSync(ids,JSON.stringify({source,target,longId}))
        console.log('PASS save cross-mode quote, no local pointer in provider messages')
      }else{
        assert.ok(await js('innerWidth<1000'))
        assert.equal(await js('localStorage.piBrowserWidth'),'900')
        console.log('PASS narrow startup preserves preferred browser width')
        const {source,target,longId}=JSON.parse(fs.readFileSync(ids))
        await js('openChat('+JSON.stringify(longId)+')')
        await wait('ready&&!opening&&feed.scrollHeight>feed.clientHeight*2')
        await delay(600)
        assert.ok(await js('distanceToEnd()<4'),'history should open at bottom')
        console.log('PASS long history opens at latest after cold restart')
        await js('openChat('+JSON.stringify(target)+',1,info.root,false,true,{navigate:true})')
        await wait("!!document.querySelector('.sent-file button')")
        assert.ok(await js("document.querySelector('.sent-file pre').textContent.includes('68409')"))
        await js("document.querySelector('.sent-file summary').click();document.querySelector('.sent-file button').click()")
        await wait("!!document.querySelector('.reference-jump')")
        await js("document.querySelector('.reference-jump').click()")
        await wait("ready&&!opening&&chat.mode===0&&!!document.querySelector('.source-hit')")
        assert.equal(await js("chat.id"),source)
        console.log('PASS restore sent quote, preview, version and jump to original chat')
      }
      app.exit(0)
    }catch(e){console.error(e);app.exit(1)}
  }
  require('../desktop/main.cjs')
}
