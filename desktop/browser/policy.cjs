const fs=require('node:fs'),path=require('node:path')
const {app,dialog,shell}=require('electron')
const {address,safe}=require('./actions.cjs')
const {isIP}=require('node:net')
const types={read:'浏览',write:'操作',upload:'上传',download:'下载',private:'内网访问',debug:'开发者诊断',simulate:'模拟设备与网络',export:'导出资源',external:'外部浏览器',mcp:'网页工具'}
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
  function check(t,type,url,detail='',force=false){
    const origin=safe(address(url)),key=origin+' '+type,owner=t.owner||'manual'
    const scope=owner+' '+key
    const level=data.rules[key]||(['read'].includes(type)?'allow':'ask')
    if(level==='deny')throw Error('站点已拒绝'+types[type])
    const approved=level==='allow'||grants.has(scope)||t.once?.has(key)
    if(approved&&!force)return
    const confirmOnly=force&&approved
    const response=dialog.showMessageBoxSync(win,{message:origin+' 请求'+types[type],detail:detail||'仅授权该站点与端口。网页内容可能发送给模型。',
      buttons:confirmOnly?['取消','仅这次']:['取消','仅这次',...(t.owner?['当前对话','长期允许']:['长期允许'])],defaultId:0,cancelId:0})
    if(!response)throw Error('用户未授权'+types[type])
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
    const host=u.hostname.replace(/^\[|\]$/g,'')
    const ips=isIP(host)?[host]:(await t.session.resolveHost(host)).endpoints.map(x=>x.address)
    if(!ips.length)throw Error('域名解析失败')
    if(t.view.webContents.isDestroyed())throw Error('已关闭')
    if(main&&t.manual)t.once=new Set()
    const local=ips.some(internal)
    if(local&&(main||u.origin!==t.localOrigin||data.rules[u.origin+' private']==='deny'))
      check(t,'private',u.href,'来自 '+(safe(t.view.webContents.getURL())||'新标签')+' 的内网请求')
    check(t,'read',u.href)
    if(!t.manual&&!['GET','HEAD','OPTIONS'].includes(d.method)){
      check(t,'write',u.href)
      if(d.uploadData?.some(x=>x.file)||t.fileOrigin&&t.fileOrigin!==u.origin)
        check(t,'upload',u.href,'确认文件发送到此目标站点',t.fileOrigin!==u.origin)
    }
    if(main)t.localOrigin=local?u.origin:null
  }
  function rule(url,type,value){
    if(!Object.hasOwn(types,type)||!['deny','allow','ask'].includes(value))throw Error('规则无效')
    const key=safe(address(url))+' '+type
    data.rules[key]=value
    for(const k of grants.keys())if(k.endsWith(' '+key))grants.delete(k)
    save()
  }
  async function upload(t,a){
    const wc=t.view.webContents,url=wc.getURL(),epoch=t.epoch
    const drop=a.action==='drop_files'
    const info=await t.eval(drop?'locate':'file',{ref:a.ref})
    const {filePaths}=await dialog.showOpenDialog(win,{title:'仅选择允许发送给 '+safe(url)+' 的任务附件或产物',properties:['openFile',...(drop||info.multiple?['multiSelections']:[])]})
    t.guard()
    if(!filePaths.length||filePaths.length>10||filePaths.some(f=>!fs.lstatSync(f).isFile()))throw Error('请选择 1–10 个普通文件')
    check(t,'upload',url,filePaths.join('\n'),true)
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
    }else{
      await t.eval('file',{ref:a.ref})
      const {result}=await t.command('Runtime.evaluate',{contextId:t.context,expression:'globalThis.refs.get('+JSON.stringify(a.ref)+').e'})
      t.guard()
      if(!result.objectId||epoch!==t.epoch)throw Error('文件控件已失效')
      try{await t.command('DOM.setFileInputFiles',{objectId:result.objectId,files:filePaths})}
      finally{await t.command('Runtime.releaseObject',{objectId:result.objectId}).catch(()=>{})}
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
  return {save,check,rule,filter,data,types,upload,external}
}
module.exports={policy,internal}
