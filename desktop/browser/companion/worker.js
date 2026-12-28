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
    const tabs=(await chrome.tabs.query({})).filter(t=>!t.incognito&&/^https?:/.test(t.url)).map(({id,title,url})=>({id,title,url,granted:grants.get(id)===url}))
    const r=await fetch('http://127.0.0.1:'+config.port+'/pi',{method:'POST',headers:{'X-Pi-Pair':config.token},body:JSON.stringify({tabs,reply})})
    if(!r.ok||version!==v)return
    const cmd=await r.json()
    reply=null
    if(cmd.id){
      const id=Number(cmd.tab)
      try{
        if(!grants.has(id)||grants.get(id)!==cmd.url||v!==version)throw Error()
        const [result]=await chrome.scripting.executeScript({target:{tabId:id},func:read,args:[cmd]})
        reply={id:cmd.id,data:result.result,error:!result.result}
      }catch{reply={id:cmd.id,error:true}}
    }
    setTimeout(()=>poll(v),800)
  }catch{config=null;grants.clear()}
}
chrome.tabs.onUpdated.addListener((id,changes)=>{if(changes.url||changes.status==='loading')grants.delete(id)})
chrome.tabs.onRemoved.addListener(id=>grants.delete(id))
chrome.runtime.onMessage.addListener((m,_,send)=>{
  if(m.op==='stop'){version++;config=null;grants.clear();reply=null;send('已断开')}
  if(m.op==='allow'){if(!config)return send('请重新配对');grants.set(m.id,m.url);send('请在 Pi 中确认此标签')}
  if(m.op==='pair'){
    const [port,token]=m.key.trim().split(/\s+/)
    if(!/^\d{1,5}$/.test(port)||!/^[a-f0-9-]{36}$/.test(token))return send('配对码不正确')
    grants.clear();reply=null;config={port,token};void poll(++version);send('请在 Pi 中检查连接')
  }
})
