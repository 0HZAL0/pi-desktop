const http=require('node:http')
const {randomUUID}=require('node:crypto')
const {address,safe}=require('./actions.cjs')
const {checkSiteOrigin}=require('./tool.cjs')
const {clean}=require('./page.cjs')
const elementRef=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
function sanitizeReply(data,op){
  if(op==='selection'||op==='body')return {text:clean(data?.text||'').slice(0,12000)}
  if(op!=='read')return {dispatched:data?.dispatched===true}
  const text=clean(data?.text).slice(0,4000),elements=[]
  for(const item of Array.isArray(data?.elements)?data.elements:[]){
    if(elements.length>=80)break
    if(typeof item?.ref!=='string'||!elementRef.test(item.ref))continue
    elements.push({ref:item.ref,label:clean(item.label).slice(0,80)})
  }
  return {text,elements}
}
function bridge(win,policy){
  let server,owner,token,origin,last=0,port,listed=[]
  const pending=new Map(),approved=new Map(),readOnly=new Set(),grants=new Map()
  function connected(){
    if(last&&Date.now()-last<6000)return true
    if(last){
      last=0
      listed=[];approved.clear();grants.clear();readOnly.clear()
      for(const item of pending.values())item.reject(Error('扩展连接已过期，请重新授权'))
      pending.clear()
    }
    return false
  }
  function stop(force=true){
    for(const x of pending.values())x.reject(Error('连接已撤销'))
    pending.clear();approved.clear();readOnly.clear();grants.clear();listed=[]
    server?.close();if(force)server?.closeAllConnections();server=token=origin=owner=null;last=0
  }
  async function begin(id){
    if(!id)throw Error('请先打开聊天')
    stop();owner=id;token=randomUUID()
    server=http.createServer((req,res)=>{
      const source=req.headers.origin||''
      if(!/^chrome-extension:\/\/[a-p]{32}$/.test(source)||origin&&source!==origin||req.method!=='POST'||req.url!='/pi'||req.headers['x-pi-pair']!==token){
        res.writeHead(403);res.end();return
      }
      origin=source
      let raw=''
      req.on('data',x=>{raw+=x;if(raw.length>150000)req.destroy()})
      req.on('end',()=>{
        try{
          if(origin!==source||token!==req.headers['x-pi-pair'])throw Error()
          const {tabs,reply,disconnect}=JSON.parse(raw)
          if(disconnect===true){
            res.setHeader('Connection','close')
            res.end('{}')
            stop(false)
            return
          }
          connected()
          listed=tabs.slice(0,200).filter(x=>x.granted===true&&typeof x.grantId==='string'&&elementRef.test(x.grantId)&&/^https?:/.test(x.url)).map(x=>({id:String(x.id),url:address(x.url),title:clean(x.title).slice(0,100),grantId:x.grantId,granted:true}))
          for(const [id,url] of approved)if(!listed.some(x=>x.id===id&&x.url===url&&x.granted&&x.grantId===grants.get(id)?.external)){
            approved.delete(id);grants.delete(id);readOnly.delete(id)
          }
          for(const [key,item] of pending)if(!listed.some(x=>x.id===item.cmd.tab&&x.granted&&x.grantId===item.cmd.grantId&&x.url===item.cmd.url)){
            pending.delete(key);item.reject(Error('标签授权已变化'))
          }
          last=Date.now()
          if(reply&&pending.has(reply.id)){
            const x=pending.get(reply.id);pending.delete(reply.id)
            if(!x.valid()||!x.once&&approved.get(x.cmd.tab)!==x.cmd.url||reply.error)x.reject(Error('标签变化、敏感页面或未获授权，请复核'))
            else x.resolve({untrusted:sanitizeReply(reply.data,x.cmd.op)})
          }
          const x=[...pending.values()].find(x=>!x.sent&&x.valid()&&(x.once||approved.get(x.cmd.tab)===x.cmd.url))
          if(x)x.sent=true
          res.end(JSON.stringify(x?.cmd||{}))
        }catch{res.writeHead(400);res.end()}
      })
    })
    await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok))
    port=server.address().port
    return port+' '+token
  }
  async function quote(id,a,valid){
    const {tab,url,kind,grantId}=a
    const live=()=>id===owner&&!!id&&valid()&&connected()&&listed.some(x=>x.id===tab&&x.url===url&&x.granted&&x.grantId===grantId)
    if(!live()||!['selection','body','link'].includes(kind))throw Error('请刷新并重新授权外部标签')
    const t={owner,persistent:true,profile:'external',id:'external-'+tab,view:{webContents:win.webContents}}
    await policy.ask(t,'external',url)
    if(!live())throw Error('标签授权已变化')
    const link=new URL(url)
    link.username=link.password=link.search=link.hash=''
    if(kind==='link')return {url:link.href}
    await policy.ask(t,'read',url)
    if(!live())throw Error('标签授权已变化')
    const {untrusted}=await new Promise((resolve,reject)=>{
      const key=randomUUID(),cmd={id:key,tab,url,op:kind,grantId}
      const timer=setTimeout(()=>{pending.delete(key);reject(Error('引用超时，请更新扩展后重试'))},8000)
      pending.set(key,{cmd,valid:live,once:true,resolve:x=>{clearTimeout(timer);resolve(x)},reject:e=>{clearTimeout(timer);reject(e)}})
    })
    if(!live()||!untrusted?.text?.trim())throw Error('标签已变化或没有可引用的正文与选区')
    return {url:link.href,text:untrusted.text}
  }
  function ui(id,a){
    if(a.cmd==='pair')return begin(id)
    if(a.cmd==='stop'){stop();return}
    if(!id||owner!==id||!connected())return []
    const x=listed.find(x=>x.id===a.tab)
    if(a.cmd==='grant'&&x?.granted&&x.grantId===a.grantId&&x.url===a.url&&!approved.has(x.id)){
      approved.set(x.id,x.url);grants.set(x.id,{external:x.grantId})
      if(a.readOnly)readOnly.add(x.id)
      else readOnly.delete(x.id)
    }
    if(a.cmd==='revoke'){
      approved.delete(a.tab);grants.delete(a.tab)
      for(const [key,item] of pending)if(item.cmd.tab===a.tab){
        pending.delete(key);item.reject(Error('标签授权已撤销'))
      }
    }
    return listed.map(x=>({...x,readOnly:readOnly.has(x.id),allowed:approved.get(x.id)===x.url}))
  }
  async function run(a,ctx){
    if(ctx.owner!==owner||!server||!connected())throw Error('请先在外部浏览器中心连接并授权')
    if(a.action==='external_tabs')return {tabs:listed.filter(x=>approved.get(x.id)===x.url&&(!ctx.siteOrigin||safe(x.url)===ctx.siteOrigin)).map(x=>({tab:x.id,title:x.title,origin:safe(x.url)}))}
    const url=approved.get(a.tab),grant=grants.get(a.tab)
    const valid=()=>ctx.valid()&&connected()&&owner===ctx.owner&&approved.get(a.tab)===url&&grants.get(a.tab)===grant
    if(!url)throw Error('此标签未授权')
    if((readOnly.has(a.tab)||ctx.mode===1)&&a.action!=='external_read')throw Error('此标签仅允许读取正文')
    checkSiteOrigin(ctx.siteOrigin,url)
    if(!['external_read','external_action','external_import'].includes(a.action))throw Error('不支持的外部操作')
    const write=a.action==='external_action'
    const t={owner,persistent:true,profile:'external',id:'external-'+a.tab,view:{webContents:win.webContents}}
    await policy.ask(t,'external',url)
    if(!valid())throw Error('授权已变化')
    await policy.ask(t,'read',url)
    if(!valid()||approved.get(a.tab)!==url||ctx.owner!==owner)throw Error('授权已变化')
    if(a.action==='external_import')return {url}
    if(write){
      if(!['click','fill'].includes(a.text))throw Error('仅支持点击和填写')
      if(!elementRef.test(a.ref))throw Error('请先读取外部页面获取有效的元素引用')
      await policy.ask(t,'write',url,'外部标签 · '+a.text,true)
      if(!valid())throw Error('标签授权已变化')
    }
    const id=randomUUID()
    return new Promise((resolve,reject)=>{
      const cmd={id,tab:a.tab,url,grantId:grant.external,op:write?a.text:'read',ref:a.ref,value:a.value}
      const timer=setTimeout(()=>{pending.delete(id);reject(Error('外部操作结果不明，请勿重发'))},8000)
      pending.set(id,{cmd,valid,resolve:x=>{clearTimeout(timer);resolve(x)},reject:e=>{clearTimeout(timer);reject(e)}})
    })
  }
  win.once('closed',stop)
  return {ui,run,quote,stop,canRead:id=>id===owner&&connected()&&[...readOnly].some(tab=>approved.has(tab)),forget:id=>{if(id===owner)stop()}}
}
module.exports={bridge,sanitizeReply}
