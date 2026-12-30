const {screen,BaseWindow,WebContentsView,session,shell,dialog}=require('electron')
const {randomUUID}=require('node:crypto')
const {actions,validateWait,pageWrites,checkSiteOrigin}=require('./tool.cjs')
const {attach,clean}=require('./page.cjs')
const {perform,address,safe,load}=require('./actions.cjs')
const workspaceWindow=require('./window.cjs')
const hosts=new WeakMap()
const profileSlots=new Set()
const labels={key:'发送按键',type:'输入文字',check:'切换选项',hover:'指向控件',scroll:'滚动页面',double_click:'双击',right_click:'右键点击',open:'打开网页',navigate:'导航',observe:'读取页面',click:'点击',drag:'拖动',fill:'填写',select:'选择',wait:'等待加载',extract:'提取内容',screenshot:'查看画面',reload:'刷新验证'}
function host(win){
  if(hosts.has(win))return hosts.get(win)
  let slot=1
  while(profileSlots.has(slot))slot++
  profileSlots.add(slot)
  const tabs=new Map(),profiles=new Map(),calls=new Map(),stopped=new Set()
  let staging,selected,attached,bounds,sound=true,enabled=true,visible=false
  let surface=win,attachedTo
  const policy=require('./policy.cjs').policy(win,slot)
  enabled=policy.data.enabled!==false
  sound=policy.data.sound!==false
  const external=require('./external.cjs').bridge(win,policy)
  const history=policy.data.history,downloads=[],writers=new Set()
  const spaces=require('./spaces.cjs').spaces({data:policy.data,save:policy.save,tabs,slot})
  let jobs,closing=false,permissionVersion=0
  const emit=()=>{
    if(win.isDestroyed())return
    win.webContents.send('pi-event',{type:'browser-state',selected,enabled,sound,visible,history,downloads,engine:policy.data.engine,bar:policy.data.bar,bookmarks:policy.data.bookmarks,
      space:spaces.current,tabs:spaces.list().map(t=>({id:t.id,url:t.view.webContents.getURL(),title:t.view.webContents.getTitle().slice(0,70),
        back:t.view.webContents.navigationHistory.canGoBack(),forward:t.view.webContents.navigationHistory.canGoForward(),
        readGranted:!!t.readGrant,dialog:t.dialog,profile:t.profile,capable:t.capable,epoch:t.epoch,pinned:t.pinned,recording:t.recording,job:t.job?.status,persistent:t.persistent,status:t.status,manual:t.manual,paused:t.paused,owner:!!t.owner,chatId:t.owner,attention:t.attention,handoffKind:t.handoffKind,
        direct:!!t.run&&!t.job&&!t.manual&&!String(t.run).startsWith('ui-'),lastAction:t.lastAction,
        running:!!t.job?.running&&t.job.t===t,jobId:t.job?.id,jobCurrent:t.job?.t===t,phase:t.job?.phase,steps:t.job?.steps,cursor:t.cursor,target:t.target,note:t.note,busy:t.busy,crashed:t.crashed}))})
  }
  const files=require('./files.cjs').registry(win,downloads,tabs)
  const batches=require('./download-batches.cjs').batches({
    files,policy,enabled:()=>enabled&&!closing,
    directory:()=>policy.data.directory||require('electron').app.getPath('downloads'),
    choose:async()=> (await dialog.showSaveDialog(win,{defaultPath:'下载文件.zip',filters:[{name:'ZIP',extensions:['zip']}]})).filePath,
    notify(owner,job,after,done,count){
      if(!win.isDestroyed())win.webContents.send('pi-event',{type:'download-batch',owner,job,after,done,count})
    }
  })
  const people=require('./state.cjs').identities({policy,slot,win,tabs,profileFor,create})
  const delivery=require('./delivery.cjs').create(win,policy.data,slot)
  const library=require('./library.cjs').library({win,tabs,policy,emit,downloads,files,delivery,spaces,selected:()=>selected})
  const timer=setInterval(()=>{for(const t of tabs.values())if(t.recording&&!t.paused&&Date.now()-(t.lastFrame||0)>=1000/policy.data.fps-10){t.lastFrame=Date.now();void library.record(t,'录像')}},125)
  const annotations=require('./annotations.cjs').create(sync)
  function sync(){
    const t=tabs.get(selected)
    const next=visible&&bounds&&spaces.belongs(t)&&t?.manual&&!t.picking&&!t.busy&&!t.crashed?t.view:null
    if(win.isDestroyed())return
    if(attached&&(attached!==next||attachedTo!==surface)){
      if(!attachedTo.isDestroyed())attachedTo.contentView.removeChildView(attached)
      if([...tabs.values()].some(x=>x.view===attached))park(attached,true)
      attached=null
    }
    if(next){
      if(next!==attached){
        staging?.contentView.removeChildView(next)
        surface.contentView.addChildView(next)
      }
      next.setBounds(bounds)
    }
    attached=next
    attachedTo=surface
    emit()
  }
  // A native page sits above renderer popovers. While the view is parked, let the
  // owning window composite the last visible frame for this transition only.
  // Never use the model's frame path, recordings or the persistent browser history.
  async function transitionImage(t){
    if(!visible||!t?.manual||t.owner||t.attention||t.busy||t.view!==attached||attachedTo!==win)return
    const epoch=t.epoch
    try{
      const image=await t.view.webContents.capturePage(undefined,{stayHidden:true})
      if(!image.isEmpty()&&visible&&!closing&&spaces.belongs(t)&&selected===t.id&&
        t.epoch===epoch&&t.manual&&!t.owner&&!t.attention&&!t.busy&&!t.picking)
        return 'data:image/jpeg;base64,'+image.toJPEG(88).toString('base64')
    }catch{ /* The native view may have been closed or navigated. */ }
  }
  // Keep detached tabs on a non-activating native surface for Chromium compositing.
  const displayEvents=['display-added','display-removed','display-metrics-changed']
  function placeSurface(){
    if(!staging||staging.isDestroyed())return
    const left=Math.min(...screen.getAllDisplays().map(d=>d.bounds.x))
    staging.setPosition(left-staging.getBounds().width-100,0)
  }
  function park(view,keep=false){
    if(!staging){
      staging=new BaseWindow({show:false,focusable:false,skipTaskbar:true,width:1200,height:800})
      for(const event of displayEvents)screen.on(event,placeSurface)
    }
    staging.contentView.addChildView(view)
    if(!keep)view.setBounds({x:0,y:0,width:1200,height:800})
  }
  // The task center retains the result independently of the reused tab.
  function releaseFinishedJob(t){
    if(!t.job||!['已完成','已取消'].includes(t.job.status))return
    if(t.run===t.job.id)t.run=null
    t.job=null
  }
  function take(t,reason,kind){
    t.readGrant=null
    releaseFinishedJob(t)
    t.handoffKind=reason?(kind||'manual'):null
    t.version++
    if(t.busy&&!t.view.webContents.isDestroyed())t.view.webContents.stop()
    if(t.job?.running)t.job.controller?.abort('等待交还')
    else if(t.job?.status==='排队中')t.job.status='等待交还'
    t.cleanup?.();t.clearDev?.()
    if(t.job)t.job.deferred=t.job.permission=null
    t.ticket=null;t.actionTickets?.clear()
    t.manual=true;t.resumeRecord=t.recording||t.resumeRecord;t.recording=false;t.once?.clear()
    t.prefix=t.frame=t.cursor=t.target=null
    t.status=reason||'手动浏览'
    if(reason&&!t.attention&&sound)shell.beep()
    t.attention=!!reason
    if(!t.view.webContents.isDestroyed()&&t.view.webContents.debugger.isAttached()&&!t.busy)t.view.webContents.debugger.detach()
    sync()
  }
  function close(t,forgetting=false){
    t.version++
    if(!closing)jobs.stop(t)
    library.discard(t.id)
    if(!forgetting&&!closing&&t.persistent&&!t.view.webContents.isDestroyed()&&/^https?:/.test(t.view.webContents.getURL())){
      library.closed.push({space:t.space,url:t.view.webContents.getURL().split(/[?#]/)[0],profile:t.profile})
      if(library.closed.length>20)library.closed.shift()
    }
    tabs.delete(t.id)
    if(selected===t.id)selected=spaces.belongs(tabs.get(t.authParent))?t.authParent:spaces.list().at(-1)?.id
    if(!spaces.list().length)visible=false
    if(!closing)library.checkpoint()
    sync()
    if(staging&&!staging.isDestroyed()&&staging.contentView.children.includes(t.view))staging.contentView.removeChildView(t.view)
    if(!t.view.webContents.isDestroyed())t.view.webContents.close({waitForBeforeUnload:false})
    if(!t.persistent&&![...tabs.values()].some(x=>x.profile===t.profile)){
      profiles.delete(t.profile)
      t.session.releaseBrowser()
      void t.session.clearStorageData().catch(()=>{})
    }
  }
  function profileFor(key){
    if(profiles.has(key))return profiles.get(key)
    const ses=session.fromPartition(key)
    const find=wc=>[...tabs.values()].find(t=>t.view.webContents===wc)
    ses.setPermissionCheckHandler(()=>false)
    ses.setPermissionRequestHandler(async(wc,permission,done,details)=>{
      const t=find(wc)
      if(!t||t.view!==attached||!['geolocation','media','notifications'].includes(permission)||!details.isMainFrame)return done(false)
      const origin=safe(wc.getURL())
      try{
        const r=await dialog.showMessageBox(win,{message:origin+' 请求 '+permission,buttons:['拒绝','允许一次'],cancelId:0,defaultId:0})
        done(r.response===1&&t.view===attached&&!wc.isDestroyed()&&origin===safe(wc.getURL()))
      }catch{done(false)}
    })
    ses.setDisplayMediaRequestHandler((_,done)=>done({}))
    ses.webRequest.onBeforeRequest((d,done)=>{
      let t=find(d.webContents)||[...tabs.values()].find(x=>x.view.webContents.id===d.webContentsId)
      if(!t)try{t=batches.requestingTab(ses,d)}catch{return done({cancel:true})}
      policy.filter(t,d).then(()=>done({}),()=>done({cancel:true}))
    })
    const download=(event,item,wc)=>library.download(event,item,find(wc))
    ses.on('will-download',download)
    ses.releaseBrowser=()=>{
      ses.removeListener('will-download',download)
      ses.setPermissionRequestHandler(null)
      ses.setPermissionCheckHandler(null)
      ses.setDisplayMediaRequestHandler(null)
      ses.webRequest.onBeforeRequest(null)
      delete ses.releaseBrowser
    }
    profiles.set(key,ses)
    return ses
  }
  function create(owner,persistent=false,profile){
    if(tabs.size>=20)throw Error('本窗口各会话共用 20 个标签名额，请先到已打开网页的会话关闭不用的标签')
    const key=profile||(persistent?'persist:pi-web-'+slot:'pi-web-'+randomUUID())
    const ses=profileFor(key)
    const view=new WebContentsView({webPreferences:{session:ses,nodeIntegration:false,contextIsolation:true,sandbox:true,
      webSecurity:true,disableDialogs:true,safeDialogs:true,webviewTag:false,backgroundThrottling:false,navigateOnDragDrop:false,autoplayPolicy:'document-user-activation-required'}})
    const wc=view.webContents
    park(view)
    wc.setAudioMuted(true)
    wc.on('before-input-event',(event,key)=>{
      if(key.type==='keyDown'&&key.control&&key.shift&&key.code==='Period'&&attached===view){
        event.preventDefault()
        if(!key.isAutoRepeat)win.webContents.send('pi-event',{type:'ask-browser'})
      }
    })
    const t={id:randomUUID(),space:owner||spaces.current,view,session:ses,profile:key,owner,persistent,manual:!owner,epoch:0,documentVersion:0,version:0,
      status:owner?'后台就绪':'手动浏览',errors:[],records:[]}
    t.files=files;t.policy=policy
    tabs.set(t.id,t)
    attach(t,take)
    require('./surface.cjs').install(t,emit)
    require('./inspector.cjs').install(t,policy,win)
    wc.on('before-input-event',(e,k)=>{
      if(attached!==view||k.type!=='keyDown'||!k.control||k.isAutoRepeat)return
      const op=({KeyL:'address',KeyT:k.shift?'restore':'new',KeyW:'close',KeyF:'find',KeyP:'print',Equal:'in',Minus:'out'})[k.code]
      if(op){e.preventDefault();win.webContents.send('pi-event',{type:'web-shortcut',op})}
    })
    wc.on('destroyed',()=>{if(tabs.has(t.id))close(t)})
    wc.setWindowOpenHandler(({url})=>{
      if(t.manual&&attached===view&&tabs.size<20&&/^https?:/.test(url)){
        const child=create(null,persistent,key)
        if(t.attention)child.authParent=t.id
        selected=child.id
        sync()
        void child.view.webContents.loadURL(url).catch(()=>{})
      }else if(!t.manual&&/^https?:/.test(url)){
        t.popup=url
        t.popupSeq=(t.popupSeq||0)+1
      }
      return {action:'deny'}
    })
    for(const name of ['will-navigate','will-redirect'])wc.on(name,(e,url)=>{
      if(!/^https?:/.test(url))e.preventDefault()
    })
    wc.on('did-start-navigation',(_,url,inPlace,main)=>{
      if(main&&t.readGrant){t.readGrant=null;t.status='手动浏览';emit()}
      if(main&&t.picking){
        t.picking=t.pick=null
        win.webContents.send('pi-event',{type:'ask-cancel',id:t.id})
        sync()
      }
      if(main){if(!inPlace){t.child=t.screen=null;t.resetAnalysis();t.fileOrigin=null;t.popup=t.lastPopup=null}t.epoch++;t.prefix=t.frame=t.note=t.context=null;t.crashed=false}
    })
    wc.on('did-navigate',(_,url)=>{
      // Unlike epoch, this advances only after a new main document commits.
      t.documentVersion++
      if(/^https?:/.test(url))delete t.restoring
      if(persistent&&/^https?:/.test(url)){
        const link=require('./state.cjs').locator(url).split('?')[0]
        policy.data.dates.unshift({profile:t.profile,time:Date.now(),url:link});policy.data.dates.splice(200)
        history.unshift(link);history.splice(200);library.checkpoint()
      }
      emit()
    })
    wc.on('did-finish-load',async()=>{
      if(!t.manual||!t.attention||wc.isDestroyed())return
      try{
        const clear=await wc.executeJavaScriptInIsolatedWorld(776,[{code:"!document.querySelector('input[type=password],input[autocomplete=one-time-code],iframe[src*=captcha]')"}])
        if(clear&&t.manual&&t.attention){t.status='页面已更新，请检查后交还';emit()}
      }catch{}
    })
    wc.on('page-title-updated',emit)
    wc.on('render-process-gone',()=>{t.crashed=true;t.version++;t.status='页面崩溃';sync()})
    return t
  }
  function owned(id,owner){
    const t=tabs.get(id)
    if(!t||t.owner!==owner)throw Error('该标签未授权给当前对话')
    return t
  }
  function checkTab(t,origin){
    if(!origin)return
    const current=t.view.webContents.getURL()
    if(current&&current!=='about:blank')checkSiteOrigin(origin,current)
  }
  async function route(t,a,ctx,emit){
    if(files.operations.includes(a.action))return files.run(a,{...ctx,job:t.job?.id})
    if(a.action==='new_tab')return execute(create(ctx.owner,t.persistent,t.profile),{action:'open',url:address(a.url)},ctx)
    return perform(t,a,emit)
  }
  async function execute(t,a,ctx){
    validateWait(a)
    if(t.taskOwner&&(!t.taskRun||ctx.run!==t.taskRun||ctx.owner!==t.taskOwner))throw Error('此标签未授权给当前任务')
    if(t.picking||t.manual||t.busy||t.paused)throw Error('标签正在使用或已暂停，请等待用户交还')
    releaseFinishedJob(t)
    if(t.job&&ctx.run!==t.job.id)throw Error('标签由独立任务占用，请先停止或接管')
    const version=t.version,accessVersion=permissionVersion
    t.cancelled=()=>accessVersion!==permissionVersion||!enabled||!ctx.valid()||stopped.has(ctx.run)||version!==t.version||!tabs.has(t.id)
    t.guard=()=>{
      if(t.cancelled())throw Error('操作已中止')
      checkTab(t,ctx.siteOrigin)
    }
    t.guard()
    if(a.action==='recover'&&t.restore)checkSiteOrigin(ctx.siteOrigin,t.restore)
    if(a.action==='open')t.requested=address(a.url)
    t.mode=ctx.mode;t.once=new Set()
    t.folder=ctx.mode===2?ctx.folder:null
    if(t.persistent&&!people.lookup(t.profile)?.allowed)throw Error('身份未授权模型')
    const write=pageWrites.has(a.action)
    if(policy.data.preset==='read'&&write)throw Error('仅浏览模式已拒绝网页操作')
    if(write&&writers.has(t.profile))throw Error('同一身份正在操作，请稍后重新观察')
    if(write)writers.add(t.profile)
    t.actionTickets=ctx.tickets
    const startedAt=Date.now()
    t.busy=true;t.run=ctx.run;t.directSiteOrigin=ctx.siteOrigin
    t.lastAction=t.status=labels[a.action]||'检查页面'
    emit()
    try{
      if(t.crashed&&a.action!=='recover')throw Error('页面崩溃，请检查后恢复')
      if(!t.crashed&&!t.view.webContents.getURL())await load(t,'about:blank')
      if(t.crashed){
        if(!t.restore||t.uncertain||t.checkpoint?.changed)throw Error('请手动恢复')
        await load(t,'about:blank')
        t.guard()
      }
      const url=t.view.webContents.getURL()
      const askWrite=origin=>{
        t.guard()
        return policy.ask(t,'write',origin)
      }
      if(/^https?:/.test(url)){
        await policy.ask(t,'read',url)
        if(write)await askWrite(url)
        if(['inspect','diagnostics'].includes(a.action))await policy.ask(t,'debug',url)
        if(a.action==='viewport')await policy.ask(t,'simulate',url)
      }
      t.guard()
      if(write&&t.child)await askWrite(t.child.origin)
      t.guard()
      if(t.view.webContents.getURL()!==url)throw Error('授权期间网页已变化')
      if(write||['open','navigate','reload'].includes(a.action)){t.beforeSeq=t.seq||0;t.beforeTime=Date.now()}
      const result=await route(t,a,ctx,emit)
      // On Windows the first page must have rendered before the off-screen
      // window is shown, otherwise mouse moves can block for five seconds.
      if(staging&&!staging.isDestroyed()&&!staging.isVisible()){placeSurface();staging.showInactive()}
      if(t.job?.permission)throw Object.assign(Error('等待授权'),{beforeDispatch:false})
      t.guard()
      if(a.action!=='history'&&a.action!=='replay'){
        t.records.push({action:a.action,time:Date.now(),durationMs:Date.now()-startedAt,origin:safe(t.view.webContents.getURL()),
          snapshot:{pointer:t.cursor&&{x:t.cursor.x,y:t.cursor.y},controls:result.elements?.length,scrollY:result.scrollY,matched:result.verification?.matched,errors:t.errors.length}})
        if(t.records.length>60)t.records.shift()
      }
      if(t.popup){
        const u=new URL(t.popup)
        const origin=t.job?.siteOrigin??t.directSiteOrigin
        if(!origin||origin===u.origin)result.newTabURL=u.origin+u.pathname
        t.lastPopup=t.popup;t.popup=null
      }
      await library.record(t,a.action)
      t.status=t.dialog?'等待处理网页对话框':result.uncertain?'需核实结果':result.verification?.matched===false?'操作未生效，请核实':'已完成'
      return result
    }catch(e){
      if(!t.cancelled()){
        t.records.push({action:'失败 · '+a.action,time:Date.now(),durationMs:Date.now()-startedAt,origin:safe(t.view.webContents.getURL()),snapshot:{errors:t.errors.length,uncertain:!!t.uncertain}})
        if(t.records.length>60)t.records.shift()
        await library.record(t,'失败 · '+a.action)
      }
      if(!t.cancelled())t.status=t.uncertain?'需核实结果':'操作中断'
      if(e.beforeDispatch)throw e
      throw Error((t.uncertain?'结果未确认，禁止重发。':'')+(t.manual?t.status:clean(e.message).slice(0,180)))
    }finally{
      if(write)writers.delete(t.profile)
      if(t.persistent&&tabs.has(t.id)&&!closing){
        try{library.checkpoint()}catch{t.status='检查点写入失败'}
      }
      t.actionTickets=null
      t.once.clear()
      t.target=null
      t.busy=false
      if(t.manual&&!t.view.webContents.isDestroyed()&&t.view.webContents.debugger.isAttached())t.view.webContents.debugger.detach()
      sync()
    }
  }
  async function run(a,ctx){
    const valid=ctx.valid
    ctx={...ctx,valid:()=>valid()&&!stopped.has(ctx.run)}
    if(!enabled||!ctx.valid()||stopped.has(ctx.run)||!actions.includes(a?.action))throw Error('浏览器任务不可用')
    const requested=tabs.get(a.tab)
    if(requested?.taskOwner&&(requested.taskOwner!==ctx.owner||!requested.taskRun||requested.taskRun!==ctx.run))
      throw Error('此标签未授权给当前任务')
    if(!ctx.call)throw Error('缺少工具调用标识')
    const key=ctx.run+':'+ctx.call
    if(calls.has(key))throw Error('请求已处理，请重新观察，禁止重复派发')
    calls.set(key,ctx.run)
    if(a.action==='verify_annotation'){
      if(!ctx.ids?.includes(a.ref))throw Error('仅可核实本轮已发送的标注')
      const note=annotations.records.get(a.ref)
      if(note?.owner===ctx.owner)checkSiteOrigin(ctx.siteOrigin,note.url)
      const {image,...result}=await annotations.verify(a.ref,ctx.owner)
      if(ctx.valid())win.webContents.send('pi-event',{type:'ask-result',owner:ctx.owner,result:{...result,image}})
      return {...result,image:image?.split(',')[1]}
    }
    const mine=[...tabs.values()].filter(t=>t.owner===ctx.owner&&(!t.taskOwner||t.taskRun===ctx.run))
    if(a.action.startsWith('external_')){
      const result=await external.run(a,ctx)
      if(a.action!=='external_import')return result
      a={action:'open',url:result.url,identity:'private'}
    }
    if(a.action==='wait_tasks')return jobs.wait(ctx,a)
    if(a.action==='stop_task'){jobs.control(ctx.owner,{cmd:'cancel',ref:a.ref});return {stopped:true}}
    if(files.operations.includes(a.action))return files.run(a,ctx)
    if(a.action==='tasks'){const tasks=jobs.list(ctx.owner);jobs.ack(ctx.owner,tasks.map(x=>x.id));return {tasks}}
    if(a.action==='agent'){
      if(policy.data.strategy==='direct')throw Error('用户设置为主模型直接执行')
      return jobs.start(ctx,a)
    }
    if(a.action==='strategy')return {strategy:policy.data.strategy,identityHint:'通常省略 identity，临时访问用 private。只有已授权标签可搭配 current',identities:policy.data.people.filter(p=>p.allowed),limit:policy.data.limit}
    // Without an explicit parent, resolve identity and policy exactly as open.
    // Never infer an existing signed-in tab or ignore an invalid parent id.
    if(a.action==='new_tab'&&a.tab===undefined)a={...a,action:'open'}
    if(a.action==='open'&&policy.data.strategy==='agent'){
      if(!a.text)throw Error('已启用独立智能体，请用 agent 并填写完整任务目标')
      return jobs.start(ctx,a)
    }
    if(a.action==='popup'){
      for(const t of mine)if(t.popup||t.lastPopup)releaseFinishedJob(t)
      const pending=mine.filter(t=>!t.job&&(t.popup||t.lastPopup))
      const parent=owned(a.tab??(pending.length===1?pending[0].id:null),ctx.owner)
      if(parent.job||parent.manual||parent.paused||parent.busy||parent.picking)throw Error('原标签已暂停或被接管')
      checkTab(parent,ctx.siteOrigin)
      const url=address(parent.popup||parent.lastPopup)
      checkSiteOrigin(ctx.siteOrigin,url)
      parent.popup=parent.lastPopup=null
      const child=create(ctx.owner,parent.persistent,parent.profile)
      return execute(child,{action:'open',url},ctx)
    }
    if(a.action==='tabs'){
      const scoped=mine.filter(t=>!ctx.siteOrigin||safe(t.view.webContents.getURL())===ctx.siteOrigin)
      return {tabs:scoped.map(t=>t.manual?{tab:t.id,status:t.status,manual:true}:{tab:t.id,status:t.status,title:clean(t.view.webContents.getTitle()).slice(0,100),path:clean(t.view.webContents.getURL().split(/[?#]/)[0].replace(/^https?:\/\/[^/]+/,'')),origin:safe(t.view.webContents.getURL()),checkpoint:t.checkpoint})}
    }
    if(a.action==='open_many'){
      if(policy.data.strategy==='agent')throw Error('请按站点启动独立任务')
      const urls=[...new Set(a.urls.map(address))]
      if(!urls.length||urls.length>policy.data.limit||tabs.size+urls.length>20)throw Error('并行页面数超限')
      const profile=mine.find(x=>!x.manual&&!x.persistent&&!x.job)?.profile||'pi-web-'+randomUUID()
      return {pages:await Promise.all(urls.map(async url=>{
        const selectedProfile=await people.resolve(ctx.owner,a,url)
        if(!ctx.valid()||!enabled)throw Error('任务已停止')
        const t=create(ctx.owner,selectedProfile.persistent,selectedProfile.profile||profile)
        try{
          const r=await execute(t,{action:'open',url},ctx)
          return {tab:t.id,origin:r.origin,title:r.title,text:r.text?.slice(0,2000)}
        }catch(e){return {tab:t.id,error:e.message}}
      }))}
    }
    if(a.action==='extract'){
      const list=[...new Set(a.tabs||[])].slice(0,6).map(id=>owned(id,ctx.owner))
      const pages=[]
      for(let i=0;i<list.length;i+=policy.data.limit)pages.push(...await Promise.all(list.slice(i,i+policy.data.limit).map(async t=>{
        try{return {tab:t.id,...await execute(t,{action:'extract',index:a.index},ctx)}}
        catch(e){return {tab:t.id,error:e.message}}
      })))
      return {pages}
    }
    let t
    if(a.action==='open'){
      const pending=mine.find(x=>x.uncertain&&x.requested===address(a.url))
      if(pending)throw Error('已有结果不明的标签，请先用 tabs 核实 '+pending.id)
      address(a.url)
      const identity=await people.resolve(ctx.owner,a,a.url)
      if(!ctx.valid()||!enabled)throw Error('任务已停止')
      t=create(ctx.owner,identity.persistent,identity.profile||(!a.identity&&mine.find(x=>!x.persistent&&!x.manual&&!x.job)?.profile||undefined))
    }else t=owned(a.tab||(mine.length===1?mine[0].id:null),ctx.owner)
    checkTab(t,ctx.siteOrigin)
    if(t.picking)throw Error('用户正在标注，请等待')
    if(a.show&&spaces.belongs(t)&&!visible&&!t.manual){
      selected=t.id;visible=true;sync()
      if(a.action==='open'){
        // Size the initial layout before navigation. Later resizes must not invalidate live targets.
        for(let i=0;i<12&&!bounds;i++)await new Promise(resolve=>setTimeout(resolve,16))
        if(bounds&&tabs.has(t.id)&&!t.manual)t.view.setBounds({x:0,y:0,width:bounds.width,height:Math.max(240,bounds.height)})
      }
    }
    if(a.action==='handoff'){t.run=ctx.run;take(t,'需要人工协助');return {tab:t.id,waiting:true}}
    if(a.action==='close'){
      if(t.manual||t.paused||t.persistent||t.busy)throw Error('请用户手动关闭')
      close(t);return {closed:true}
    }
    return {tab:t.id,...await execute(t,a,ctx)}
  }
  function restorePages(auto){
    let active
    for(const row of spaces.remaining()){
      if(tabs.size>=20)break
      if(row.review&&(auto||dialog.showMessageBoxSync(win,{message:'该页面上次有未确认操作，仅打开网址复核？',detail:safe(row.url),buttons:['跳过','打开'],defaultId:0,cancelId:0})!==1))continue
      let url
      try{url=address(row.url)}catch{spaces.remove(row);continue}
      const page=create(null,true,row.profile)
      spaces.remove(row)
      page.restoring=row
      page.pinned=row.pinned
      if(row.active)active=page.id
      if(!auto||!selected)selected=page.id
      if(!auto)visible=true
      void page.view.webContents.loadURL(url).catch(()=>{})
    }
    selected=active||selected
  }
  async function ui(a,owner,mode,folder,ctx={models:[]}){
    if(a.op==='prepare-window'){
      if(!visible)throw Error('请先打开工作面板')
      return workspaceWindow.prepare(win,()=>{
        if(surface===win||win.isDestroyed())return
        surface=win;bounds=null;sync()
      })
    }
    if(a.op==='show-window'||a.op==='show-owner'){
      const child=workspaceWindow.current(win)
      if(child){
        const target=a.op==='show-window'?child:win
        if(target.isMinimized())target.restore()
        target.show()
      }
      return !!child
    }
    if(a.op==='enter-space'){
      if(ctx.owner&&ctx.owner===a.chatId){
        ;({selected,visible}=spaces.enter(ctx.owner,mode,selected,visible,ctx.canReturn,id=>api.forget(id)))
        if(policy.data.startup)restorePages(true)
        sync()
      }
      return
    }
    if(a.op==='pick-end'){
      const tab=tabs.get(a.id||selected)
      if(tab?.picking&&spaces.belongs(tab))await annotations.end(tab)
      return
    }
    if(a.op==='consent'&&a.scope==='deny')return policy.answer(a.ref,'deny')
    if(spaces.current&&ctx.owner&&ctx.owner!==spaces.current&&!['claim','recover-safe','center','bounds','hide','state','frame','preferences','set-identity'].includes(a.op))throw Error('请先取消固定工作面板，再操作当前会话的标签')
    const identityMode=a.identityMode??mode
    if(a.op==='set-identity'){
      if(a.key==='chat'&&identityMode!==mode)throw Error('只能调整当前模式的会话身份')
      return spaces.configure(ctx.owner,identityMode,a.key,a.value)
    }
    const t=tabs.get(a.id||selected)
    if(t&&!spaces.belongs(t)&&!['center','claim','recover-safe','preferences'].includes(a.op))throw Error('标签不属于当前会话')
    if(a.fromChat&&(!t||!owner||t.owner!==owner))throw Error('该网页已经离开当前对话')
    if(a.op?.startsWith('batch-')){
      const result=await batches.ui(owner,t,a,ctx.batchModel)
      if(a.op==='batch-locate'){require('electron').shell.showItemInFolder(result);return true}
      return result
    }
    if(t&&a.op==='pick-start'){
      if(t.job?.running)throw Error('请先暂停独立任务')
      if(t.owner&&t.owner!==owner)throw Error('该标签属于其他对话')
      policy.check(t,'read',t.view.webContents.getURL())
    }
    if(a.op==='login-again'&&t?.manual&&t.attention&&t.handoffKind==='login'){
      await t.view.webContents.loadURL(address(t.restore||t.requested||t.view.webContents.getURL()));return
    }
    if(a.op!=='pick-files'&&a.op.startsWith('pick-'))return annotations.ui(t,a,{owner,mode,folder})
    if(a.op==='verify-note')return annotations.verify(a.ref,owner,!!a.refresh)
    if(a.op==='drop-note'){
      if(annotations.records.get(a.ref)?.owner===owner)annotations.records.delete(a.ref)
      return
    }
    if(t?.picking&&a.op==='frame')return null
    if(a.op==='dialog-answer'&&t?.dialog)return t.answer(a,true)
    if(a.op==='preferences'){
      const {jobs:stored,...settings}=policy.data
      return {current:t&&!t.view.webContents.isDestroyed()?{profile:t.profile,url:safe(t.view.webContents.getURL())}:undefined,settings:{...settings,...spaces.preference(ctx.owner,identityMode),enabled,sound,preset:settings.preset||(Object.keys(settings.defaults).length?'custom':'ask'),jobs:stored.filter(j=>j.owner===owner).map(({sealed,...x})=>({...x,available:!!sealed}))},types:policy.types,
        models:ctx.models,tasks:owner?jobs.list(owner):[],restore:spaces.remaining().length}
    }
    if(a.op==='retry-download'&&owner)return files.run({action:'download_retry',ref:a.ref},{owner,valid:()=>true})
    if(a.op==='companion'){
      const r=await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']})
      if(!r.canceled){
        const path=require('node:path'),fs=require('node:fs/promises')
        const dir=path.join(r.filePaths[0],'pi-browser-'+randomUUID().slice(0,6))
        await fs.mkdir(dir)
        for(const name of ['manifest.json','pair.html','pair.js','worker.js'])await fs.copyFile(path.join(__dirname,'companion',name),path.join(dir,name))
        shell.showItemInFolder(path.join(dir,'manifest.json'))
      }
      return
    }
    if(a.op==='bridge'){
      if(!owner||mode===1&&a.cmd==='grant'&&a.readOnly!==true)throw Error('查阅模式仅支持只读授权')
      if(a.cmd==='quote')return external.quote(owner,a,()=>!win.isDestroyed()&&(!spaces.current||spaces.current===owner))
      return external.ui(owner,a)
    }
    if(a.op==='consent')return policy.answer(a.ref,a.scope)
    if(a.op==='tls'&&t){
      const wc=t.view.webContents
      if(t.busy||t.picking||!wc.getURL().startsWith('https:'))throw Error('当前网页暂时无法读取证书')
      const own=!wc.debugger.isAttached()
      if(own)wc.debugger.attach('1.3')
      try{
        const {tableNames}=await wc.debugger.sendCommand('Network.getCertificate',{origin:safe(wc.getURL())})
        const cert=new (require('node:crypto').X509Certificate)(Buffer.from(tableNames[0],'base64'))
        return {subject:cert.subject,issuer:cert.issuer,from:cert.validFrom,to:cert.validTo}
      }finally{if(own&&wc.debugger.isAttached())wc.debugger.detach()}
    }
    if(a.op==='archive'&&a.remove&&dialog.showMessageBoxSync(win,{message:'删除本聊天已保存的录像？',buttons:['取消','删除'],cancelId:0,defaultId:0})!==1)return
    if(a.op==='archive')return delivery.archived(owner,!!a.remove)
    if(a.op==='video'&&owner)return !!await delivery.save('webm',a.bytes)
    if(a.op==='deliver'&&owner){
      const job=jobs.list(owner).find(x=>x.id===a.ref)
      const page=tabs.get(job?.tab||a.id)
      if(!job&&page?.owner!==owner)throw Error('未授权此任务')
      const frames=library.frames.filter(f=>f.owner===owner&&(job?f.job===job.id:f.tab===a.id))
      const report=delivery.report(job,page?.records||[],frames,a.format)
      if(a.chat)return report
      const file=await delivery.save(a.format,report)
      if(file)return files.register(owner,file,'导出',job?.id)
      return
    }
    if(a.op==='dev'&&owner){
      if(!t||t.owner!==owner||!['performance','console','network','diagnostics','body','layout_source','profile_cpu','trace','assets','responsive','comparison','webmcp','thumbnail','export_assets','manifest','simulate'].includes(a.action))throw Error('请先将标签交给当前聊天')
      return execute(t,a,{owner,mode,folder,run:'ui-'+randomUUID(),valid:()=>t.owner===owner})
    }
    if(a.op==='center'&&!owner)return {tasks:[],files:[],other:[]}
    if(a.op==='center')return {tasks:jobs.list(owner),files:files.list(owner),other:jobs.list().filter(x=>x.owner!==owner).map(({owner,status,title})=>({owner,status,title}))}
    if(a.op==='recover-safe'&&(!enabled||!owner||policy.data.recovery!=='safe'))return
    if(a.op==='recover-safe'&&owner&&policy.data.recovery==='safe'){
      for(const row of [...policy.data.jobs])if(row.owner===owner&&row.sealed&&!row.review&&!jobs.all.has(row.id)&&['执行中','思考中','排队中'].includes(row.status)){
        const old=require('./state.cjs').unseal(row.sealed)
        if(old?.identity==='private'&&!old.changed&&!old.evidence.some(x=>require('./scheduler.cjs').mutations.includes(x.action)))await jobs.restore(ctx,row.id)
      }
      return
    }
    if(a.op==='claim')return owner&&a.owner===owner?jobs.claim(owner):[]
    if(a.op==='pick-files'&&owner)return files.pick(owner)
    if(a.op==='job'&&owner){
      if(a.cmd==='stop-all'&&dialog.showMessageBoxSync(win,{message:'停止本聊天所有未完成的浏览器任务？',detail:'已执行的操作不会撤销。',buttons:['取消','全部停止'],defaultId:0,cancelId:0})!==1)return
      return jobs.control(owner,a)
    }
    if(a.op==='access'){
      if(a.cmd==='reset'&&dialog.showMessageBoxSync(win,{message:'重置所有浏览器站点权限？',buttons:['取消','重置'],cancelId:0,defaultId:0})!==1)return
      if(['preset','default','reset'].includes(a.cmd))permissionVersion++
      if(a.cmd!=='list')for(const x of tabs.values()){
        x.once?.clear();x.ticket=null;x.actionTickets?.clear();x.job?.deferred?.tickets.clear()
      }
      return policy.admin(a)
    }
    if(a.op==='people'){const result=await people.manage(a);if(a.cmd==='delete'&&!people.lookup(a.person))for(const row of spaces.restore.slice())if(row.profile===a.person)spaces.remove(row);jobs.pump();emit();return result}
    if(a.op==='start-job'){
      if(!enabled||!owner)throw Error('浏览器不可用')
      return a.ref?jobs.restore(ctx,a.ref):jobs.start(ctx,a)
    }
    switch(a.op){
      case 'identity':{
        if(!people.lookup(a.person))throw Error('身份不可用')
        selected=create(null,true,a.person).id;visible=true;break
      }
      case 'session':restorePages(false);break
      case 'duplicate':case 'restore':{
        if(a.op==='duplicate'&&!t.manual)throw Error('请先接管标签')
        const index=library.closed.findLastIndex(row=>spaces.belongs(row)&&people.lookup(row.profile))
        const entries=a.op==='duplicate'?[{url:address(t.view.webContents.getURL()),profile:t.profile}]:index<0?[]:library.closed.splice(index,1)
        for(const entry of entries){
          if(!entry||tabs.size>=20)continue
          if(entry.review){if(dialog.showMessageBoxSync(win,{message:'该页面上次有未确认操作，仅打开网址复核？',detail:safe(entry.url),buttons:['跳过','打开'],defaultId:0,cancelId:0})!==1)continue}
          const x=create(null,entry.profile.startsWith('persist:'),entry.profile)
          x.pinned=entry.pinned;selected=x.id;visible=true
          void x.view.webContents.loadURL(address(entry.url)).catch(()=>{})
        }
        break
      }
      case 'pin':case 'move':{
        const array=[...tabs.values()].filter(x=>x!==t)
        if(a.op==='pin')t.pinned=!t.pinned
        array.splice(Math.max(0,array.findIndex(x=>x.id===a.before)),0,t)
        tabs.clear()
        for(const x of array.sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)))tabs.set(x.id,x)
        library.checkpoint();break
      }
      case 'url-tab':{
        const href=address(a.url)
        const page=create(null,true,spaces.profile())
        if(!a.background){visible=true;selected=page.id}
        sync()
        await page.view.webContents.loadURL(href)
        break
      }
      case 'new':
        if(a.previewOwner&&a.previewOwner!==ctx.owner)throw Error('会话已切换')
        selected=create(null,!!a.persistent,a.persistent?spaces.profile():undefined).id
        visible=true
        if(a.previewOwner){sync();return selected}
        break
      case 'show':visible=true;selected=t?.id||spaces.list().at(-1)?.id||create(null,true,spaces.profile()).id;library.checkpoint();break
      case 'hide':visible=false;break
      case 'bounds':{
        const target=a.separate?workspaceWindow.current(win):win
        if(!target)return
        const still=a.arranging&&!a.rect&&target===win?transitionImage(t):null
        surface=target
        bounds=a.rect
        sync()
        return still
      }
      case 'sound':sound=typeof a.value==='boolean'?a.value:!sound;policy.data.sound=sound;policy.save();break
      case 'enabled':
        enabled=typeof a.value==='boolean'?a.value:!enabled;policy.data.enabled=enabled;policy.save()
        if(!enabled){external.stop();for(const x of tabs.values())if(x.owner||x.readGrant)take(x)}
        else jobs.pump()
        break
      case 'clear':history.length=0;policy.save();return library.ui(t,{op:'clear-category',key:'downloads'},owner)
      case 'records':return t?.records||[]
      case 'cookies':{
        if(!t)return []
        return (await t.session.cookies.get({})).map(c=>c.domain).filter((v,i,l)=>l.indexOf(v)===i)
      }
      case 'erase':
        if(t){
          if(dialog.showMessageBoxSync(win,{message:'清除该会话全部网站数据并退出登录？',buttons:['取消','清除'],defaultId:0,cancelId:0})!==1)break
          for(const x of tabs.values())if(t.session===x.session)take(x)
          await t.session.clearStorageData()
          await t.session.clearCache()
        }
        break
      case 'frame':
        if(t&&!t.manual&&visible&&!t.crashed&&t.id===selected){
          if(!t.connected||t.view.webContents.isLoadingMainFrame())return null
          try{
            const img=await t.view.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})
            const data=!img.isEmpty()&&img.toJPEG(80).toString('base64')
            if(data&&!t.manual&&visible&&selected===t.id)return 'data:image/jpeg;base64,'+data
          }catch{ /* The first compositor frame can be unavailable during navigation. */ }
        }
        return null
      case 'close':if(t)close(t);break
      case 'take':
        if(t){
          if(a.fromChat){selected=t.id;visible=true}
          take(t)
        }
        break
      case 'stop':
        if(t){
          const run=a.fromChat&&!t.job&&t.run&&!String(t.run).startsWith('ui-')?t.run:null
          if(run){
            stopped.add(run)
            ctx.onBrowserStop?.(run)
          }
          else jobs.stop(t)
          for(const x of run?tabs.values():[t]){
            if(run&&(x.job||x.run!==run||x.owner!==owner))continue
            take(x);x.owner=null;x.run=null;x.job=null;x.paused=false;x.status='已停止'
          }
        }
        break
      case 'pause':
        if(t)releaseFinishedJob(t)
        if(t?.job&&!t.manual){jobs.control(t.owner,{ref:t.job.id,cmd:t.paused?'resume':'pause'});break}
        if(t&&!t.manual){t.version++;if(t.busy)t.view.webContents.stop();t.paused=!t.paused;t.status=t.paused?'已暂停':'后台就绪';if(!t.paused)jobs.resume(t)}
        break
      case 'give':{
        let choice
        if(mode!==1&&t?.manual&&!t.owner&&!t.readGrant){
          choice=dialog.showMessageBoxSync(win,{message:'本次任务可以如何使用此标签？',
            detail:'网页内容可能发送给模型。操作授权还允许截图和页面交互，任务结束自动收回。',
            buttons:['取消','仅读取正文','允许操作'],defaultId:0,cancelId:0})
          if(!choice)break
        }
        if(mode===1||choice===1||t?.readGrant){
          if(!t||!enabled||!ctx.owner||ctx.owner!==t.space||!t.manual||t.owner||t.busy||t.job)
            throw Error('请在本会话选择手动浏览的标签')
          if(t.readGrant){t.readGrant=null;t.status='手动浏览';break}
          const wc=t.view.webContents,url=wc.getURL(),epoch=t.epoch
          if(!/^https?:/.test(url)||wc.isLoadingMainFrame())throw Error('请等待网页加载完成')
          if(t.persistent&&!people.lookup(t.profile)?.allowed)throw Error('请先在身份中心允许模型使用此身份')
          policy.check(t,'read',url)
          if(!choice&&dialog.showMessageBoxSync(win,{message:'允许下一次提问读取此标签的正文？',detail:new URL(url).origin+' · 仅本页，不允许操作。导航、撤销或任务结束后失效。',buttons:['取消','允许只读'],defaultId:0,cancelId:0})!==1)break
          if(wc.isDestroyed()||wc.getURL()!==url||t.epoch!==epoch||!spaces.belongs(t))throw Error('页面已变化，请重新选择')
          for(const other of tabs.values())if(other.readGrant?.owner===ctx.owner){other.readGrant=null;other.status='手动浏览'}
          t.readGrant={owner:ctx.owner,url,epoch}
          t.status='下一次提问可只读'
          break
        }
        if(t&&owner&&(!t.space||owner===t.space)&&enabled&&!t.busy&&(!t.owner||owner===t.owner)){
          if([...tabs.values()].some(x=>x.session===t.session&&x.owner&&x.owner!==owner))
            throw Error('同一会话已交给其他对话，请新建临时标签')
          if(!choice&&dialog.showMessageBoxSync(win,{message:'允许当前对话读取和操作此标签？',detail:'网页内容和截图可能发送给模型。请先完成登录并离开敏感页面。',buttons:['取消','交给模型'],defaultId:0,cancelId:0})!==1)break
          if(!t.owner){t.taskOwner=owner;t.taskRun=ctx.activeRun||null;t.records=[];t.errors=[];t.checkpoint=t.restore=t.popup=t.lastPopup=null;t.resetAnalysis()}
          if(t.persistent&&!people.lookup(t.profile)?.allowed)throw Error('请先在身份中心允许模型使用此身份')
          if(t.job?.pending)throw Error('请在任务中心核实未确认操作')
          if(t.resumeRecord&&t.owner===owner)t.recording=t.resumeRecord
          t.resumeRecord=null;t.child=null;t.uncertain=false;t.owner=owner;t.handoffKind=null;t.manual=t.paused=t.attention=false;t.version++;t.status='后台就绪';jobs.resume(t)
        }else throw Error('请在原对话内交还标签，并检查浏览器设置')
        break
      }
      case 'go':case 'back':case 'forward':case 'refresh':
        if(t?.manual&&!t.busy){
          const wc=t.view.webContents
          if(a.op==='go')t.once=new Set()
          if(a.op==='go')await wc.loadURL(address(a.url))
          if(a.op==='back')wc.navigationHistory.goBack()
          if(a.op==='forward')wc.navigationHistory.goForward()
          if(a.op==='refresh')wc.reload()
        }
        break
      case 'state':break
      default:return library.ui(t,a,owner)
    }
    sync()
  }
  function beginRead(owner,run){
    if(enabled&&run)for(const tab of tabs.values())
      if(tab.taskOwner===owner&&owner&&!tab.taskRun)tab.taskRun=run
    const t=[...tabs.values()].find(t=>t.readGrant?.owner===owner&&!t.readGrant.run&&spaces.belongs(t))
    if(!enabled||!run)return
    if(!t)return undefined
    t.readGrant.run=run
    return t.id
  }
  async function readPage(a,ctx){
    const t=tabs.get(ctx.readTab),g=t?.readGrant
    if(a?.action!=='observe'||a.tab&&a.tab!==ctx.readTab||!g||!g.run||g.run!==ctx.run||g.owner!==ctx.owner)
      throw Error('仅允许读取本次指定的标签正文')
    const wc=t.view.webContents
    function check(){
      if(!enabled||!ctx.valid()||!spaces.belongs(t)||t.readGrant!==g||t.epoch!==g.epoch||!t.manual||t.owner||
        t.busy||wc.isDestroyed()||wc.isLoadingMainFrame()||wc.getURL()!==g.url||t.persistent&&!people.lookup(t.profile)?.allowed)
        throw Error('标签授权已失效')
      policy.check(t,'read',g.url)
    }
    check()
    const text=await wc.executeJavaScriptInIsolatedWorld(999,[{code:"(document.body?.innerText||'').slice(0,24000)"}])
    check()
    return {tab:t.id,origin:safe(g.url),text}
  }
  const api={ui,externalRead:owner=>enabled&&external.canRead(owner),beginRead,consumeBatch:batches.consume,strategy:()=>policy.data.strategy,ack:(owner,ids)=>jobs.ack(owner,ids),attach:files.attach,forget(owner){
    batches.forget(owner)
    spaces.forget(owner)
    if(!win.isDestroyed())win.webContents.send('pi-event',{type:'workspace-forgotten',owner})
    jobs.forget(owner);files.forget(owner);external.forget(owner);void delivery.archived(owner,true)
    for(const t of [...tabs.values()])if(t.owner===owner||t.space===owner)close(t,true)
    library.checkpoint()
    for(const grants of [people.grants,policy.grants])for(const key of grants.keys())if(key.startsWith(owner+' '))grants.delete(key)
  },async request(a,ctx){
    if(ctx.readTab==='external-read'&&['external_tabs','external_read'].includes(a.action))
      return {text:JSON.stringify(await run(a,ctx))}
    const {image,...result}=ctx.mode===1||ctx.readTab?await readPage(a,ctx):await run(a,ctx)
    return {text:JSON.stringify(result),image}
  },end(id){
    for(const [key,run] of calls)if(run===id)calls.delete(key)
    stopped.delete(id)
    api.releaseTaskTabs(id)
  },releaseTaskTabs(id){
    let changed=false
    for(const t of tabs.values())if(id&&t.taskRun===id){
      take(t)
      t.owner=t.taskOwner=t.taskRun=t.run=null
      t.paused=false
      changed=true
    }
    for(const t of tabs.values())if(t.readGrant?.run===id){t.readGrant=null;t.status='手动浏览';changed=true}
    for(const t of tabs.values())if(t.run===id){t.version++;t.run=null;t.directSiteOrigin=undefined;changed=true}
    if(changed)emit()
  }}
  jobs=require('./jobs.cjs').jobs({execute,create,emit,policy,api,tabs,people,win,take,files,enabled:()=>enabled})
  api.downloadEvents=()=>downloads.map(({id,name,status})=>({id,name,status}))
  hosts.set(win,api)
  win.once('closed',()=>{
    closing=true;clearInterval(timer);batches.forget()
    try{jobs.shutdown()}catch{}
    for(const t of [...tabs.values()])close(t)
    for(const ses of profiles.values())ses.releaseBrowser()
    for(const event of displayEvents)screen.off(event,placeSurface)
    if(staging&&!staging.isDestroyed())staging.destroy()
    profileSlots.delete(slot)
  })
  return api
}
module.exports={host,downloads:win=>hosts.get(win)?.downloadEvents()||[],forget:(win,id)=>hosts.get(win)?.forget(id)}
