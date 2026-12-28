// Two independent Electron processes, one disposable profile and a loopback model.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.versions.electron){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-prefs-'))
  for(const phase of ['save','restore']){
    const result=require('node:child_process').spawnSync(require('electron'),[__filename,'--smoke',phase],{
      timeout:120000,windowsHide:true,encoding:'utf8',env:{...process.env,PI_TEST_PREFS:dir}
    })
    if(result.error)throw result.error
    console.log(result.stdout)
    assert.equal(result.status,0,result.stderr)
    assert.ok(result.stdout.includes('PASS '+phase))
  }
}else{
  const {app,BrowserWindow}=require('electron')
  const phase=process.argv.at(-1),dir=process.env.PI_TEST_PREFS
  assert.ok(process.argv.includes('--smoke')&&['save','restore'].includes(phase))
  assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()))
  assert.match(path.basename(dir),/^pi-test-prefs-\w{6}$/)
  const setPath=app.setPath.bind(app)
  app.setPath=(key,value)=>setPath(key,key==='userData'?dir:value)
  const smoke=require('../desktop/smoke.cjs'),setup=smoke.setup
  smoke.setup=async folder=>{
    assert.equal(folder,dir)
    await setup(dir)
    const file=path.join(dir,'models.json'),config=JSON.parse(fs.readFileSync(file))
    for(const m of config.providers.fixture.models)Object.assign(m,{contextWindow:262144,maxTokens:262144})
    fs.writeFileSync(file,JSON.stringify(config))
  }
  smoke.check=async win=>{
    const js=code=>win.webContents.executeJavaScript(code)
    const wait=async (code,run=js)=>{
      for(let i=0;i<240;i++){if(await run(code))return;await delay(50)}
      throw Error(code)
    }
    const ready="typeof ready!=='undefined'&&ready&&!busy&&!opening&&!submitting&&!!model"
    const open=async id=>{
      await js('openChat('+JSON.stringify(id)+',2,info.root)')
      await wait(ready)
    }
    const select=async id=>{
      await js("chooseModel(models.find(m=>m.id==='"+id+"'))")
      await wait(ready+"&&model.id==='"+id+"'")
    }
    const stats="call('contextStats',chat.id).then(s=>s.contextUsage.contextWindow)"
    const check=async (limit,permission,run=js)=>{
      assert.equal(await run(stats),limit)
      assert.equal(await run("by('permission').dataset.policy"),permission)
      assert.equal(await run("call('info').then(i=>i.permission)"),permission)
      await wait("by('context-ring').ariaLabel.includes('"+limit.toLocaleString('zh-CN')+"')",run)
      if(limit!==262144)assert.equal(await run("$('.quick-window input').value"),String(limit))
    }
    const adjust=async limit=>{
      await js("by('context-ring').click();$('.quick-window').open=true;$('.quick-window [value=custom]').click()")
      await wait("!$('.quick-window .fold-region').inert")
      await js("(()=>{const f=$('.quick-window input');f.value='"+limit+"';f.dispatchEvent(new Event('input'));f.dispatchEvent(new Event('change'))})()")
      await wait("call('contextStats',chat.id).then(s=>s.contextUsage.contextWindow==="+limit+")")
      await js("by('context-card').hidePopover()")
    }
    const permission=async value=>{
      await js("by('permission').click();by('permission-menu').querySelector('[value="+value+"]').click()")
      if(value==='full'){
        await wait('confirmation.open')
        await js("by('confirm-enter').click()")
      }
      await wait("by('permission').dataset.policy==='"+value+"'")
    }
    const send=async (title,limit)=>{
      await js('input.value='+JSON.stringify(title)+';void submit()')
      await wait(ready+"&&article.innerText.includes('Hello Pi')")
      const body=smoke.lastRequest(),cap=body.max_completion_tokens??body.max_tokens
      assert.ok(cap<limit&&cap>limit/2,'wire limit '+cap+' / '+limit)
      return js('chat.id')
    }
    try{
      await wait(ready)
      const file=path.join(dir,'cases.json')
      if(phase==='save'){
        await open(null)
        await check(262144,'ask')
        await adjust(131072)
        const a=await send('会话 A',131072)
        await open(null)
        await check(131072,'ask')
        await adjust(196608)
        await permission('review')
        await js("by('permission').click();by('permission-menu').querySelector('[value=custom]').click()")
        await wait("!!document.querySelector('dialog[open] [aria-label=可修改目录]')")
        await js("document.querySelector('dialog[open] [aria-label=可修改目录]').value='docs';[...document.querySelectorAll('dialog[open] footer button')].find(b=>b.textContent==='应用').click()")
        await wait("by('permission').dataset.policy==='custom'")
        assert.equal(await js("call('permissionRules',{id:chat.id}).then(r=>r.directory)"),'docs')
        await permission('full')
        const b=await send('会话 B',196608)
        await open(a)
        await check(131072,'ask')
        await open(null)
        await check(196608,'full')
        const c=await send('会话 C',196608)
        await js("call('newWindow',chat.id)")
        const peer=BrowserWindow.getAllWindows().find(w=>w!==win)
        const second=code=>peer.webContents.executeJavaScript(code)
        await wait(ready,second)
        await adjust(65536)
        await permission('read')
        await check(65536,'read',second)
        await open(b)
        await check(196608,'full')
        await select('coding')
        await adjust(114688)
        await check(114688,'full')
        await select('fixture')
        await check(196608,'full')
        await check(65536,'read',second)
        await assert.rejects(js("call('permissions',{id:'"+a+"',value:'edit'})"),/空闲/)
        await assert.rejects(js("call('setWindow',{chatId:'"+c+"',scope:'model',model,value:null})"),/切换/)
        peer.close()
        fs.writeFileSync(file,JSON.stringify({a,b,c}))
        console.log('PASS separate conversations, same-chat sync, stale updates and per-model wire limits')
      }else{
        const {a,b,c}=JSON.parse(fs.readFileSync(file))
        await check(65536,'read')
        for(const [id,n,p] of [[a,131072,'ask'],[b,196608,'full'],[c,65536,'read']]){
          await open(id)
          await check(n,p)
          await send('重启后继续',n)
        }
        await open(a)
        await open(null)
        await check(65536,'read')
        await select('coding')
        await check(114688,'read')
        console.log('PASS persisted limits, permissions and defaults after reopening older chats')
        await open(a)
        const branch=await js("call('branch',chat.id)")
        await open(branch)
        await check(131072,'ask')
        await adjust(81920)
        await permission('edit')
        await open(a)
        await check(131072,'ask')
        await open(null)
        await check(114688,'edit')
        await select('fixture')
        await check(81920,'edit')
        console.log('PASS branch isolation, independent defaults for the other model')
        await adjust(8192)
        await js("settings();manageFeatures();by('options-window').previousElementSibling.querySelector('button').click()")
        const hint="by('options-window').querySelector('.window-hint').textContent"
        await js("call('setWindow',{scope:'global',value:{kind:'tokens',value:65536}})")
        await wait("info.insights.windows.global.value===65536")
        assert.match(await js(hint),/全局偏好 65,536/)
        assert.match(await js(hint),/当前会话.*生效 8,192/)
        assert.equal(await js(stats),8192)
        await js("call('setWindow',{scope:'model',model,value:{kind:'tokens',value:32768}})")
        await wait(hint+".includes('此模型生效 32,768')")
        assert.doesNotMatch(await js(hint),/8,192/)
        assert.equal(await js(stats),32768)
        console.log('PASS settings distinguish global preference from effective session override')
      }
      console.log('PASS '+phase)
      app.exit(0)
    }catch(e){
      console.error(e,await js("[chat?.mode,model?.id,info?.permission,by('context-ring').ariaLabel,by('notice').innerText]"))
      app.exit(1)
    }
  }
  require('../desktop/main.cjs')
}
