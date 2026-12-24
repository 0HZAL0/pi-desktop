// Executed in an isolated world. Only fixed operations and JSON values cross the boundary.
function page(op,a){
  const sensitive=e=>e?.matches('input[type=password],input[type=file],[autocomplete*=password],[autocomplete=one-time-code],[autocomplete^="cc-"]')||
    /password|passcode|otp\b|captcha|验证码|密码|银行卡|安全码/i.test([e?.name,e?.id,e?.placeholder,e?.ariaLabel].join(' '))
  const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible'
  const blocked=[...document.querySelectorAll('input,iframe,textarea')].some(e=>visible(e)&&(sensitive(e)&&e.type!=='file'||e.tagName==='IFRAME'&&/captcha|challenge|payment/i.test(e.src)))
  if(blocked)return {handoff:true}
  const name=e=>(e.ariaLabel||e.innerText||e.placeholder||e.title||e.alt||e.labels?.[0]?.innerText||'').trim().slice(0,120)
  const box=e=>{
    const {x,y,width,height}=e.getBoundingClientRect()
    return {x,y,width,height}
  }
  if(op==='observe'){
    const elements=[]
    globalThis.refs=new Map()
    for(const e of document.querySelectorAll('a[href],button,input,textarea,select,summary,[role],[contenteditable],[tabindex]')){
      if(!visible(e)||sensitive(e))continue
      const ref=a.prefix+'-'+elements.length,label=name(e)
      globalThis.refs.set(ref,{e,label})
      elements.push({ref,label,role:e.getAttribute('role')||e.localName,type:e.type,disabled:!!e.disabled,
        options:e.localName==='select'?[...e.options].slice(0,30).map(o=>o.label.slice(0,80)):undefined})
      if(elements.length>=100)break
    }
    return {title:document.title.slice(0,150),text:document.body?.innerText.slice(0,6000),elements,scrollY}
  }
  if(op==='read')return {text:document.body?.innerText.slice(0,5000),ready:document.readyState}
  if(op==='view'){
    if(!globalThis.revisionObserver){
      globalThis.revision=0
      globalThis.revisionObserver=new MutationObserver(()=>globalThis.revision++)
      globalThis.revisionObserver.observe(document,{subtree:true,childList:true,attributes:true,characterData:true})
    }
    return {width:innerWidth,height:innerHeight,scrollX,scrollY,revision:globalThis.revision}
  }
  if(op==='scroll'){scrollBy(0,a.y);return {scrollY}}
  if(op==='check')return {}
  const entry=globalThis.refs?.get(a.ref)
  let e=entry?.e
  if(a.point)e=document.elementFromPoint(a.x,a.y)
  if(!e?.isConnected||!visible(e)||entry&&name(e)!==entry.label)throw Error('stale')
  if(sensitive(e)||e.closest('iframe,input[type=file],[autocomplete^="cc-"]')||e.closest('a')&&/^(javascript|file|data):/i.test(e.closest('a').href)||sensitive(e.closest('label')?.control)||
    /^(提交订单|付款|支付|转账|永久删除|发送|登录|sign in|pay now|place order|send)$/i.test(name(e)))return {handoff:true}
  if(op==='inspect'){
    const s=getComputedStyle(e)
    return {...box(e),display:s.display,font:s.font,padding:s.padding,color:s.color,overflow:e.scrollWidth>e.clientWidth}
  }
  if(e.matches(':disabled,[aria-disabled=true]'))throw Error('disabled')
  if(op==='fill'||op==='select'){
    if(op==='select'){
      if(e.localName!=='select')throw Error('select')
      const option=[...e.options].find(o=>o.label===a.text&&!o.disabled)
      if(!option)throw Error('option')
      e.selectedIndex=option.index
    }else{
      if(!e.matches('textarea,input:is([type=text],[type=search],[type=email],[type=url],[type=tel],[type=number],:not([type]))')||e.readOnly)throw Error('input')
      e.value=a.text
    }
    const matched=op==='select'?e.selectedOptions[0]?.label===a.text:e.value===a.text
    e.dispatchEvent(new Event('input',{bubbles:true}))
    e.dispatchEvent(new Event('change',{bubbles:true}))
    return {matched}
  }
  if(a.point)return {x:a.x,y:a.y}
  e.scrollIntoView({block:'center',behavior:'instant'})
  const r=box(e),x=r.x+r.width/2,y=r.y+r.height/2
  if(!e.contains(document.elementFromPoint(x,y)))throw Error('covered')
  return {x,y}
}

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function clean(value){
  return String(value??'').replace(/https?:\/\/[^\s]+/gi,s=>{try{return new URL(s).origin}catch{return '[网址]'}})
    .replace(/(?:bearer|password|token|cookie|authorization|secret|api[_-]?key)\s*[:= ]\s*\S+|[\w.+-]+@[\w.-]+|[\w-]{30,}/gi,'[已隐藏]')
}
function attach(t,notify){
  const wc=t.view.webContents,d=wc.debugger
  const log=s=>{t.errors.push(clean(s).slice(0,220));if(t.errors.length>40)t.errors.shift()}
  d.on('message',(_,method,p)=>{
    if(method==='Runtime.executionContextsCleared'||method==='Runtime.executionContextDestroyed'&&p.executionContextId===t.context){
      t.context=t.frame=t.prefix=null
    }
    if(method==='Network.requestWillBeSent'&&p.type==='Document'&&p.request.method!=='GET'&&t.checkpoint)t.checkpoint.changed=true
    if(method==='Network.loadingFailed'&&!p.canceled)log(p.type+' '+p.errorText)
    if(method==='Network.responseReceived'&&p.response.status>=400)log(p.response.status+' '+p.response.url)
    if(method==='Page.fileChooserOpened')notify(t,'请手动选择文件')
    if(method==='Runtime.exceptionThrown')log(p.exceptionDetails.text)
    if(method==='Runtime.consoleAPICalled'&&['error','warning'].includes(p.type))
      log(p.type+' '+p.args.map(x=>typeof x.value==='string'?x.value:'').join(' '))
  })
  d.on('detach',()=>{t.connected=false;t.context=null;t.frame=null;t.prefix=null})
  t.command=async(method,params={})=>{
    if(!d.isAttached())throw Error('调试会话已断开，请重新观察')
    let timer
    try{return await Promise.race([d.sendCommand(method,params),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('页面响应超时')),8000)
    })])}finally{clearTimeout(timer)}
  }
  t.connect=async()=>{
    if(t.connected&&d.isAttached())return
    if(!d.isAttached())d.attach('1.3')
    for(const domain of ['Page','Network','Runtime'])await t.command(domain+'.enable')
    await t.command('Page.setInterceptFileChooserDialog',{enabled:true})
    t.connected=true
  }
  t.eval=async(op,args={})=>{
    const epoch=t.epoch
    if(!t.context){
      const {frameTree}=await t.command('Page.getFrameTree')
      const world=await t.command('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName:'pi-observe'})
      if(epoch!==t.epoch)throw Error('网页正在切换，请重新观察')
      t.context=world.executionContextId
    }
    const executionContextId=t.context
    t.guard()
    const r=await t.command('Runtime.evaluate',{contextId:executionContextId,returnByValue:true,
      expression:'('+page.toString()+')('+JSON.stringify(op)+','+JSON.stringify(args)+')'})
    if(r.exceptionDetails||!r.result?.value)throw Error('控件不可用、被遮挡或页面已变化，请重新观察')
    if(r.result.value.handoff){notify(t,'请接管敏感步骤');throw Error('需要用户接管')}
    return r.result.value
  }
}
module.exports={attach,sleep,clean}
