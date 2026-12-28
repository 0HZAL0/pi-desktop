let config,reply,version=0
const grants=new Map()
function read(cmd){
  if(location.href!==cmd.url||document.querySelector('input[type=password],input[autocomplete=one-time-code],[autocomplete^="cc-"],iframe'))throw Error()
  if(cmd.op==='body')return {text:document.body.innerText.slice(0,12000)}
  if(cmd.op==='selection')return {text:String(window.getSelection()||'').slice(0,12000)}
  if(cmd.op==='read'){
    const elements=[]
    globalThis.piRefs=new Map()
    for(const e of document.querySelectorAll('a[href],button,input[type=text],input[type=search]')){
      if(!e.getClientRects().length||elements.length>=80)continue
      const ref=crypto.randomUUID(),label=(e.innerText||e.placeholder||e.ariaLabel||'').slice(0,80)
      globalThis.piRefs.set(ref,{e,html:e.outerHTML})
      elements.push({ref,label})
    }
    return {text:document.body.innerText.slice(0,4000),elements}
  }
  const item=globalThis.piRefs?.get(cmd.ref),e=item?.e
  if(!e?.isConnected||item.html!==e.outerHTML||!e.getClientRects().length||/pay|delete|send|登录|删除|发送|付款|提交|密码|验证码|token|password|submit/i.test(item.html))throw Error()
  globalThis.piRefs.clear()
  if(cmd.op==='click'&&e.matches('button[type=button],a[href^="https://"],a[href^="/"]'))e.click()
  else if(cmd.op==='fill'&&e.matches('input[type=text],input[type=search]')){
    e.value=cmd.value||'';e.dispatchEvent(new Event('input',{bubbles:true}))
  }else throw Error()
  return {dispatched:true}
}
async function poll(v){
  if(!config||version!==v)return
  try{
    const tabs=(await Promise.all([...grants].map(async([id,grant])=>{
      const t=await chrome.tabs.get(id).catch(()=>null)
      if(grants.get(id)!==grant)return
      if(!t||t.incognito||t.url!==grant.url){grants.delete(id);return}
      return {id,title:t.title,url:t.url,granted:true,grantId:grant.grantId}
    }))).filter(Boolean)
    if(version!==v)return
    const r=await fetch('http://127.0.0.1:'+config.port+'/pi',{method:'POST',headers:{'X-Pi-Pair':config.token},body:JSON.stringify({tabs,reply})})
    if(version!==v)return
    if(!r.ok)throw Error()
    const cmd=await r.json()
    if(version!==v)return
    reply=null
    if(cmd.id){
      const id=Number(cmd.tab)
      try{
        if(!grants.has(id)||grants.get(id).url!==cmd.url||grants.get(id).grantId!==cmd.grantId||v!==version)throw Error()
        const [result]=await chrome.scripting.executeScript({target:{tabId:id},func:read,args:[cmd]})
        if(version!==v)return
        if(grants.get(id)?.grantId!==cmd.grantId)throw Error()
        reply={id:cmd.id,data:result.result,error:!result.result}
      }catch{if(version!==v)return;reply={id:cmd.id,error:true}}
    }
    setTimeout(()=>poll(v),800)
  }catch{if(version===v){config=null;reply=null;grants.clear()}}
}
chrome.tabs.onUpdated.addListener((id,changes)=>{if(changes.url||changes.status==='loading')grants.delete(id)})
chrome.tabs.onRemoved.addListener(id=>grants.delete(id))
chrome.runtime.onMessage.addListener((m,_,send)=>{
  if(m.op==='stop'){
    const old=config
    version++;config=null;grants.clear();reply=null
    if(!old)return send('已断开')
    fetch('http://127.0.0.1:'+old.port+'/pi',{method:'POST',headers:{'X-Pi-Pair':old.token},
      body:JSON.stringify({disconnect:true}),signal:AbortSignal.timeout(3000)})
      .then(r=>send(r.ok?'已断开':'已停止分享，请在 Pi 中确认断开'),()=>send('已停止分享，请在 Pi 中确认断开'))
    return true
  }
  if(m.op==='allow'){if(!config)return send('请重新配对');if(!Number.isInteger(m.id)||!/^https?:/.test(m.url))return send('请在普通网页中打开扩展');grants.set(m.id,{url:m.url,grantId:crypto.randomUUID()});send('请在 Pi 中确认此标签')}
  if(m.op==='pair'){
    const [port,token]=m.key.trim().split(/\s+/)
    if(!/^\d{1,5}$/.test(port)||!/^[a-f0-9-]{36}$/.test(token))return send('配对码不正确')
    grants.clear();reply=null;config={port,token};void poll(++version);send('请在 Pi 中检查连接')
  }
})
