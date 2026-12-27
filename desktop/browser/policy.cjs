const fs=require('node:fs'),path=require('node:path')
const {app,dialog,shell}=require('electron')
const {address,safe}=require('./actions.cjs')
const {checkSiteOrigin}=require('./tool.cjs')
const {isIP}=require('node:net')
const types={read:'浏览',write:'操作',upload:'上传',download:'下载',private:'内网访问',debug:'开发者诊断',simulate:'模拟设备与网络',export:'导出资源',external:'外部浏览器',mcp:'网页工具'}
// Presets only replace defaults. Explicit site rules survive switching levels.
const presets={
  read:{read:'allow',private:'ask'},
  ask:{read:'allow'},
  auto:{read:'allow',write:'allow'},
  full:{read:'allow',write:'allow',download:'allow',debug:'allow',simulate:'allow',export:'allow'}
}
function defaultsFor(name){
  if(!Object.hasOwn(presets,name))throw Error('未知浏览器权限档位')
  return Object.fromEntries(Object.keys(types).map(type=>[type,presets[name][type]||(name==='read'?'deny':'ask')]))
}
function internal(ip){
  if(isIP(ip)===6){
    if(ip.startsWith('::ffff:'))return true
    return !/^[23][0-9a-f]{3}:/i.test(ip)||/^2001:db8:/i.test(ip)
  }
  const [a,b]=ip.split('.').map(Number)
  return !a||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&[0,168].includes(b)||a===100&&b>=64&&b<=127||a===198&&[18,19].includes(b)
}
function policy(win,slot){
  const file=path.join(app.getPath('userData'),'web-settings-'+slot+'.json')
  let saved={}
  try{saved=JSON.parse(fs.readFileSync(file,'utf8'))}catch{}
  const data={rules:{},bookmarks:[],history:[],sessions:[],limit:3,engine:'bing',retention:16,...saved}
  const save=()=>{fs.writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600});fs.renameSync(file+'.tmp',file)}
  const grants=new Map()
  data.defaults??={};data.audit??=[];data.expires??={}
  const keyFor=(t,type,url)=>[t.persistent?t.profile:'private',safe(url),type].join(' ')
  const ticketKey=(key,force,detail)=>force?JSON.stringify([key,detail]):key
  const prompts=new Map(),asking=new Map()
  function identity(owner,name,url){
    const id=require('node:crypto').randomUUID()
    return new Promise(resolve=>{
      const timer=setTimeout(()=>answer(id,'deny'),90000)
      prompts.set(id,scope=>{clearTimeout(timer);prompts.delete(id);resolve(scope==='chat')})
      win.webContents.send('pi-event',{type:'web-consent',id,origin:safe(url),label:'使用登录身份',identity:true,
        detail:'允许此聊天使用「'+name+'」的登录状态？'})
    })
  }
  function answer(id,scope){
    const resolve=prompts.get(id)
    if(resolve)resolve(scope)
  }
  async function ask(t,type,url,detail='',force=false){
    if(!t.owner||t.manual||t.job?.running)return check(t,type,url,detail,force)
    const key=keyFor(t,type,url),owner=t.owner,version=t.version
    if(level(t,type,url)==='deny')throw Error('已拒绝站点权限')
    if(!force&&(level(t,type,url)==='allow'||grants.has(owner+' '+key)||t.once?.has(key)))return
    const code=t.id+' '+key+' '+detail
    if(!force&&asking.has(code))return asking.get(code)
    const id=require('node:crypto').randomUUID(),origin=safe(address(url))
    const result=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>answer(id,'deny'),90000)
      prompts.set(id,scope=>{
        clearTimeout(timer);prompts.delete(id);asking.delete(code)
        if(!['once','chat','always'].includes(scope)||t.version!==version||t.owner!==owner||t.manual||t.view.webContents.isDestroyed())return reject(Error('未授权或页面已变化'))
        try{
          approve(t,{url:origin,type,detail,force},scope)
          check(t,type,url,detail,force)
          resolve()
        }catch(e){reject(e)}
      })
      win.webContents.send('pi-event',{type:'web-consent',id,origin,label:types[type],detail,force})
    })
    if(!force)asking.set(code,result)
    return result
  }
  win.once('closed',()=>{for(const id of prompts.keys())answer(id,'deny')})
  function level(t,type,url){
    const capped=data.preset==='read'&&!['read','private'].includes(type)
    if(capped&&!t.manual)return 'deny'
    const key=keyFor(t,type,url)
    const generic=safe(url)+' '+type
    if(data.expires[generic]&&data.expires[generic]<Date.now()){delete data.rules[generic];delete data.expires[generic]}
    if(data.expires[key]&&data.expires[key]<Date.now()){delete data.rules[key];delete data.expires[key]}
    return data.rules[key]||data.rules[safe(url)+' '+type]||(capped?'ask':data.defaults[type])||(type==='read'?'allow':'ask')
  }
  function approve(t,p,scope,tickets){
    const key=keyFor(t,p.type,p.url)
    if(level(t,p.type,p.url)==='deny')throw Error('已拒绝此权限')
    if(p.force||scope==='once'){
      const ticket={key,type:p.type,detail:p.detail,force:!!p.force,until:Date.now()+120000}
      if(tickets)tickets.set(ticketKey(key,p.force,p.detail),ticket)
      else t.ticket=ticket
    }else if(scope==='chat')grants.set(t.owner+' '+key,true)
    else rule(p.url,p.type,'allow',t.persistent?t.profile:'private',scope==='hour'?Date.now()+3600000:0)
    data.audit.unshift({key,time:Date.now(),scope});data.audit.splice(150);save()
  }
  function admin(a){
    if(a.cmd==='rule')rule(a.url,a.type,a.value,a.profile,a.until)
    if(['preset','default','reset'].includes(a.cmd)){
      if(a.cmd==='preset'){
        data.defaults=defaultsFor(a.value)
        data.preset=a.value
      }else if(a.cmd==='default'){
        if(!Object.hasOwn(types,a.type)||!['deny','allow','ask'].includes(a.value))throw Error('权限值无效')
        data.defaults[a.type]=a.value
        data.preset='custom'
      }else data.preset='ask'
      grants.clear()
      for(const id of prompts.keys()){
        answer(id,'deny')
        win.webContents.send('pi-event',{type:'web-consent-dismiss',id})
      }
    }
    if(a.cmd==='reset'){data.defaults={};data.rules={};data.expires={};grants.clear()}
    if(a.cmd==='remove'){delete data.rules[a.key];delete data.expires[a.key]}
    if(a.cmd==='revoke')grants.delete(a.key)
    if(a.cmd==='list')return {grants:[...grants.keys()],audit:data.audit}
    save()
  }
  function check(t,type,url,detail='',force=false){
    const origin=safe(address(url)),key=keyFor(t,type,url),owner=t.owner||'manual'
    const scope=owner+' '+key
    const value=level(t,type,url)
    if(value==='deny')throw Error('站点已拒绝'+types[type])
    const approved=value==='allow'||grants.has(scope)||t.once?.has(key)
    if(approved&&!force)return
    const ticket=t.actionTickets?.get(ticketKey(key,force,detail))??t.ticket
    if(ticket?.key===key&&ticket.until>Date.now()&&ticket.force===force&&(!force||ticket.detail===detail)){
      if(ticket===t.ticket)t.ticket=null
      ;(t.once??=new Set()).add(key)
      return
    }
    if(t.job?.running){
      t.job.permission??={url:origin,type,detail:detail.slice(0,2000),force}
      throw Object.assign(Error('等待授权 · '+types[type]),{beforeDispatch:true})
    }
    const confirmOnly=force&&approved
    const response=dialog.showMessageBoxSync(win,{message:origin+' 请求'+types[type],detail:detail||'仅授权该站点与端口。网页内容可能发送给模型。',
      buttons:confirmOnly?['取消','仅这次']:['取消','仅这次',...(t.owner?['当前对话','长期允许']:['长期允许'])],defaultId:0,cancelId:0})
    if(!response)throw Error('用户未授权'+types[type])
    data.audit.unshift({key,time:Date.now(),scope:response});data.audit.splice(150);save()
    if(confirmOnly)return
    if(response===1)(t.once??=new Set()).add(key)
    else if(t.owner&&response===2)grants.set(scope,true)
    else{data.rules[key]='allow';save()}
  }
  async function filter(t,d){
    if(d.url==='about:blank')return
    const main=d.resourceType==='mainFrame'
    if(!main&&/^(data|blob|about):/i.test(d.url))return
    if(!t||!/^https?:/i.test(d.url)&&!(!main&&/^wss?:/i.test(d.url)))throw Error('协议受限')
    const u=new URL(address(d.url.replace(/^ws/,'http')))
    // Also cover top-level redirects and page-initiated navigations.
    if(main&&!t.manual)checkSiteOrigin(t.job?.siteOrigin??t.directSiteOrigin,u)
    const host=u.hostname.replace(/^\[|\]$/g,'')
    const ips=isIP(host)?[host]:(await t.session.resolveHost(host)).endpoints.map(x=>x.address)
    if(!ips.length)throw Error('域名解析失败')
    if(t.view.webContents.isDestroyed())throw Error('已关闭')
    if(main&&t.manual)t.once=new Set()
    const local=ips.some(internal)
    if(local&&(main||u.origin!==t.localOrigin||level(t,'private',u.href)==='deny'))
      await ask(t,'private',u.href,'来自 '+(safe(t.view.webContents.getURL())||'新标签')+' 的内网请求')
    await ask(t,'read',u.href)
    if(!t.manual&&!['GET','HEAD','OPTIONS'].includes(d.method)){
      await ask(t,'write',u.href)
      if(d.uploadData?.some(x=>x.file)||t.fileOrigin&&t.fileOrigin!==u.origin)
        await ask(t,'upload',u.href,'确认文件发送到此目标站点',t.fileOrigin!==u.origin)
    }
    // A direct turn may have claimed the tab during DNS or consent.
    if(main&&!t.manual)checkSiteOrigin(t.job?.siteOrigin??t.directSiteOrigin,u)
    if(main)t.localOrigin=local?u.origin:null
  }
  function rule(url,type,value,profile,until){
    if(!Object.hasOwn(types,type)||!['deny','allow','ask'].includes(value))throw Error('规则无效')
    const key=(profile?profile+' ':'')+safe(address(url))+' '+type
    data.expires[key]=until||0
    data.rules[key]=value
    for(const k of grants.keys())if(k.endsWith(' '+key))grants.delete(k)
    save()
  }
  async function upload(t,a){
    const wc=t.view.webContents,url=wc.getURL(),epoch=t.epoch
    const drop=a.action==='drop_files'
    let info,custom=false
    try{info=await t.eval(drop?'locate':'file',{ref:a.ref})}catch(e){
      if(drop||t.child)throw e
      await t.eval('locate',{ref:a.ref})
      info={multiple:false};custom=true
    }
    const selected=a.refs?.length?a.refs.map(ref=>t.files.resolve(t.owner,ref,t.job?.id)):null
    if(!selected&&t.job?.running)throw Object.assign(Error('请在文件中心添加授权文件'),{beforeDispatch:true})
    const filePaths=selected?selected.map(x=>x.file):(await dialog.showOpenDialog(win,{title:'选择发送给 '+safe(url)+' 的文件',properties:['openFile',...(drop||info.multiple?['multiSelections']:[])]})).filePaths
    if(!drop&&!info.multiple&&filePaths.length>1)throw Error('控件不支持多个文件')
    t.guard()
    if(!filePaths.length||filePaths.length>10||filePaths.some(f=>!fs.lstatSync(f).isFile()))throw Error('请选择 1–10 个普通文件')
    await ask(t,'upload',url,'共 '+filePaths.length+' 个文件\n'+filePaths.map(f=>path.basename(f)+' · '+fs.statSync(f).size+' 字节').join('\n'),true)
    if(selected)for(const x of selected)t.files.resolve(t.owner,x.ref,t.job?.id)
    t.guard()
    if(epoch!==t.epoch||url!==wc.getURL())throw Error('目标已变化')
    t.fileOrigin=safe(url)
    if(drop){
      const pos=await t.eval('locate',{ref:a.ref})
      if(Math.hypot(pos.x-info.x,pos.y-info.y)>2)throw Error('目标已移动')
      for(const type of ['dragEnter','dragOver','drop']){
        t.guard()
        if(epoch!==t.epoch)throw Error('页面已变化')
        await t.command('Input.dispatchDragEvent',{type,...pos,data:{items:[],files:filePaths,dragOperationsMask:1}})
      }
    }else if(custom){
      t.expectFile=true;t.chooser=null
      try{
        await require('./actions.cjs').mouse(t,{action:'click',ref:a.ref},()=>{})
        for(let i=0;i<20&&!t.chooser;i++)await require('./page.cjs').sleep(100)
        t.guard()
        if(!t.chooser||wc.getURL()!==url||epoch!==t.epoch)throw Error('未找到当前站点的文件选择框')
        const {node}=await t.command('DOM.describeNode',{backendNodeId:t.chooser})
        const {frameTree}=await t.command('Page.getFrameTree')
        const {root}=await t.command('DOM.getDocument',{depth:0})
        const {nodeIds}=await t.command('DOM.querySelectorAll',{nodeId:root.nodeId,selector:'input[type=file]'})
        let match=false
        for(const nodeId of nodeIds.slice(0,40))if((await t.command('DOM.describeNode',{nodeId})).node.backendNodeId===node.backendNodeId)match=true
        t.guard()
        if(!match||epoch!==t.epoch||safe(frameTree.frame.url)!==safe(url))throw Error('文件控件不属于当前页面')
        await t.command('DOM.setFileInputFiles',{backendNodeId:t.chooser,files:filePaths})
      }finally{t.expectFile=false;t.chooser=null}
    }else{
      await t.eval('file',{ref:a.ref})
      const {result}=await t.command('Runtime.evaluate',{contextId:t.context,expression:'globalThis.refs.get('+JSON.stringify(a.ref)+').e'})
      t.guard()
      if(!result.objectId||epoch!==t.epoch)throw Error('文件控件已失效')
      try{await t.command('DOM.setFileInputFiles',{objectId:result.objectId,files:filePaths})}
      finally{await t.command('Runtime.releaseObject',{objectId:result.objectId}).catch(()=>{})}
    }
    if(!drop&&!custom&&epoch===t.epoch&&wc.getURL()===url){
      const confirmed=await t.eval('file',{ref:a.ref})
      if(confirmed.count===filePaths.length)return {selected:filePaths.length,verification:{matched:true},origin:safe(url),checkServerResult:true}
    }
    return {dispatched:filePaths.length,origin:safe(url)}
  }
  async function external(t,target='default'){
    const url=address(t.view.webContents.getURL())
    const paths={edge:'Microsoft/Edge/Application/msedge.exe',chrome:'Google/Chrome/Application/chrome.exe'}
    const chosen=Object.hasOwn(paths,target)
    check(t,'external',url,'将完整网址交给'+(chosen?target:'系统默认浏览器')+'，登录状态不共享。',true)
    if(!chosen)return shell.openExternal(url)
    const exe=[process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(Boolean)
      .map(root=>path.join(root,paths[target])).find(f=>fs.existsSync(f))
    if(!exe)throw Error('未找到系统安装的目标浏览器')
    await new Promise((resolve,reject)=>{
      const child=require('node:child_process').spawn(exe,[url],{shell:false,stdio:'ignore',windowsHide:true})
      child.once('error',reject)
      child.once('spawn',()=>{child.unref();resolve()})
    })
  }
  return {save,check,ask,answer,identity,approve,grants,admin,level,rule,filter,data,types,upload,external}
}
module.exports={policy,internal,defaultsFor}
