// Temporary Electron profile only. No external provider or real desktop tools.
const {app,dialog}=require('electron')
const {setTimeout:delay}=require('node:timers/promises')
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('Requires --smoke')
const smoke=require('../desktop/smoke.cjs')
const crypto=require('node:crypto')
const {build}=require('./pack-cu.cjs')
const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519')
const feed=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pi-market-preview-'))
const publish=v=>build(feed,v,bytes=>crypto.sign(null,bytes,privateKey))
const source=require.resolve('../desktop/plugin-source.cjs')
require(source)
require.cache[source].exports=()=>({local:feed,keys:[publicKey],label:'本机开发目录'})
const initial=publish('0.1.3')
const pools=require('../desktop/runs.cjs')
const createPool=pools.createPool
const windows=[]
pools.createPool=(factory,config)=>{
  const pool=createPool(factory,config)
  windows.push({pool,config})
  return pool
}
async function checkSessionLock(js,wait){
  const {pool,config}=windows[0]
  const {actions}=pool
  await actions.saveProvider({protocol:'gpt',name:'CU local',url:'http://127.0.0.1:12345/v1',models:[{id:'cu-local'}]})
  const item=actions.providers().items.find(p=>p.name==='CU local')
  config.library.lastModelByMode[2]={id:'cu-local',provider:'desktop-'+item.id}
  await wait('ready&&!opening&&!providersChanged')
  await js('openChat(null,2)')
  const chat=await js('chat')
  assert.equal(await js('model.id'),'cu-local')
  config.library.chats.push({...chat,title:'CU 临时权限测试'})
  const {id}=chat
  await js('openChat('+JSON.stringify(id)+',2)')
  await actions.newWindow(id)
  const other=windows[1].pool
  for(let i=0;i<150&&!other.foreground(id);i++)await delay(100)
  assert.equal(other.foreground(id),true)
  const change=value=>other.actions.permissions({id,value})
  assert.equal(await change('full'),'full')
  assert.equal((await actions.computerSettings()).level,'full')
  assert.equal((await actions.computerSettings()).locked,true)
  assert.equal(await change('edit'),'edit')
  assert.equal((await actions.computerSettings()).level,'ask')
  await actions.setComputerLevel('turn')
  assert.equal((await actions.computerSettings()).level,'turn')
  assert.equal(config.library.cuChatLevel,'read')
  assert.equal(config.library.cuCodeLevel,'turn')
  assert.equal((await actions.computerSettings()).duration,'standard')
  assert.equal((await actions.setComputerDuration('long')).duration,'long')
  assert.equal(config.library.cuChatDuration,'extended')
  assert.equal(config.library.cuCodeDuration,'long')
  const previous=dialog.showMessageBox
  let checked=false
  dialog.showMessageBox=async(win,options)=>{
    if(options.title!=='Computer Use')return previous(win,options)
    assert.equal(pool.writing(id),true)
    assert.equal(pool.writing('unrelated'),false)
    await assert.rejects(async()=>change('read'),/空闲/)
    checked=true
    return {response:0}
  }
  try{
    await assert.rejects(actions.cuRun({id,name:'editor',mode:'task',prompt:'临时测试'}),/已取消/)
    assert.ok(checked)
    assert.equal(pool.writing(id),false)
    assert.equal(await change('read'),'read')
    assert.equal((await actions.computerSettings()).level,'read')
    assert.equal(config.library.cuCodeLevel,'turn')
    console.log('PASS CU two-window permission lock')
  }finally{dialog.showMessageBox=previous}
}
app.once('will-quit',()=>fs.rmSync(feed,{recursive:true,force:true,maxRetries:2}))
const original=dialog.showMessageBox
let marketResponse=1
dialog.showMessageBox=async(win,options)=>options?.title==='插件市场'?{response:marketResponse}:original(win,options)
const toggle=op=>windows[0].pool.actions.pluginAction({id:'computer-use',op})
async function checkPermissionCleanup(){
  const {config,pool}=windows[0]
  const saved={cuChatLevel:'full',cuCodeLevel:'full',cuChatAdmin:'turn',cuCodeAdmin:'ask',cuChatDuration:'extended',cuCodeDuration:'long',
    cuChatVision:{mode:'ocr'},cuCodeVision:{mode:'controls'}}
  const disk=()=>JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'library.json'),'utf8'))
  Object.assign(config.library,saved)
  config.save()
  try{
    marketResponse=0
    await toggle('uninstall')
    for(const [key,value] of Object.entries(saved))assert.equal(config.library[key],value)
    marketResponse=1
    await toggle('uninstall')
    for(const [key,value] of Object.entries(saved))assert.deepEqual(disk()[key],value)
    await toggle('install')
    marketResponse=2
    await toggle('uninstall')
    const stored=disk()
    for(const key of Object.keys(saved)){
      assert.equal(Object.hasOwn(config.library,key),false)
      assert.equal(Object.hasOwn(stored,key),false)
    }
    marketResponse=1
    await toggle('install')
    await toggle('enable')
    const settings=await pool.actions.computerSettings()
    assert.equal(settings.configured,'ask')
    assert.equal(settings.admin,'off')
    assert.equal(settings.duration,'standard')
    assert.equal(settings.vision.mode,'auto')
  }finally{marketResponse=1}
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const wait=async expr=>{
    for(let n=0;n<150;n++){
      if(await js('!!('+expr+')'))return
      await delay(100)
    }
    throw Error('等待失败 '+expr+' '+await js("by('list').innerText.slice(0,330)"))
  }
  const select=op=>"document.querySelector('[data-operation="+op+"]')"
  const click=async op=>{await wait(select(op)+'?.getClientRects().length && !'+select(op)+'.disabled');await js(select(op)+'.click()')}
  const tab=key=>js("document.querySelector('.plugin-store .segments [value="+key+"]').click()")
  const layout=async()=>{
    await delay(180)
    assert.equal(await js("by('list').scrollWidth>by('list').clientWidth+2"),false)
  }
  try{
    await initial
    for(let n=0;n<220&&!await js('typeof ready!=="undefined"&&ready&&!busy&&!opening');n++)await delay(60)
    win.webContents.send('pi-event',{type:'cu-progress',budget:{remaining:32,secondsRemaining:163}})
    await wait("!by('cu-progress').hidden&&!by('cu-pause').hidden")
    assert.match(await js("by('cu-progress').innerText"),/剩余 32 步/)
    win.webContents.send('pi-event',{type:'cu-progress',budget:{paused:true,remaining:32,secondsRemaining:160}})
    await wait("by('cu-pause').hidden&&by('cu-progress').innerText.includes('已暂停')")
    win.webContents.send('pi-event',{type:'cu-progress',budget:null})
    await wait("by('cu-progress').hidden")
    // Exercise the playback route without playing a sound during the UI suite.
    await js("window.savedPlay=remindersUI.play;remindersUI.play=async options=>{window.testTone=options};true")
    win.webContents.send('pi-event',{type:'cu-takeover',volume:37})
    await wait("window.testTone?.volume===37&&window.testTone.tone==='system'")
    await js("remindersUI.play=window.savedPlay;delete window.savedPlay;delete window.testTone")
    console.log('PASS chat takeover controls and notification volume')
    await js('settings()')
    await delay(350)
    const out=process.env.PI_TEST_OUTPUT||path.resolve('dist','cu-ui')
    fs.mkdirSync(out,{recursive:true})
    await js("Array.from(by('list').querySelectorAll('button')).find(b=>b.innerText.includes('插件市场')).click()")
    await wait(select('install'))
    assert.equal(await js("modal.open && !!document.querySelector('.plugin-card').getClientRects().length"),true)
    await delay(400)
    fs.writeFileSync(path.join(out,'market.png'),(await win.webContents.capturePage()).toPNG())
    await tab('installed')
    assert.match(await js("by('list').innerText"),/还没有安装插件/)
    await tab('updates')
    assert.match(await js("by('list').innerText"),/没有可用更新/)
    await tab('all')
    await js("document.querySelector('.plugin-detail').open=true")
    const originalZoom=win.webContents.getZoomFactor()
    const [w,h]=win.getSize()
    win.setSize(760,630)
    await js('theme(true)')
    await js("document.body.classList.remove('motion');document.querySelector('.plugin-description').textContent='长任务名称LongLabel'.repeat(35)")
    for(const factor of [1,1.25,1.5,2]){
      win.webContents.setZoomFactor(factor)
      await layout()
    }
    await js(select('install')+'.focus()')
    const update=p=>js("pluginStore.receive({type:'plugin-progress',id:'computer-use',progress:{phase:'下载中',percent:"+p+"}})")
    await update(5)
    assert.equal(await js('document.activeElement.dataset.operation'),'cancel')
    const scroll=await js("by('list').scrollTop")
    await update(45)
    assert.equal(await js("by('list').scrollTop"),scroll)
    assert.equal(await js("document.querySelector('.plugin-download progress').value"),45)
    await js("(async()=>pluginStore.receive({type:'plugin-state',state:await call('pluginList',false)}))()")
    assert.equal(await js('document.activeElement.dataset.operation'),'install')
    win.webContents.setZoomFactor(originalZoom)
    win.setSize(w,h)
    await js('theme(false)')
    await js("document.body.classList.add('motion')")
    await js("document.querySelector('.plugin-detail').open=false")
    assert.equal(await js("by('computer-tool').hidden"),true)
    assert.equal(await js("by('list').scrollWidth>by('list').clientWidth+2"),false)
    await click('install')
    await wait(select('enable'))
    assert.equal(await js("by('computer-tool').hidden"),true)
    await click('enable')
    await wait(select('run'))
    assert.equal(await js("by('computer-tool').hidden"),false)
    await click('run')
    await wait("by('heading').textContent==='Computer Use'")
    assert.equal(await js("by('heading').textContent"),'Computer Use')
    assert.equal(await js("by('list').querySelectorAll('.cu-lab select:not([hidden])').length"),2)
    await js("by('cu-status').updateComputerLock('temporary-owner')")
    assert.equal(await js("document.querySelector('.cu-lab .primary').disabled"),true)
    await js("by('cu-status').updateComputerLock(null)")
    assert.equal(await js("document.querySelector('.cu-lab .primary').disabled"),false)
    await js("(()=>{const s=document.querySelector('.cu-lab select');s.value='pair';s.onchange()})()")
    assert.equal(await js("document.querySelectorAll('.cu-lab input[type=url]:not([hidden])').length"),2)
    await js("(()=>{const s=document.querySelector('.cu-lab select');s.value='saved';s.onchange()})()")
    assert.equal(await js("document.querySelector('.cu-profile').hidden"),false)
    assert.equal(await js("document.querySelectorAll('.cu-lab select:not([hidden])')[1].disabled"),true)
    assert.equal(await js("by('list').scrollWidth>by('list').clientWidth+2"),false)
    await js("(()=>{const s=document.querySelector('.cu-lab select');s.value='excel';s.onchange()})()")
    assert.equal(await js("document.querySelector('.cu-profile').hidden"),true)
    assert.match(await js("document.querySelector('.cu-lab textarea').value"),/A1/)
    assert.equal(await js("by('list').scrollWidth>by('list').clientWidth+2"),false)
    await delay(400)
    fs.writeFileSync(path.join(out,'cu.png'),(await win.webContents.capturePage()).toPNG())
    await js("by('back').click()")
    assert.equal(await js("by('heading').textContent"),'插件市场')
    await publish('0.1.4')
    await js("document.querySelector('.plugin-source button').click()")
    await wait(select('install'))
    await tab('updates')
    assert.match(await js(select('install')+'.innerText'),/0\.1\.4/)
    await click('install')
    await wait("document.querySelector('.plugin-empty')")
    await tab('installed')
    await wait(select('rollback'))
    assert.match(await js(select('rollback')+'.innerText'),/0\.1\.3/)
    await click('rollback')
    await wait(select('install'))
    await js("modal.close()")
    await delay(300)
    await js("openChat(null,0)")
    await wait("ready&&!opening&&chat.mode===0")
    assert.equal(await js("by('permission').hidden"),true)
    await js("input.value='查看测试窗口';by('computer-tool').click()")
    assert.match(await js("input.value"),/Computer Use.*查看测试窗口/)
    await checkComputerChat(js,wait)
    await js("settings();pluginStore.open()")
    const setting="document.querySelector('.plugin-store select[aria-label=电脑操作权限]:enabled')"
    await wait(setting)
    await js("(()=>{const s="+setting+";s.value='read';s.dispatchEvent(new Event('change'))})()")
    await wait(setting+"?.value==='read'")
    const duration="document.querySelector('.plugin-store select[aria-label=单轮电脑操作上限]:enabled')"
    await wait(duration)
    await js("(()=>{const s="+duration+";s.value='extended';s.dispatchEvent(new Event('change'))})()")
    await wait(duration+"?.value==='extended'")
    await js("modal.close()")
    assert.equal((await windows[0].pool.actions.computerSettings()).level,'read')
    assert.equal(await js("by('permission').hidden"),true)
    await wait("!modal.open")
    await checkSessionLock(js,wait)
    await js("settings();Array.from(by('list').querySelectorAll('button')).find(b=>b.innerText.includes('插件市场')).click()")
    await click('disable')
    await wait(select('enable'))
    assert.equal(await js("by('computer-tool').hidden"),true)
    await checkPermissionCleanup()
    await wait(select('disable'))
    await click('uninstall')
    await wait(select('install'))
    console.log('PASS Computer Use settings')
    app.exit(0)
  }catch(e){console.error(e.stack);app.exit(1)}
}
require('../desktop/main.cjs')

