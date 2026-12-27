const {randomUUID}=require('node:crypto')
const {safeStorage,dialog}=require('electron')
const {safe,address}=require('./actions.cjs')
const {clean}=require('./page.cjs')
const secret=/password|authorization|cookie|secret|token|验证码|密码|口令|密钥|api[_-]?key|sessionid|otp\b/i
function redact(v,depth=0){
  if(depth>6)return '…'
  if(Array.isArray(v))return v.slice(0,60).map(x=>redact(x,depth+1))
  if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).slice(0,60).map(([k,x])=>[k,secret.test(k)?'***':redact(x,depth+1)]))
  return typeof v==='string'?clean(v).replace(/\b\d{6,}\b/g,'***').slice(0,4000):v
}
function seal(value){
  if(!safeStorage.isEncryptionAvailable())return null
  return safeStorage.encryptString(JSON.stringify(value)).toString('base64')
}
function unseal(data){
  try{return JSON.parse(safeStorage.decryptString(Buffer.from(data,'base64')))}catch{return null}
}
function locator(value){
  try{
    const u=new URL(address(value))
    for(const k of [...u.searchParams.keys()])if(!/^(page|offset|limit|start|p|cursor)$/i.test(k)||!/^\d{1,9}$/.test(u.searchParams.get(k)))u.searchParams.delete(k)
    if(/(?:password|token|key|auth|secret|session|code)\/[\w.-]+|[\w-]{30,}/i.test(u.pathname))u.pathname='/'
    u.hash=''
    return u.href
  }catch{return ''}
}
const limits={limit:[1,6,3],steps:[5,500,80],minutes:[1,240,30],requests:[5,600,100],timeout:[10,600,90],disk:[8,1024,128],days:[1,90,7],fps:[1,8,4]}
function identities({policy,slot,win,tabs,profileFor,create}){
  const {data:d,save}=policy
  const base='persist:pi-web-'+slot
  d.people??=[{id:base,name:'默认身份',color:'#498aff',allowed:true}]
  d.primary??=base
  d.sites??={}
  d.dates??=[]
  d.folders??={}
  d.strategy??='auto'
  d.delivery??='notify'
  d.recovery??='ask'
  for(const [k,[,,v]] of Object.entries(limits))d[k]??=v
  for(const x of d.sessions)if(x.profile?.startsWith(base+'-')&&!d.people.some(p=>p.id===x.profile))
    d.people.push({id:x.profile,name:x.profile.slice(base.length+1),color:'#498aff',allowed:false})
  const grants=new Set()
  const lookup=id=>d.people.find(x=>x.id===id)
  async function resolve(owner,a,url){
    const from=tabs.get(a.tab)
    const choice=a.identity||(from?'current':d.sites[safe(url)]||'private')
    if(choice==='private')return {persistent:false}
    if(choice==='current'&&(!from||from.owner!==owner||from.manual||from.picking||from.paused))throw Error('请先在当前对话授权并交还来源标签')
    if(choice==='current'&&!from.persistent)return {persistent:false,profile:from.profile}
    const person=lookup(choice==='current'?from.profile:choice==='default'?d.primary:choice)
    if(!person?.allowed)throw Error('此身份未允许模型使用')
    if([...tabs.values()].some(t=>t.profile===person.id&&t.owner&&t.owner!==owner))throw Error('其他聊天正在使用这个身份，请先撤销或换用临时身份')
    const key=owner+' '+person.id
    if(choice!=='current'&&!grants.has(key)){
      if(!await policy.identity(owner,person.name,url))throw Error('未授权使用身份，请勿重复申请。公开页面可使用 identity=private，需登录时交给用户。')
      if(!lookup(person.id)?.allowed||[...tabs.values()].some(t=>t.profile===person.id&&t.owner&&t.owner!==owner))throw Error('身份状态已变化')
    }
    grants.add(key)
    return {persistent:true,profile:person.id}
  }
  async function manage(a){
    const p=lookup(a.person)
    if(a.cmd==='add'){
      const name=a.name.trim().slice(0,24)
      if(!name||d.people.some(x=>x.name===name))throw Error('请填写不重复的身份名')
      d.people.push({id:base+'-'+randomUUID(),name,color:'#498aff',allowed:false})
    }else if(a.cmd==='setting'){
      const n=limits[a.key]
      if(n&&Number.isInteger(+a.value))d[a.key]=Math.min(n[1],Math.max(n[0],+a.value))
      else if(['bar','startup','saveAs','keepFilm'].includes(a.key))d[a.key]=!!a.value
      else if(a.key==='fallback')d.fallback=String(a.value).slice(0,300)
      else if(({strategy:['auto','agent','direct'],delivery:['notify','continue'],recovery:['ask','safe']})[a.key]?.includes(a.value))d[a.key]=a.value
    }else if(a.cmd==='site'){
      const origin=safe(address(a.url))
      if(p)d.sites[origin]=p.id
      else delete d.sites[origin]
    }else if(p){
      if(a.cmd==='cookies')return [...new Set((await profileFor(p.id).cookies.get({})).map(x=>x.domain))]
      if(a.cmd==='default')d.primary=p.id
      if(a.cmd==='rename'&&a.name.trim())p.name=a.name.trim().slice(0,24)
      if(a.cmd==='color'&&/^#[a-f0-9]{6}$/i.test(a.value))p.color=a.value
      if(['allow','delete','clean','revoke'].includes(a.cmd)){
        if([...tabs.values()].some(t=>t.profile===p.id&&(t.owner||a.cmd==='delete')))throw Error('请先停止使用此身份的任务并关闭相关标签')
        for(const k of grants)if(k.endsWith(' '+p.id))grants.delete(k)
        if(a.cmd==='allow')p.allowed=!p.allowed
        if(['delete','clean'].includes(a.cmd)){
          if(a.cmd==='delete'&&p.id===base)throw Error('基础身份可清理，不能删除')
          if(dialog.showMessageBoxSync(win,{message:(a.cmd==='delete'?'删除身份和全部数据':'清理所选数据')+' · '+p.name,buttons:['取消','确认'],cancelId:0,defaultId:0})!==1)return
          const ses=profileFor(p.id)
          if(a.cmd==='delete'||a.kind==='cookies')await ses.clearStorageData()
          if(a.cmd==='delete'||a.kind==='cache')await ses.clearCache()
          if(a.cmd==='delete'||a.kind==='history'){
            d.dates=d.dates.filter(x=>x.profile!==p.id||x.time<(a.since||0))
            d.history.splice(0,d.history.length,...d.dates.map(x=>x.url))
          }
          if(a.cmd==='delete'){
            d.people=d.people.filter(x=>x!==p)
            if(d.primary===p.id)d.primary=base
            for(const [url,id] of Object.entries(d.sites))if(id===p.id)delete d.sites[url]
            d.sessions=d.sessions.filter(x=>x.profile!==p.id)
          }
        }
      }
    }
    save()
  }
  return {resolve,lookup,manage,grants}
}
module.exports={identities,seal,unseal,redact,locator,limits}
