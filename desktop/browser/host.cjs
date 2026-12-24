const {BaseWindow,WebContentsView,session,shell,dialog}=require('electron')
const {randomUUID}=require('node:crypto')
const {actions}=require('./tool.cjs')
const {attach,clean}=require('./page.cjs')
const {perform,address,safe,load}=require('./actions.cjs')
const hosts=new WeakMap()
const profileSlots=new Set()
const labels={open:'打开网页',navigate:'导航',observe:'读取页面',click:'点击',drag:'拖动',fill:'填写',select:'选择',wait:'等待加载',extract:'提取内容',screenshot:'查看画面',reload:'刷新验证'}
function host(win){
  if(hosts.has(win))return hosts.get(win)
  let slot=1
  while(profileSlots.has(slot))slot++
  profileSlots.add(slot)
  const tabs=new Map(),profiles=new Map(),calls=new Map(),stopped=new Set()
  let staging,selected,attached,bounds,sound=true,enabled=true,visible=false
  const policy=require('./policy.cjs').policy(win,slot)
  const history=policy.data.history,downloads=[],writers=new Set()
  const restore=policy.data.sessions.slice()
  let jobs,closing=false
  const emit=()=>{
    if(win.isDestroyed())return
    win.webContents.send('pi-event',{type:'browser-state',selected,enabled,sound,visible,history,downloads,engine:policy.data.engine,bookmarks:policy.data.bookmarks,
      tabs:[...tabs.values()].map(t=>({id:t.id,url:t.view.webContents.getURL(),title:t.view.webContents.getTitle().slice(0,70),
        back:t.view.webContents.navigationHistory.canGoBack(),forward:t.view.webContents.navigationHistory.canGoForward(),
        epoch:t.epoch,pinned:t.pinned,recording:t.recording,job:t.job?.status,persistent:t.persistent,status:t.status,manual:t.manual,paused:t.paused,owner:!!t.owner,attention:t.attention,
        cursor:t.cursor,note:t.note,busy:t.busy,crashed:t.crashed}))})
  }
  const library=require('./library.cjs').library({win,tabs,policy,emit,downloads})
  const timer=setInterval(()=>{for(const t of tabs.values())if(t.recording&&!t.paused)void library.record(t,'录像')},1000)
  const annotations=require('./annotations.cjs').create(sync)
  function sync(){
    const t=tabs.get(selected)
    const next=visible&&bounds&&t?.manual&&!t.picking&&!t.busy&&!t.crashed?t.view:null
    if(win.isDestroyed())return
    if(attached&&attached!==next){
      win.contentView.removeChildView(attached)
      if([...tabs.values()].some(x=>x.view===attached))park(attached,true)
    }
    if(next){
      if(next!==attached){
        staging?.contentView.removeChildView(next)
        win.contentView.addChildView(next)
      }
      next.setBounds(bounds)
    }
    attached=next
    emit()
  }
  // Keep detached tabs on a non-activating native surface for Chromium compositing.
  function park(view,keep=false){
    staging??=new BaseWindow({show:false,focusable:false,skipTaskbar:true,width:1200,height:800})
    staging.contentView.addChildView(view)
    if(!keep)view.setBounds({x:0,y:0,width:1200,height:800})
  }
  function take(t,reason){
    t.version++
    if(t.busy&&!t.view.webContents.isDestroyed())t.view.webContents.stop()
    t.manual=true;t.recording=false;t.once?.clear()
    t.prefix=t.frame=t.cursor=null
    t.status=reason||'手动浏览'
    if(reason&&!t.attention&&sound)shell.beep()
    t.attention=!!reason
    if(!t.view.webContents.isDestroyed()&&t.view.webContents.debugger.isAttached()&&!t.busy)t.view.webContents.debugger.detach()
    sync()
  }
  function close(t){
    t.version++
    jobs.stop(t)
    library.discard(t.id)
    if(!closing&&t.persistent&&!t.view.webContents.isDestroyed()&&/^https?:/.test(t.view.webContents.getURL())){
      library.closed.push({url:t.view.webContents.getURL().split(/[?#]/)[0],profile:t.profile})
      if(library.closed.length>20)library.closed.shift()
    }
    tabs.delete(t.id)
    if(!closing)library.checkpoint()
    if(selected===t.id)selected=[...tabs.keys()].at(-1)
    if(!tabs.size)visible=false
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
      const t=find(d.webContents)||[...tabs.values()].find(x=>x.view.webContents.id===d.webContentsId)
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
    if(tabs.size>=20)throw Error('最多保留 20 个标签，请先关闭不用的页面')
    const key=profile||(persistent?'persist:pi-web-'+slot:'pi-web-'+randomUUID())
    const ses=profileFor(key)
    const view=new WebContentsView({webPreferences:{session:ses,nodeIntegration:false,contextIsolation:true,sandbox:true,
      webSecurity:true,disableDialogs:true,webviewTag:false,backgroundThrottling:false,navigateOnDragDrop:false,autoplayPolicy:'document-user-activation-required'}})
    const wc=view.webContents
    park(view)
    wc.setAudioMuted(true)
    wc.on('before-input-event',(event,key)=>{
      if(key.type==='keyDown'&&key.control&&key.shift&&key.code==='Period'&&attached===view){
        event.preventDefault()
        if(!key.isAutoRepeat)win.webContents.send('pi-event',{type:'ask-browser'})
      }
    })
    const t={id:randomUUID(),view,session:ses,profile:key,owner,persistent,manual:!owner,epoch:0,version:0,
      status:owner?'后台就绪':'手动浏览',errors:[],records:[]}
    tabs.set(t.id,t)
    attach(t,take)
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
        selected=child.id
        sync()
        void child.view.webContents.loadURL(url).catch(()=>{})
      }else if(!t.manual&&/^https?:/.test(url)){t.popup=url}
      return {action:'deny'}
    })
    for(const name of ['will-navigate','will-redirect'])wc.on(name,(e,url)=>{
      if(!/^https?:/.test(url))e.preventDefault()
    })
    wc.on('did-start-navigation',(_,url,inPlace,main)=>{
      if(main&&t.picking){
        t.picking=t.pick=null
        win.webContents.send('pi-event',{type:'ask-cancel',id:t.id})
        sync()
      }
      if(main){if(!inPlace){t.resetAnalysis();t.fileOrigin=null;t.popup=t.lastPopup=null}t.epoch++;t.prefix=t.frame=t.note=t.context=null;t.crashed=false}
    })
    wc.on('did-navigate',(_,url)=>{
      if(persistent&&/^https?:/.test(url)){
        history.unshift(url.split(/[?#]/)[0]);history.splice(200);library.checkpoint()
      }
      emit()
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
  async function execute(t,a,ctx){
    if(t.picking||t.manual||t.busy||t.paused)throw Error('标签正在使用或已暂停，请等待用户交还')
    if(t.job?.running&&ctx.run!==t.job.id)throw Error('独立任务运行中')
    const version=t.version
    t.cancelled=()=>!enabled||!ctx.valid()||stopped.has(ctx.run)||version!==t.version||!tabs.has(t.id)
    t.guard=()=>{if(t.cancelled())throw Error('操作已中止')}
    t.guard()
    if(a.action==='open')t.requested=address(a.url)
    t.once=new Set()
    const write=['click','double_click','right_click','drag','fill','select','check','key','type','hover','focus','highlight','reveal','scroll','attach_files','drop_files','invoke'].includes(a.action)
    if(write&&writers.has(t.profile))throw Error('同一身份正在操作，请稍后重新观察')
    if(write)writers.add(t.profile)
    t.busy=true;t.run=ctx.run;t.status=labels[a.action]||'检查页面'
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
      if(/^https?:/.test(url)){
        policy.check(t,'read',url)
        if(write)policy.check(t,'write',url)
        if(['inspect','diagnostics'].includes(a.action))policy.check(t,'debug',url)
        if(a.action==='viewport')policy.check(t,'simulate',url)
      }
      t.guard()
      const result=await perform(t,a,emit)
      t.guard()
      if(a.action!=='history'&&a.action!=='replay'){
        t.records.push({action:a.action,time:Date.now(),origin:safe(t.view.webContents.getURL()),
          snapshot:{pointer:t.cursor&&{x:t.cursor.x,y:t.cursor.y},controls:result.elements?.length,scrollY:result.scrollY,matched:result.verification?.matched,errors:t.errors.length}})
        if(t.records.length>60)t.records.shift()
      }
      if(t.popup){
        const u=new URL(t.popup)
        result.newTabURL=u.origin+u.pathname
        t.lastPopup=t.popup;t.popup=null
      }
      await library.record(t,a.action)
      t.status='已完成'
      return result
    }catch(e){
      if(!t.cancelled()){
        t.records.push({action:'失败 · '+a.action,time:Date.now(),origin:safe(t.view.webContents.getURL()),snapshot:{errors:t.errors.length,uncertain:!!t.uncertain}})
        if(t.records.length>60)t.records.shift()
        await library.record(t,'失败 · '+a.action)
      }
      if(!t.cancelled())t.status=t.uncertain?'需核实结果':'操作中断'
      throw Error((t.uncertain?'结果未确认，禁止重发。':'')+(t.manual?t.status:clean(e.message).slice(0,180)))
    }finally{
      if(write)writers.delete(t.profile)
      if(t.persistent&&tabs.has(t.id)&&!closing){
        try{library.checkpoint()}catch{t.status='检查点写入失败'}
      }
      t.once.clear()
      t.busy=false
      if(t.manual&&!t.view.webContents.isDestroyed()&&t.view.webContents.debugger.isAttached())t.view.webContents.debugger.detach()
      sync()
    }
  }
  async function run(a,ctx){
    if(!enabled||!ctx.valid()||stopped.has(ctx.run)||!actions.includes(a?.action))throw Error('浏览器任务不可用')
    if(!ctx.call)throw Error('缺少工具调用标识')
    const key=ctx.run+':'+ctx.call
    if(calls.has(key))throw Error('请求已处理，请重新观察，禁止重复派发')
    calls.set(key,ctx.run)
    if(a.action==='verify_annotation'){
      if(!ctx.ids?.includes(a.ref))throw Error('仅可核实本轮已发送的标注')
      const {image,...result}=await annotations.verify(a.ref,ctx.owner)
      if(ctx.valid())win.webContents.send('pi-event',{type:'ask-result',owner:ctx.owner,result:{...result,image}})
      return {...result,image:image?.split(',')[1]}
    }
    const mine=[...tabs.values()].filter(t=>t.owner===ctx.owner)
    if(a.action==='tasks')return {tasks:jobs.list(ctx.owner)}
    if(a.action==='agent')return jobs.start(ctx.owner,address(a.url),a.text)
    if(a.action==='popup'){
      const parent=owned(a.tab,ctx.owner)
      if(parent.manual||parent.paused||parent.busy||parent.picking)throw Error('原标签已暂停或被接管')
      const url=address(parent.popup||parent.lastPopup)
      parent.popup=parent.lastPopup=null
      const child=create(ctx.owner,parent.persistent,parent.profile)
      return execute(child,{action:'open',url},ctx)
    }
    if(a.action==='tabs')return {tabs:mine.map(t=>({tab:t.id,status:t.status,title:clean(t.view.webContents.getTitle()).slice(0,100),path:clean(t.view.webContents.getURL().split(/[?#]/)[0].replace(/^https?:\/\/[^/]+/,'')),origin:safe(t.view.webContents.getURL()),checkpoint:t.checkpoint}))}
    if(a.action==='open_many'){
      const urls=[...new Set(a.urls.map(address))]
      if(!urls.length||urls.length>policy.data.limit||tabs.size+urls.length>20)throw Error('并行页面数超限')
      const profile=mine.find(x=>!x.manual&&!x.persistent)?.profile||'pi-web-'+randomUUID()
      return {pages:await Promise.all(urls.map(async url=>{
        const t=create(ctx.owner,false,profile)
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
        try{const r=await execute(t,{action:'observe'},ctx);return {tab:t.id,origin:r.origin,title:r.title,text:r.text?.slice(0,3000)}}
        catch(e){return {tab:t.id,error:e.message}}
      })))
      return {pages}
    }
    let t
    if(a.action==='open'){
      const pending=mine.find(x=>x.uncertain&&x.requested===address(a.url))
      if(pending)throw Error('已有结果不明的标签，请先用 tabs 核实 '+pending.id)
      address(a.url)
      t=create(ctx.owner,false,mine.find(x=>!x.persistent&&!x.manual)?.profile)
    }else t=owned(a.tab||(mine.length===1?mine[0].id:null),ctx.owner)
    if(t.picking)throw Error('用户正在标注，请等待')
    if(a.show&&!visible&&!t.manual){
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
  async function ui(a,owner,mode,folder){
    const t=tabs.get(a.id||selected)
    if(t&&a.op==='pick-start'){
      if(t.owner&&t.owner!==owner)throw Error('该标签属于其他对话')
      policy.check(t,'read',t.view.webContents.getURL())
    }
    if(a.op==='pick-end'){if(t)await annotations.end(t);return}
    if(a.op.startsWith('pick-'))return annotations.ui(t,a,{owner,mode,folder})
    if(a.op==='verify-note')return annotations.verify(a.ref,owner,!!a.refresh)
    if(a.op==='drop-note'){
      if(annotations.records.get(a.ref)?.owner===owner)annotations.records.delete(a.ref)
      return
    }
    if(t?.picking&&a.op==='frame')return null
    if(a.op==='resume-job'){
      if(!enabled||!owner||t?.owner!==owner||t.manual||t.uncertain)throw Error('请先接管并核实结果后交还')
      jobs.resume(t);return
    }
    if(a.op==='preferences')return {settings:{...policy.data,jobs:policy.data.jobs.filter(j=>j.owner===owner)},types:policy.types,models:api.models?.()||[],tasks:jobs.list(owner),restore:restore.length}
    if(a.op==='start-job'){
      if(!enabled||!owner)throw Error('浏览器不可用')
      if(a.ref)return jobs.restore(owner,a.ref,a.text)
      return jobs.start(owner,address(a.url),a.text)
    }
    switch(a.op){
      case 'identity':{
        if(!/^[\p{L}\d_-]{1,24}$/u.test(a.name))throw Error('请使用简短身份名')
        selected=create(null,true,'persist:pi-web-'+slot+'-'+a.name).id;visible=true;break
      }
      case 'duplicate':case 'restore':case 'session':{
        if(a.op==='duplicate'&&!t.manual)throw Error('请先接管标签')
        const entries=a.op==='duplicate'?[{url:address(t.view.webContents.getURL()),profile:t.profile}]:a.op==='restore'?[library.closed.pop()]:restore.splice(0,20-tabs.size)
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
      case 'new':selected=create(null,!!a.persistent).id;visible=true;break
      case 'show':visible=true;selected=t?.id||[...tabs.keys()].at(-1)||create(null,true).id;break
      case 'hide':visible=false;break
      case 'bounds':bounds=a.rect;break
      case 'sound':sound=!sound;break
      case 'enabled':enabled=!enabled;if(!enabled)for(const x of tabs.values())if(x.owner)take(x);break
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
      case 'take':if(t)take(t);break
      case 'stop':
        if(t){
          jobs.stop(t);take(t);t.owner=null;t.status='已停止'
        }
        break
      case 'pause':
        if(t&&!t.manual){t.version++;if(t.busy)t.view.webContents.stop();t.paused=!t.paused;t.status=t.paused?'已暂停':'后台就绪';if(!t.paused)jobs.resume(t)}
        break
      case 'give':
        if(t&&owner&&enabled&&!t.busy&&(!t.owner||owner===t.owner)){
          if([...tabs.values()].some(x=>x.session===t.session&&x.owner&&x.owner!==owner))
            throw Error('同一会话已交给其他对话，请新建临时标签')
          if(dialog.showMessageBoxSync(win,{message:'允许当前对话读取和操作此标签？',detail:'网页内容和截图可能发送给模型。请先完成登录并离开敏感页面。',buttons:['取消','交给模型'],defaultId:0,cancelId:0})!==1)break
          if(!t.owner){t.records=[];t.errors=[];t.checkpoint=t.restore=t.popup=t.lastPopup=null;t.resetAnalysis()}
          t.uncertain=false;t.owner=owner;t.manual=t.paused=t.attention=false;t.version++;t.status='后台就绪';jobs.resume(t)
        }else throw Error('请在原对话内交还标签，并检查浏览器设置')
        break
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
  const api={ui,async request(a,ctx){
    const {image,...result}=await run(a,ctx)
    return {text:JSON.stringify(result),image}
  },end(id){
    for(const [key,run] of calls)if(run===id)calls.delete(key)
    stopped.delete(id)
    for(const t of tabs.values())if(t.run===id){t.version++;t.run=null}
  }}
  jobs=require('./jobs.cjs').jobs({execute,create,emit,policy,api,tabs,enabled:()=>enabled})
  hosts.set(win,api)
  win.once('closed',()=>{
    closing=true;clearInterval(timer)
    for(const t of [...tabs.values()])close(t)
    for(const ses of profiles.values())ses.releaseBrowser()
    if(staging&&!staging.isDestroyed())staging.destroy()
    profileSlots.delete(slot)
  })
  return api
}
module.exports={host}
