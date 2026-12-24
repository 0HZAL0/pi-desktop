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
  const history=[],downloads=[]
  const emit=()=>{
    if(win.isDestroyed())return
    win.webContents.send('pi-event',{type:'browser-state',selected,enabled,sound,visible,history,downloads,
      tabs:[...tabs.values()].map(t=>({id:t.id,url:t.view.webContents.getURL(),title:t.view.webContents.getTitle().slice(0,70),
        back:t.view.webContents.navigationHistory.canGoBack(),forward:t.view.webContents.navigationHistory.canGoForward(),
        persistent:t.persistent,status:t.status,manual:t.manual,paused:t.paused,owner:!!t.owner,attention:t.attention,
        cursor:t.cursor,note:t.note,busy:t.busy,crashed:t.crashed}))})
  }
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
    t.manual=true
    t.prefix=t.frame=t.cursor=null
    t.status=reason||'手动浏览'
    if(reason&&!t.attention&&sound)shell.beep()
    t.attention=!!reason
    if(!t.view.webContents.isDestroyed()&&t.view.webContents.debugger.isAttached()&&!t.busy)t.view.webContents.debugger.detach()
    sync()
  }
  function close(t){
    t.version++
    tabs.delete(t.id)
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
      const main=d.resourceType==='mainFrame'
      if(d.url==='about:blank')return done({})
      done({cancel:!(main?/^https?:/i:/^(https?|wss?|data|blob|about):/i).test(d.url)})
    })
    const download=(event,item,wc)=>{
      const t=find(wc)
      if(!t||t.view!==attached||!t.manual||!/^https?:/.test(item.getURL())){
        event.preventDefault()
        if(t&&!t.manual)take(t,'下载需手动确认，请接管后重试')
        return
      }
      const name=item.getFilename().replace(/[\\/]/g,'_')
      if(dialog.showMessageBoxSync(win,{message:'允许下载 '+name+'？',detail:safe(item.getURL())+' · '+item.getMimeType(),
        buttons:['取消','选择保存位置'],cancelId:0,defaultId:0})!==1){event.preventDefault();return}
      const entry={name,status:'下载中'}
      downloads.unshift(entry);downloads.splice(30)
      item.once('done',(_,s)=>{entry.status=s==='completed'?'已保存':'未完成';emit()})
      emit()
    }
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
      if(main){t.epoch++;t.prefix=t.frame=t.note=t.context=null;t.crashed=false}
    })
    wc.on('did-navigate',(_,url)=>{
      if(persistent&&/^https?:/.test(url)){
        history.unshift(url.split(/[?#]/)[0]);history.splice(60)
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
    const version=t.version
    t.cancelled=()=>!enabled||!ctx.valid()||stopped.has(ctx.run)||version!==t.version||!tabs.has(t.id)
    t.guard=()=>{if(t.cancelled())throw Error('操作已中止')}
    t.guard()
    if(a.action==='open')t.requested=address(a.url)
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
        t.popup=null
      }
      t.status='已完成'
      return result
    }catch(e){
      if(!t.cancelled())t.status=t.uncertain?'需核实结果':'操作中断'
      throw Error((t.uncertain?'结果未确认，禁止重发。':'')+(t.manual?t.status:clean(e.message).slice(0,180)))
    }finally{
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
    if(a.action==='tabs')return {tabs:mine.map(t=>({tab:t.id,status:t.status,origin:safe(t.view.webContents.getURL()),checkpoint:t.checkpoint}))}
    if(a.action==='open_many'){
      const urls=[...new Set(a.urls.map(address))]
      if(!urls.length||urls.length>4||tabs.size+urls.length>20)throw Error('并行页面数超限')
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
      return {pages:await Promise.all(list.map(async t=>{
        try{const r=await execute(t,{action:'observe'},ctx);return {tab:t.id,origin:r.origin,title:r.title,text:r.text?.slice(0,3000)}}
        catch(e){return {tab:t.id,error:e.message}}
      }))}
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
    if(a.op==='pick-end'){if(t)await annotations.end(t);return}
    if(a.op.startsWith('pick-'))return annotations.ui(t,a,{owner,mode,folder})
    if(a.op==='verify-note')return annotations.verify(a.ref,owner,!!a.refresh)
    if(a.op==='drop-note'){
      if(annotations.records.get(a.ref)?.owner===owner)annotations.records.delete(a.ref)
      return
    }
    if(t?.picking&&a.op==='frame')return null
    switch(a.op){
      case 'new':selected=create(null,!!a.persistent).id;visible=true;break
      case 'show':visible=true;selected=t?.id||[...tabs.keys()].at(-1)||create(null,true).id;break
      case 'hide':visible=false;break
      case 'bounds':bounds=a.rect;break
      case 'sound':sound=!sound;break
      case 'enabled':enabled=!enabled;if(!enabled)for(const x of tabs.values())if(x.owner)take(x);break
      case 'clear':history.length=0;downloads.length=0;break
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
          if(t.run)stopped.add(t.run)
          for(const x of tabs.values())if(x===t||t.run&&x.run===t.run){take(x);x.owner=null;x.status='已停止'}
        }
        break
      case 'pause':
        if(t&&!t.manual){t.version++;if(t.busy)t.view.webContents.stop();t.paused=!t.paused;t.status=t.paused?'已暂停':'后台就绪'}
        break
      case 'give':
        if(t&&owner&&enabled&&!t.busy&&(!t.owner||owner===t.owner)){
          if([...tabs.values()].some(x=>x.session===t.session&&x.owner&&x.owner!==owner))
            throw Error('同一会话已交给其他对话，请新建临时标签')
          if(dialog.showMessageBoxSync(win,{message:'允许当前对话读取和操作此标签？',detail:'网页内容和截图可能发送给模型。请先完成登录并离开敏感页面。',buttons:['取消','交给模型'],defaultId:0,cancelId:0})!==1)break
          if(!t.owner){t.records=[];t.errors=[];t.checkpoint=t.restore=t.popup=null}
          t.owner=owner;t.manual=t.paused=t.attention=false;t.version++;t.status='后台就绪'
        }else throw Error('请在原对话内交还标签，并检查浏览器设置')
        break
      case 'go':case 'back':case 'forward':case 'refresh':
        if(t?.manual&&!t.busy){
          const wc=t.view.webContents
          if(a.op==='go')await wc.loadURL(address(a.url))
          if(a.op==='back')wc.navigationHistory.goBack()
          if(a.op==='forward')wc.navigationHistory.goForward()
          if(a.op==='refresh')wc.reload()
        }
        break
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
  hosts.set(win,api)
  win.once('closed',()=>{
    for(const t of [...tabs.values()])close(t)
    for(const ses of profiles.values())ses.releaseBrowser()
    if(staging&&!staging.isDestroyed())staging.destroy()
    profileSlots.delete(slot)
  })
  return api
}
module.exports={host}