async function checkComputerChat(js,wait){
  const host=require('../desktop/cu/host.cjs'),original=host.startWorker
  const calls=[],wire=[]
  host.startWorker=async({signal,dir})=>({signal,close:async()=>{},async run(input){
    calls.push(input.action)
    if(input.action==='list')return [{index:0,title:'LocalOnly',app:'Fixture',pid:101},{index:1,title:'Chosen',app:'Demo',pid:102}]
    assert.equal(input.index,1)
    // The preceding rollback leaves 0.1.4 available. Neither cancelling
    // nor accepting the update may invalidate this pending tool response.
    assert.equal(path.basename(dir),'0.1.3')
    try{
      for(const response of [0,1]){
        marketResponse=response
        const state=await toggle('install')
        const item=state.items.find(i=>i.id==='computer-use')
        assert.equal(item.version,response?'0.1.4':'0.1.3')
        assert.equal(item.active,true)
        assert.equal(signal.aborted,false)
        assert.ok(fs.existsSync(path.join(dir,'worker.mjs')))
      }
    }finally{marketResponse=1}
    return {items:[{name:'FromFixture'}]}
  }})
  smoke.onRequest=(body,res)=>{
    wire.push(body)
    const call=wire.length===1
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({
      id:'local-cu',object:'chat.completion.chunk',model:body.model,choices:[{index:0,delta,finish_reason}]
    })+'\n\n')
    chunk({role:'assistant',...call?{tool_calls:[{index:0,id:'cu_1',type:'function',
      function:{name:'computer_use',arguments:JSON.stringify({action:'select',query:'Demo'})}}]}:{content:'CU_DONE'}})
    chunk({},call?'tool_calls':'stop')
    res.end('data: [DONE]\n\n')
    return true
  }
  try{
    await js("input.value='控制我的电脑';void submit()")
    let chosen=false
    for(let i=0;i<140;i++){
      await delay(100)
      const picker=require('electron').BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/cu/choose.html'))
      if(picker&&!chosen){
        chosen=await picker.webContents.executeJavaScript("(()=>{const b=document.querySelector('main button');if(!b?.textContent.includes('Chosen'))return false;setTimeout(()=>b.click(),30);return true})()")
      }
      if(!await js('busy'))break
    }
    assert.ok(wire[0]?.tools?.some(t=>t.function.name==='computer_use'),'missing computer_use')
    assert.deepEqual(calls,['list','bind'],JSON.stringify(wire.at(-1)?.messages.at(-1)))
    assert.match(JSON.stringify(wire[1].messages.at(-1)),/FromFixture/)
    assert.doesNotMatch(JSON.stringify(wire),/LocalOnly/)
    await wait("!busy&&article.innerText.includes('CU_DONE')")
    console.log('PASS chat -> computer_use -> local chooser -> chat')
    await toggle('disable')
    await js("input.value='普通聊天';void submit()")
    await wait('!busy')
    assert.equal(wire.length,3)
    assert.ok(!wire[2].tools?.some(t=>t.function.name==='computer_use'))
    await toggle('enable')
    console.log('PASS disabling CU removes it from the next model request')
  }finally{host.startWorker=original;delete smoke.onRequest}
}
