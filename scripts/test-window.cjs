// Isolated Electron + real bundled Pi RPC. Only the loopback fixture receives requests.
const {app}=require('electron'),path=require('node:path'),fs=require('node:fs'),http=require('node:http')
const assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('Requires isolated smoke mode')
const smoke=require('../desktop/smoke.cjs'),startup=smoke.setup
const scale=process.argv.find(v=>v.startsWith('--force-device-scale-factor='))?.split('=')[1]||'1'
const output=path.resolve('dist/window-qa',process.env.PI_WINDOW_RUN||'trial',scale)
const interaction=require('./test-window-interaction.cjs')
fs.mkdirSync(output,{recursive:true})
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const requests=[],measurements=[]
process.env.PI_CONTEXT_OBSERVE='1'
require('node:diagnostics_channel').subscribe('pi.context.budget',record=>{
  if(record.phase==='provider')measurements.push(record)
})
let rejectSummary=false
let dir
smoke.setup=async folder=>{
  dir=folder
  assert.match(path.basename(dir),/^pi-test-/)
  await startup(dir)
  fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({compaction:{keepRecentTokens:32}}))
  const server=http.createServer((req,res)=>{
    let raw=''
    req.on('data',s=>raw+=s)
    req.on('end',()=>{
      const data=JSON.parse(raw)
      if(rejectSummary)return res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'本地模拟服务暂时无法压缩'}}))
      console.log('WIRE',data.model,data.max_tokens||data.max_completion_tokens,raw.length)
      requests.push(data)
      if(raw.includes('local-fallback-test')&&data.model==='fixture')
        return res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'本地模拟失败'}}))
      const usage={prompt_tokens:32736,completion_tokens:32,total_tokens:32768}
      const reply={id:'sample-'+requests.length,object:'chat.completion.chunk',model:data.model,
        choices:[{index:0,delta:{role:'assistant',content:'上下文窗口包含输入和输出。调整窗口大小不会删除之前的消息。'},finish_reason:null}]}
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      res.write('data: '+JSON.stringify(reply)+'\n\n')
      reply.choices=[{index:0,delta:{},finish_reason:'stop'}]
      res.end('data: '+JSON.stringify({...reply,usage})+'\n\ndata: [DONE]\n\n')
    })
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  const file=path.join(dir,'models.json'),config=JSON.parse(fs.readFileSync(file))
  const p=config.providers.fixture
  p.baseUrl='http://127.0.0.1:'+server.address().port+'/v1'
  Object.assign(p.models[0],{name:'Atlas 256K',contextWindow:262144,maxTokens:131072})
  Object.assign(p.models[1],{name:'Mini 8K',contextWindow:8192,maxTokens:4096})
  fs.writeFileSync(file,JSON.stringify(config))
}
smoke.check=async win=>{
  const wc=win.webContents,js=s=>wc.executeJavaScript(s),act=s=>js(s+';void 0')
  const wait=async s=>{for(let i=0;i<(s==='!insights.working'?750:220);i++){if(await js(s))return;await sleep(65)}throw Error('timeout '+s)}
  const close=async()=>{await act("document.querySelectorAll(':popover-open').forEach(n=>n.hidePopover());document.querySelectorAll('dialog[open]').forEach(n=>n.close());document.activeElement.blur()");await sleep(290)}
  wc.on('console-message',e=>{if(e.level==='error')console.error(e.message,e.lineNumber)})
  const entries=[]
  let theme
  const snap=async(label,action='',focus='')=>{
    if(action)await act(action)
    await sleep(330)
    if(focus){await act("("+focus+").scrollIntoView({block:'center'})");await sleep(150)}
    const bad=await js(`[...document.querySelectorAll('dialog[open] .window-editor,#context-card:popover-open,.window-row,.window-custom,.window-editor .segments')].filter(n=>n.offsetWidth&&!n.closest('[inert]')&&n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth])`)
    const img=await wc.capturePage()
    const file=theme+'-'+label+'.png'
    fs.writeFileSync(path.join(output,file),img.toPNG())
    entries.push({file,label,scale,theme,size:img.getSize()})
    console.log('SHOT',file,JSON.stringify(bad))
    assert.deepEqual(bad,[])
  }
  try{
    await wait("typeof ready!=='undefined'&&ready&&model?.provider==='fixture'")
    await sleep(420)
    console.log(await js("JSON.stringify([model,info.insights])"))
    await act("showAccount({name:'Alex'});settings();manageProviders()")
    await wait("typeof matchModel==='function'");await close()
    const save=(scope,value)=>js("call('setWindow',{mode:0,model,scope:'"+scope+"',value:"+JSON.stringify(value)+"})")
    await save('global',{kind:'tokens',value:65536})
    await act("input.value='调整上下文窗口会删除历史消息吗？';submit()")
    await wait("!busy&&!!chat.title&&!!$('.answer')")
    await sleep(350)
    console.log('REQUESTS',requests.length,requests[0]?.max_tokens,requests[0]?.max_completion_tokens,await js("by('notice').innerText+' '+by('context-ring').ariaLabel"))
    assert.equal(requests.length,1)
    const cap=requests[0].max_completion_tokens??requests[0].max_tokens
    const measured=measurements[0]?.input
    assert.ok(measured>0&&measured<65536)
    assert.equal(cap,65536-measured)
    await wait("by('context-ring').ariaLabel.includes('50%')")
    console.log('PASS actual request cap, 32768 / 65536 of 262144')
    if(process.env.PI_WINDOW_INTERACTION){
      await interaction({win,wc,js,act,wait,close,save,sleep,requests,output})
      app.exit(0);return
    }
    if(process.env.PI_POLICY_CHECK){
      await require('./test-window-policy.cjs')({win,wc,js,act,wait,close,save,sleep,requests})
      app.exit(0);return
    }
    const drawer="by('options-window')",edit=drawer+".querySelector('.window-editor')"
    const sbutton=v=>edit+".querySelector('.segments:not([hidden]) [value="+v+"]').click()"
    const quick="by('context-card').querySelector('.quick-window')"
    for(const dark of process.env.PI_FAST?[]:[false,true]){
      theme=dark?'深色':'浅色'
      await save('model',null);await save('mode',null);await save('global',{kind:'full'})
      await act("theme("+dark+");showAccount({name:'Alex'});settings();manageFeatures()")
      await snap('设置收起','',drawer+'.previousElementSibling')
      await snap('全局跟随',drawer+".previousElementSibling.querySelector('button').click()",drawer)
      await snap('全局固定',sbutton('custom'),drawer)
      const field=edit+".querySelector('input')"
      await act("window.testField="+field+";testField.value='63333';testField.dispatchEvent(new Event('change'))")
      await wait("info.insights.windows.global.value===63333")
      await snap('精确输入','',drawer)
      await act(sbutton('custom')+';'+sbutton('tokens'))
      assert.equal(await js('testField.value'),'63333')
      await snap('全局百分比',sbutton('percent'),drawer)
      assert.equal(await js('testField.value'),'24')
      await act(sbutton('tokens'));await wait("info.insights.windows.global.value===63333")
      await act("testField.focus();testField.value='49000';testField.dispatchEvent(new Event('input'))")
      await save('global',{kind:'tokens',value:51200})
      await snap('窗口修改冲突','',drawer)
      assert.equal(await js('testField.value'),'49000')
      assert.ok(await js(edit+".innerText.includes('草稿 49,000')&&"+edit+".innerText.includes('生效 51,200')"))
      await act(edit+".querySelector('.window-notice button:last-child').click()")
      interaction.failNextWrites(true)
      await act("testField.value='63333';testField.dispatchEvent(new Event('change'))")
      await wait(edit+".innerText.includes('保存失败')")
      interaction.failNextWrites(false)
      await snap('保存失败与重试','',drawer)
      await act(edit+".querySelector('.window-notice button').click()")
      await wait("info.insights.windows.global.value===63333")
      await act(drawer+".scrollIntoView({block:'center'})");await sleep(360)
      console.log('PASS precise value, conflict and retry')
      const point=await js("(()=>{const r=by('window-range-settings').firstChild.getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()")
      const mouse=(type,dx)=>wc.sendInputEvent({type,x:point[0]+dx,y:point[1],...(type==='mouseMove'?{}:{button:'left',clickCount:1})})
      mouse('mouseDown',0);mouse('mouseUp',1);await sleep(100)
      assert.equal(await js('testField.value'),'63333')
      mouse('mouseDown',0);mouse('mouseMove',35);mouse('mouseUp',35);await sleep(270)
      assert.ok(await js('info.insights.windows.global.value>63333'))
      await act(edit+".querySelector('.window-row>button').click()")
      await wait("info.insights.windows.global.kind==='full'")
      await save('global',{kind:'tokens',value:63333})
      console.log('PASS click, pointer drag, reset')
      await snap('模式继承',sbutton('chat'),drawer)
      await snap('模式跟随',sbutton('full'),drawer)
      await act(sbutton('custom'));await sleep(310)
      await act(sbutton('percent'));await sleep(180)
      await act("testField.value='25';testField.dispatchEvent(new Event('change'))")
      await wait("info.insights.windows.modes[0]?.value===25")
      await snap('模式百分比','',drawer)
      await snap('查阅模式',sbutton('review'),drawer)
      await snap('编程模式',sbutton('code'),drawer)
      await snap('模型继承',sbutton('model'),drawer)
      await snap('此模型覆盖',sbutton('custom'),drawer)
      await snap('全局与模型生效值',sbutton('global'),drawer)
      await act(edit+".querySelector('.window-jump').click()")
      assert.equal(await js('testField.value'),'65536')
      await act(sbutton('inherit'));await sleep(220)
      await snap('自动压缩',"by('options-compact').previousElementSibling.querySelector('button').click();by('options-compact').querySelector('[value=ask]').click()","by('options-compact')")
      await close()
      await act("modelEditor({protocol:'gpt',api:'chat',models:[{contextWindow:262144,maxTokens:131072,id:'atlas-256k',name:'Atlas 256K',supportedLevels:['low','high']}]},0,()=>{});by('model-advanced').previousElementSibling.click();by('model-advanced').querySelector('.window-editor').closest('details').open=true")
      const advanced="by('model-advanced').querySelector('.window-editor')"
      await snap('高级参数继承','',advanced)
      await snap('高级参数自定义',advanced+".querySelector('[value=custom]').click()",advanced)
      await act("window.ae="+advanced+";window.af=ae.querySelector('input');af.value='131072';af.dispatchEvent(new Event('change'));ae.querySelector('[value=custom]').click()")
      assert.equal(await js("af.value"),'131072')
      await snap('高级参数百分比',"ae.querySelector('[value=percent]').click()",advanced)
      assert.equal(await js("af.value"),'50')
      await snap('高级参数超过上限',"ae.querySelector('[value=tokens]').click();af.value='315000';af.dispatchEvent(new Event('change'))",advanced)
      await act("ae.querySelector('[value=percent]').click();ae.querySelector('[value=tokens]').click()")
      assert.equal(await js("af.value"),'315000')
      await act("window.mi=by('provider-id');mi.value='other';mi.dispatchEvent(new Event('input'))")
      assert.equal(await js("ae.querySelector('.fold-region').inert"),true)
      await act("mi.value='atlas-256k';mi.dispatchEvent(new Event('input'))")
      assert.equal(await js("af.value"),'315000')
      console.log('PASS model draft isolated and clamped round trip')
      await close()
      await wait("by('context-ring').ariaLabel.includes('50%')")
      const [x,y]=await js("(()=>{const r=by('context-ring').getBoundingClientRect();return [Math.round(r.x+12),Math.round(r.y+12)]})()")
      win.focus();wc.focus();wc.sendInputEvent({type:'mouseMove',x:355,y:240});await sleep(90);wc.sendInputEvent({type:'mouseMove',x,y})
      await sleep(490)
      await wait("by('tooltip').matches(':popover-open')&&by('tooltip').innerText.includes('50%')")
      await snap('圆环悬停')
      wc.sendInputEvent({type:'mouseMove',x:355,y:240})
      await snap('窗口用量',"by('context-ring').click()")
      await snap('快捷调节',quick+".open=true;"+quick+".querySelector('[value=custom]').click()",quick)
      await snap('快捷百分比',quick+".querySelector('[value=percent]').click()",quick)
      assert.deepEqual(await js(quick+".querySelectorAll('.number-tick').length"),5)
      await act("window.qf="+quick+".querySelector('input');qf.value='31';qf.dispatchEvent(new Event('change'));"+quick+".querySelector('[value=custom]').click()")
      await wait("qf.value==='31'")
      await snap('快捷非刻度值','',quick)
      await act(quick+".querySelector('[value=tokens]').click();"+quick+".querySelector('[value=percent]').click()")
      assert.equal(await js("qf.value"),'31')
      await save('model',{kind:'percent',value:25})
      await act(quick+".open=false")
      await close()
      const normal=win.getSize()
      win.setSize(760,550);await sleep(320)
      assert.ok(await js('innerWidth<=762&&innerHeight<=552'))
      await snap('小窗调节',"by('context-ring').click();"+quick+".open=true")
      assert.ok(await js("Math.abs(by('context-ring').getBoundingClientRect().top-by('context-card').getBoundingClientRect().bottom-8)<1"))
      await close()
      await act("settings();manageFeatures();by('options-window').previousElementSibling.querySelector('button').click()")
      await snap('小窗抽屉','',drawer)
      await close()
      win.setSize(...normal);await sleep(330)
      const tones=new Set()
      for(const [limit,label] of [[65536,'常规'],[50000,'提醒'],[40000,'警告'],[34000,'临界'],[16384,'超限']]){
        await save('model',{kind:'tokens',value:limit})
        await act(quick+".open=false;by('context-ring').click();by('context-card').scrollTop=0")
        if(label!=='常规')await snap('用量'+label)
        else await sleep(300)
        const colors=await js("[getComputedStyle(by('context-ring').querySelector('svg')).stroke,getComputedStyle(by('context-card').querySelector('strong')).color]")
        assert.equal(colors[0],colors[1])
        tones.add(colors[0])
        await close()
      }
      assert.equal(tones.size,4)
      console.log('PASS four shared tones',...tones)
      await save('model',{kind:'tokens',value:16384})
      await sleep(250)
      await snap('窗口不足',"by('context-ring').click();"+quick+".open=true",quick)
      await close()
      await act("input.value='请继续说明。';submit()")
      await wait("!busy&&by('notice').textContent.includes('窗口')")
      assert.equal(requests.length,1)
      assert.equal(await js('input.value'),'请继续说明。')
      await snap('超限拦截')
      await act("by('context-ring').click();by('context-card').querySelector('button').click()")
      await snap('手动压缩')
      rejectSummary=true
      await act("$('.compact-dialog .primary').click()")
      await wait("!insights.working&&by('notice').textContent.includes('压缩失败')")
      rejectSummary=false
      await snap('压缩失败重试')
      await act("note();input.value='';syncHistory()")
      console.log('PASS overflow keeps draft and blocks network, compression failure')
    }
    assert.equal(requests.length,1)
    await save('model',{kind:'tokens',value:65536})
    await js("call('setInsights',{...info.insights,policy:'ask'})")
    await act("input.value='我想在不同模型之间切换，同时保留原始聊天记录。请说明如何按模型设置可用窗口，以及在切换到上下文较短的模型时，怎样确认实际生效的限额和当前用量。';submit()")
    await wait("!busy&&!!chat.title")
    await sleep(350)
    assert.equal(requests.length,2)
    assert.ok((requests[1].max_tokens??requests[1].max_completion_tokens)<=32768)
    await act("by('context-ring').click();by('context-card').querySelector('.compact-actions-local button').click()")
    await wait('!insights.working')
    await sleep(450)
    console.log('SUMMARY',requests.length,await js("by('notice').innerText+' '+by('context-ring').ariaLabel"))
    assert.ok(requests.length>2)
    assert.ok(requests.slice(2).every(r=>(r.max_completion_tokens||r.max_tokens)<65536))
    await wait("by('context-ring').ariaLabel.includes('等待更新')")
    assert.ok(await js("article.innerText.includes('调整上下文窗口会删除历史消息吗')"))
    for(const dark of [true,false]){
      theme=dark?'深色':'浅色'
      await act("theme("+dark+");showAccount({name:'Alex'});by('context-ring').click()")
      await snap('压缩后等待更新')
      await close()
    }
    console.log('PASS compressed, originals retained and usage unknown')
    const before=requests.length
    await save('mode',{kind:'percent',value:25})
    const results=await js("call('compare',{id:chat.id,message:'独立窗口预算',models:[model,models.find(m=>m.id==='coding')]})")
    assert.equal(results.length,2)
    console.log('COMPARE',requests.slice(before).map(r=>[r.model,r.max_completion_tokens||r.max_tokens]),results.map(r=>r.error))
    assert.equal(requests.length,before+2)
    const mini=requests.slice(before).find(r=>r.model==='coding')
    assert.ok((mini.max_completion_tokens||mini.max_tokens)<=4096)
    console.log('PASS isolated comparison')
    await act("chooseModel(models.find(m=>m.id==='coding'))")
    await wait("model.id==='coding'&&ready")
    assert.equal((await js("call('contextStats',chat.id)")).contextUsage.contextWindow,4096)
    await act("chooseModel(models.find(m=>m.id==='fixture'))")
    await wait("model.id==='fixture'&&ready")
    assert.equal((await js("call('contextStats',chat.id)")).contextUsage.contextWindow,65536)
    const persisted=JSON.parse(fs.readFileSync(path.join(dir,'library.json')))
    assert.equal(persisted.insights.windows.models['["fixture","fixture"]'].value,65536)
    await new Promise(done=>{wc.once('did-finish-load',done);wc.reload()})
    await wait("ready&&info.insights.windows.models[JSON.stringify(['fixture','fixture'])]?.value===65536")
    console.log('PASS switch, persist and reload')
    await act("openChat(null,0,info.root)")
    await wait("ready&&!opening&&!chat.title")
    await save('model',{kind:'tokens',value:4096})
    const count=requests.length
    // The raw string fits, but the final serialized payload (including role
    // framing) does not. No outbound request or fallback is permitted.
    const beforeLimit=measurements.length
    await act("input.value='a'.repeat(6500);submit()")
    await wait("!busy && !submitting && document.querySelector('.error-code')?.textContent.includes('PI_CONTEXT_LIMIT')")
    assert.ok(measurements.length>beforeLimit&&measurements.at(-1).input+1024>4096)
    assert.equal(requests.length,count)
    await js("openChat(chat.id,chat.mode,chat.folder,true,false)")
    await wait("ready&&!opening&&document.querySelector('.error-code')?.textContent.includes('PI_CONTEXT_LIMIT')")
    assert.equal(requests.length,count)
    console.log('PASS serialized payload rejected before HTTP and correct reason restored on reopen')
    await act("document.body.classList.remove('motion');settings();manageFeatures();by('options-window').previousElementSibling.querySelector('button').click()")
    assert.equal(await js("by('options-window').getAnimations({subtree:true}).length"),0)
    await close()
    await act('applyFeatures()')
    console.log('PASS motion mode',await js("document.body.classList.contains('motion')"),await js("matchMedia('(prefers-reduced-motion: reduce)').matches"))
    fs.writeFileSync(path.join(output,'index.json'),JSON.stringify(entries))
    app.exit(0)
  }catch(e){
    console.error(e.stack,await js("document.body.innerText.slice(-500)"))
    fs.writeFileSync(path.join(output,'failure.png'),(await wc.capturePage()).toPNG())
    app.exit(1)
  }
}
require('../desktop/main.cjs')
