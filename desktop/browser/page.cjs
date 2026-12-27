// Executed in an isolated world. Only fixed operations and JSON values cross the boundary.
function page(op,a){
  const sensitive=e=>e?.matches('input[type=password],input[type=file],[autocomplete*=password],[autocomplete=one-time-code],[autocomplete^="cc-"]')||
    /password|passcode|otp\b|captcha|验证码|密码|银行卡|安全码/i.test([e?.name,e?.id,e?.placeholder,e?.ariaLabel].join(' '))
  const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible'
  const roots=[]
  function collect(root,frames=[]){
    if(roots.length>=40)return
    roots.push({root,frames})
    for(const node of root.querySelectorAll('*')){
      if(node.shadowRoot)collect(node.shadowRoot,frames)
      if(node.localName==='iframe'&&node.contentDocument&&visible(node))collect(node.contentDocument,[node,...frames])
    }
  }
  collect(document)
  if(/\/(?:sign-?in|login|oauth2?\/authorize|sso\/login|two-factor|captcha|mfa)(?:[/?#]|$)/i.test(location.pathname)&&document.querySelector('form,input,button'))return {handoff:true,kind:'login'}
  const blocked=roots.some(({root})=>[...root.querySelectorAll('input,iframe,textarea')].some(e=>visible(e)&&(sensitive(e)&&e.type!=='file'||e.tagName==='IFRAME'&&/captcha|challenge|payment/i.test(e.src))))
  if(blocked){
    const login=roots.some(({root})=>[...root.querySelectorAll('input[type=password],input[autocomplete=one-time-code],input[autocomplete*=password],iframe[src*=captcha]')].some(visible))
    return {handoff:true,kind:login?'login':'sensitive'}
  }
  if(op==='clickReceipt'){
    const receipt=globalThis.piClick
    const received=receipt?.id===a.id&&receipt.event===a.event&&receipt.received===true
    if(receipt?.id===a.id)receipt.stop()
    return {kind:a.event==='dblclick'?'double_click':'click',received}
  }
  const privateSelector='[data-private],[data-sensitive]'
  if(op==='capture'){
    const masks=[]
    let hasPrivate=false
    for(const {root,frames} of roots){
      if(/(?:bearer|token|password|secret|api[_-]?key|密钥|验证码)\s*[:=： ]+\S+|\b\d{15,19}\b/i.test((root.body||root.host)?.innerText||''))return {handoff:true}
      for(const node of root.querySelectorAll('iframe,'+privateSelector+',input[autocomplete=email],input[type=tel]')){
        // Hidden label sources can still contribute to Chromium's accessibility tree.
        if(node.matches(privateSelector))hasPrivate=true
        if(!visible(node)||node.contentDocument)continue
        const rect=(frames.at(-1)||node).getBoundingClientRect()
        masks.push({x:rect.x,y:rect.y,width:rect.width,height:rect.height})
      }
    }
    return {masks,hasPrivate,width:innerWidth,height:innerHeight}
  }
  // innerText on a hidden node can include its entire subtree.
  const publicNode=node=>node&&!node.closest(privateSelector)&&!node.querySelector(privateSelector)
  const publicText=node=>publicNode(node)?node.innerText:undefined
  const labelledBy=(e,read=publicText)=>e.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>read(e.getRootNode().getElementById(id))).filter(Boolean).join(' ')
  const name=e=>(e.ariaLabel||labelledBy(e)||publicText(e)||e.placeholder||e.title||e.alt||publicText(e.labels?.[0])||'').trim().slice(0,120)
  const box=e=>{
    const {x,y,width,height}=e.getBoundingClientRect()
    return {x,y,width,height}
  }
  const selector='a[href],button,input,textarea,select,summary,[role],[contenteditable],[tabindex],dialog,details,canvas,[draggable=true]'
  const identity=e=>JSON.stringify([e.localName,e.type,e.id,e.getAttribute('role'),e.getAttribute('name'),e.getAttribute('href'),name(e)])
  const hint=e=>{
    const route=[]
    for(let n=e;n&&route.length<6;n=n.parentElement)route.push(n.localName+':'+[...(n.parentNode?.children||[])].indexOf(n))
    return {route:route.join('/'),near:e.parentElement?.innerText?.slice(0,100),label:e.labels?.[0]?.innerText,box:box(e)}
  }
  function scrollTarget(node,x,y){
    if(!node.ownerDocument)return
    for(let n=node;n&&n!==node.ownerDocument.scrollingElement;n=n.parentElement||n.getRootNode().host){
      const style=n.ownerDocument.defaultView.getComputedStyle(n)
      if(y&&n.scrollHeight>n.clientHeight&&/auto|scroll/.test(style.overflowY)||
         x&&n.scrollWidth>n.clientWidth&&/auto|scroll/.test(style.overflowX))return n
    }
  }
  if(op==='layoutAudit'){
    const issues=[]
    const viewportWidth=document.documentElement.clientWidth||innerWidth
    for(const n of document.querySelectorAll('button,a,input,select,h1,h2,h3,p,label,[role=button]')){
      if(issues.length>=40)break
      const r=box(n),s=getComputedStyle(n)
      const off=r.x<0||r.x+r.width>viewportWidth
      const hidden=!visible(n)||s.opacity==='0'
      const clipped=n.scrollWidth>n.clientWidth+2&&['hidden','clip'].includes(s.overflowX)
      const x=r.x+r.width/2,y=r.y+r.height/2
      const covered=y>=0&&y<innerHeight&&!off&&!n.contains(document.elementFromPoint(x,y))
      if(off||hidden||clipped||covered)issues.push({tag:n.localName,box:r,off,hidden,clipped,covered})
    }
    return {overflow:document.documentElement.scrollWidth>viewportWidth+1,viewportWidth,contentWidth:document.documentElement.scrollWidth,issues}
  }
  if(op==='vitals'){
    if(!globalThis.piVitals){
      const metrics=globalThis.piVitals={cls:0,long:[],inpCandidate:0}
      for(const type of ['longtask','layout-shift','event','largest-contentful-paint'])try{
        new PerformanceObserver(list=>{
          for(const e of list.getEntries()){
            if(type==='longtask'&&metrics.long.length<40)metrics.long.push([e.startTime,e.duration])
            if(type==='layout-shift'&&!e.hadRecentInput)metrics.cls+=e.value
            if(type==='event'&&e.interactionId)metrics.inpCandidate=Math.max(metrics.inpCandidate,e.duration)
            if(type==='largest-contentful-paint')metrics.lcp=e.startTime
          }
        }).observe({type,buffered:true})
      }catch{}
    }
    return {...globalThis.piVitals,paint:performance.getEntriesByType('paint').map(e=>[e.name,e.startTime]),
      resources:performance.getEntriesByType('resource').slice(-50).map(e=>[e.initiatorType,e.startTime,e.duration,e.transferSize])}
  }
  if(op==='resources'){
    const found=[]
    for(const n of document.querySelectorAll('img,svg,video,div,section,span,body')){
      if(found.length>=160)break
      if(n.localName==='svg'){
        if(n.outerHTML.length<100000&&!n.querySelector('script,foreignObject,use,image,style,a,animate,set')&&!/on\w+\s*=|javascript:|href=|url\(/i.test(n.outerHTML))found.push({svg:n.outerHTML,tag:'svg'})
        continue
      }
      const link=n.currentSrc||getComputedStyle(n).backgroundImage.match(/url\("([^"]+)"\)/)?.[1]
      if(link)found.push({url:link,tag:n.localName})
    }
    return {found}
  }
  if(op==='selection')return {text:String(window.getSelection()).slice(0,5000)}
  if(op==='condition'){
    const items=roots.flatMap(({root})=>[...root.querySelectorAll(selector)].filter(e=>visible(e)&&name(e).includes(a.text)))
    const enabled=items.filter(e=>!e.matches(':disabled,[aria-disabled=true]'))
    return {found:!!items.length,enabled:!!enabled.length,clickable:enabled.some(e=>{const r=box(e);return e.contains(e.getRootNode().elementFromPoint(r.x+r.width/2,r.y+r.height/2))}),
      text:document.body?.innerText.includes(a.text),spinner:roots.some(({root})=>[...root.querySelectorAll('[aria-busy=true],[role=progressbar],.spinner,.loading')].some(visible)),layout:[innerWidth,innerHeight,document.body?.scrollHeight,...[...document.querySelectorAll(selector)].slice(0,60).map(box)]}
  }
  const excluded='script,style,noscript,textarea,select,'+privateSelector
  function protectedRoot(root,frames){
    for(let node of [root.host,...frames]){
      for(;node;node=node.getRootNode().host)if(node.closest(excluded))return true
    }
    return false
  }
  if(op==='extract'){
    // Bound the source returned to the host. Page offsets apply after redaction.
    const limit=256000
    let text=''
    for(const {root,frames} of roots){
      if(protectedRoot(root,frames))continue
      const walker=(root.ownerDocument||root).createTreeWalker(root.body||root,NodeFilter.SHOW_TEXT)
      for(let n;n=walker.nextNode();){
        const el=n.parentElement
        if(!el||el.closest(excluded)||!visible(el))continue
        const line=n.data.trim()
        if(!line)continue
        text+=(text?'\n':'')+line.slice(0,limit+1-text.length)
        if(text.length>limit)return {title:document.title.slice(0,150),text:text.slice(0,limit),truncated:true}
      }
    }
    return {title:document.title.slice(0,150),text,truncated:false}
  }
  if(op==='observe'){
    const old=new Map()
    if(globalThis.prefix===a.prefix)for(const [ref,v] of globalThis.refs||[])old.set(v.e,{ref,key:v.key})
    globalThis.prefix=a.prefix
    globalThis.serial??=0
    globalThis.refs=new Map()
    const query=a.query?.trim().toLowerCase(),items=[],elements=[],lines=[]
    let length=0
    const clipping=new WeakMap()
    function inView(r,frames,w,e){
      let {left,right,top,bottom}=r
      for(let i=0;;i++){
        left=Math.max(left,0);right=Math.min(right,w.innerWidth)
        top=Math.max(top,0);bottom=Math.min(bottom,w.innerHeight)
        for(let p=e?.parentElement;p&&p!==p.ownerDocument.body;p=p.parentElement){
          if(!clipping.has(p)){
            const style=w.getComputedStyle(p)
            clipping.set(p,/(auto|scroll|hidden|clip)/.test(style.overflow)?p.getBoundingClientRect():null)
          }
          const b=clipping.get(p)
          if(b){
            left=Math.max(left,b.left);right=Math.min(right,b.right)
            top=Math.max(top,b.top);bottom=Math.min(bottom,b.bottom)
          }
        }
        if(right<=left||bottom<=top)return false
        if(i===frames.length)return true
        e=frames[i];w=e.ownerDocument.defaultView
        if(!e.offsetWidth||!e.offsetHeight)return false
        const b=e.getBoundingClientRect(),sx=b.width/e.offsetWidth,sy=b.height/e.offsetHeight
        left=b.left+(left+e.clientLeft)*sx;right=b.left+(right+e.clientLeft)*sx
        top=b.top+(top+e.clientTop)*sy;bottom=b.top+(bottom+e.clientTop)*sy
      }
    }
    for(const {root,frames} of roots){
      if(protectedRoot(root,frames))continue
      const doc=root.ownerDocument||root,w=doc.defaultView
      const walker=doc.createTreeWalker(root.body||root,NodeFilter.SHOW_TEXT),range=doc.createRange()
      for(let n;length<6000&&(n=walker.nextNode());){
        const el=n.parentElement
        if(!el||!n.data.trim()||el.closest(excluded))continue
        range.selectNodeContents(n)
        const rect=range.getBoundingClientRect()
        if(!inView(rect,frames,w,el)||!visible(el))continue
        let start=0,end=n.data.length
        // Find the first and last visible characters without scanning every glyph.
        if(n.data.length>128&&rect.height>0){
          const intersectsText=(from,to)=>{
            range.setStart(n,from);range.setEnd(n,to)
            return inView(range.getBoundingClientRect(),frames,w,el)
          }
          let lo=0,hi=end
          while(hi-lo>1){
            const mid=(hi+lo)>>1
            if(intersectsText(0,mid))hi=mid
            else lo=mid
          }
          start=lo
          lo=start;hi=end
          while(hi-lo>1){
            const mid=(hi+lo)>>1
            if(intersectsText(mid,end))lo=mid
            else hi=mid
          }
          end=hi
        }
        const line=n.data.slice(start,end).trim().slice(0,6000-length)
        if(!line)continue
        lines.push(line);length+=line.length+1
      }
      for(const e of root.querySelectorAll(selector)){
        if(e.closest(privateSelector))continue
        if(e.type!=='file'&&(!visible(e)||sensitive(e)))continue
        const rect=e.getBoundingClientRect(),view=inView(rect,frames,w,e)
        const match=!!query&&[name(e),e.localName,e.getAttribute('role')].some(x=>x?.toLowerCase().includes(query))
        items.push({e,root,frames,view,match,rank:(match?0:4)+(view?0:2)+(e.matches('button,input,select,textarea,a[href],[role=button]')?0:1)})
      }
    }
    items.sort((a,b)=>a.rank-b.rank)
    for(const {e,root,frames,view,match} of items.slice(0,150)){
      const key=identity(e),prior=old.get(e)
      const ref=prior?.key===key?prior.ref:a.prefix+'-'+(++globalThis.serial),label=name(e)
      globalThis.refs.set(ref,{e,label,key,root,frames,hint:hint(e),unique:!!e.id&&root.querySelectorAll('#'+CSS.escape(e.id)).length===1})
      const context=e.closest('tr,li,article,[role=row],[role=listitem],fieldset')
      const pane=view&&scrollTarget(e,0,1)
      elements.push({ref,label,localScroll:pane?{top:pane.scrollTop,remainingY:Math.max(0,pane.scrollHeight-pane.clientHeight-pane.scrollTop)}:undefined,inView:view,match:match||undefined,frameDepth:frames.length,
        context:publicText(context)?.trim().slice(0,100),
        expanded:e.getAttribute('aria-expanded')??undefined,checked:e.checked??e.getAttribute('aria-checked')??undefined,
        role:e.getAttribute('role')||e.localName,type:e.type,disabled:e.matches(':disabled,[aria-disabled=true]'),
        options:e.localName==='select'?[...e.options].slice(0,30).filter(publicNode).map(o=>o.label.slice(0,80)):undefined})
    }
    return {title:document.title.slice(0,150),text:lines.join('\n'),elements,scrollY,
      totalElements:items.length,viewportHeight:innerHeight,remainingY:Math.max(0,(document.scrollingElement||document.documentElement).scrollHeight-innerHeight-scrollY)}
  }
  if(op==='read')return {ready:document.readyState,found:!a.text||document.body?.innerText.includes(a.text)}
  if(op==='view'){
    if(!globalThis.revisionObserver){
      globalThis.revision=0
      globalThis.revisionObserver=new MutationObserver(()=>globalThis.revision++)
      globalThis.revisionObserver.observe(document,{subtree:true,childList:true,attributes:true,characterData:true})
    }
    return {width:innerWidth,height:innerHeight,scrollX,scrollY,revision:globalThis.revision}
  }
  if(op==='scroll'&&!a.ref){scrollBy({left:a.x||0,top:a.y,behavior:'instant'});return {scrollY}}
  if(op==='check')return {}
  const entry=globalThis.refs?.get(a.ref)
  let e=entry?.e
  if(entry?.unique&&!e.isConnected){
    const hits=entry.root.querySelectorAll('#'+CSS.escape(e.id))
    if(hits.length===1&&identity(hits[0])===entry.key)e=entry.e=hits[0]
  }
  if(entry&&!e.isConnected&&entry.root.isConnected){
    const hits=[...entry.root.querySelectorAll(selector)].filter(n=>visible(n)&&identity(n)===entry.key)
    if(hits.length===1){
      const h=hint(hits[0]),old=entry.hint
      if(h.route===old.route&&h.label===old.label&&h.near===old.near&&Math.hypot(h.box.x-old.box.x,h.box.y-old.box.y)<16)e=entry.e=hits[0]
    }
  }
  if(entry&&(!roots.some(r=>r.root===entry.root)||identity(e)!==entry.key))throw Error('changed')
  if(a.point)e=document.elementFromPoint(a.x,a.y)
  if(op==='file'){
    if(!e?.isConnected||e.type!=='file'||e.disabled||entry.frames.length||entry.root!==document)throw Error('file')
    return {multiple:e.multiple,count:e.files.length}
  }
  if(!e?.isConnected||!visible(e)||entry&&name(e)!==entry.label)throw Error('stale')
  // A screenshot hit can be a child of the control. Check visible and accessible names independently.
  const control=e.closest('button,a,[role=button],[role=link],label')
  const labels=(control&&control!==e?[e,control]:[e]).flatMap(node=>[
    name(node),node.innerText,node.ariaLabel,labelledBy(node,n=>n?.innerText),...Array.from(node.labels||[],l=>l.innerText),
    node.matches('input:is([type=submit],[type=button])')?node.value:null
  ]).filter(Boolean).map(s=>s.trim())
  const login=labels.some(s=>/^(登录|sign in)$/i.test(s))
  if(sensitive(e)||e.closest('iframe,input[type=file],[autocomplete^="cc-"]')||e.closest('a')&&/^(javascript|file|data):/i.test(e.closest('a').href)||sensitive(e.closest('label')?.control)||
    login||labels.some(s=>/^(提交订单|付款|支付|转账|永久删除|发送|pay now|place order|send)$/i.test(s)))return {handoff:true,kind:login?'login':'sensitive'}
  if(op==='scroll'){
    const container=scrollTarget(e,a.x,a.y)
    if(!container)throw Error('scroll')
    const before=container.scrollTop,left=container.scrollLeft
    container.scrollBy({left:a.x||0,top:a.y||0,behavior:'instant'})
    return {local:true,deltaY:container.scrollTop-before,deltaX:container.scrollLeft-left,
      scrollY:container.scrollTop,remainingY:Math.max(0,container.scrollHeight-container.clientHeight-container.scrollTop)}
  }
  if(op==='reveal'){e.scrollIntoView({block:'center',behavior:'instant'});return box(e)}
  if(op==='focus'||op==='typing'){
    if(e.matches('button[type=submit],input[type=submit]')||e.closest('form')?.querySelector('input[type=password]'))return {handoff:true}
    if(op==='typing'&&(!e.matches('textarea,input,[contenteditable=true]')||e.readOnly))throw Error('type')
    e.focus({preventScroll:true})
    if(e.getRootNode().activeElement!==e)throw Error('focus')
    return {kind:'focus',focused:true}
  }
  if(op==='submitRisk'){
    const form=e.closest('form')
    return {sensitive:!!form&&!e.matches('input[type=search]')&&!form.matches('[role=search]')}
  }
  if(op==='focused'){
    if(e.getRootNode().activeElement!==e||entry.frames.some(f=>f.getRootNode().activeElement!==f))throw Error('focus')
    return {}
  }
  if(op==='highlight'){
    if(e.matches('textarea,input[type=text],input[type=search],input:not([type])')){
      e.select()
      return {text:e.value.slice(0,2000)}
    }
    const range=e.ownerDocument.createRange(),selection=e.ownerDocument.getSelection()
    range.selectNodeContents(e);selection.removeAllRanges();selection.addRange(range)
    return {text:String(selection).slice(0,2000)}
  }
  if(op==='checkState'){
    if(!e.matches('input[type=checkbox],input[type=radio],[role=checkbox],[role=switch]'))throw Error('check')
    return {checked:e.checked??(e.getAttribute('aria-checked')==='true')}
  }
  if(op==='inspect'){
    const s=getComputedStyle(e)
    const r=box(e),sources=[]
    for(const sheet of e.ownerDocument.styleSheets){
      try{for(const rule of sheet.cssRules)if(rule.selectorText&&e.matches(rule.selectorText)&&sources.length<15)sources.push({source:sheet.href?new URL(sheet.href).origin:'inline',selector:rule.selectorText.slice(0,100)})}catch{}
    }
    return {...r,text:name(e),classes:[...e.classList].slice(0,8).join(' '),sources,computed:Object.fromEntries(['display','position','z-index','opacity','transform','isolation','grid-template-columns','grid-template-rows','flex','flex-direction','gap','align-items','justify-content','box-sizing','margin','padding','border','line-height','font-family','font-size','background-color','color'].map(k=>[k,s.getPropertyValue(k)])),
      stack:e.getRootNode().elementsFromPoint(r.x+r.width/2,r.y+r.height/2).slice(0,6).map(n=>n.localName),covered:!e.contains(e.getRootNode().elementFromPoint(r.x+r.width/2,r.y+r.height/2)),display:s.display,font:s.font,padding:s.padding,color:s.color,overflow:e.scrollWidth>e.clientWidth}
  }
  if(op==='verifyValue')return {kind:'input_value',matched:e.localName==='select'?e.selectedOptions[0]?.label===a.text:e.value===a.text}
  if(e.matches(':disabled,[aria-disabled=true]'))throw Error('disabled')
  if(op==='fill'||op==='select'){
    if(op==='select'){
      if(e.localName!=='select')throw Error('select')
      const option=[...e.options].find(o=>o.label===a.text&&!o.disabled)
      if(!option)throw Error('option')
      if(a.validate)return {valid:true}
      e.selectedIndex=option.index
    }else{
      if(!e.matches('textarea,input:is([type=text],[type=search],[type=email],[type=url],[type=tel],[type=number],:not([type]))')||e.readOnly)throw Error('input')
      if(a.validate)return {valid:true}
      e.value=a.text
    }
    e.dispatchEvent(new Event('input',{bubbles:true}))
    e.dispatchEvent(new Event('change',{bubbles:true}))
    return {dispatched:true}
  }
  if(op==='armClick'){
    globalThis.piClick?.stop()
    const target=e.ownerDocument.defaultView
    const eventName=a.event==='dblclick'?'dblclick':'click'
    const receipt=globalThis.piClick={id:a.id,event:eventName,received:false,stop}
    function listen(event){
      if(event.isTrusted&&event.composedPath().some(node=>node===e||node===control)){
        receipt.received=true
        stop()
      }
    }
    const timer=setTimeout(stop,4000)
    function stop(){clearTimeout(timer);target.removeEventListener(eventName,listen,true)}
    target.addEventListener(eventName,listen,true)
    if(a.track){
      // Resolve screenshot hits and element references to the same control.
      // Keep the local token when the app replaces a button's label in place.
      const node=control||e
      const tokens=globalThis.piClickNodes??=new WeakMap()
      if(!tokens.has(node))tokens.set(node,a.id)
      const path=[]
      for(let el=node;el;el=el.parentElement||el.getRootNode().host||el.ownerDocument.defaultView.frameElement){
        let index=0
        for(let p=el.previousElementSibling;p;p=p.previousElementSibling)index++
        path.push([el.localName,index])
      }
      const label=name(node)
      const state=[node.control?.checked??node.checked,node.getAttribute('aria-pressed'),node.getAttribute('aria-expanded'),node.getAttribute('aria-checked')]
      const point=a.point&&!control?[a.x,a.y]:null
      const paging=/^(?:下一页|上一页|加载更多|next|previous|load more)$/i.test(label)
      return {armed:true,token:tokens.get(node),path,label,state,point,paging}
    }
    return {armed:true}
  }
  if(a.point)return {x:a.x,y:a.y}
  e.scrollIntoView({block:'center',behavior:'instant'})
  const r=box(e);let x=r.x+r.width/2,y=r.y+r.height/2
  for(const node of [e,...entry.frames]){
    if(node!==e){
      const b=box(node)
      x=b.x+(x+node.clientLeft)*b.width/node.offsetWidth
      y=b.y+(y+node.clientTop)*b.height/node.offsetHeight
    }
    if(!node.contains(node.getRootNode().elementFromPoint(x,y)))throw Error('covered')
  }
  return {x,y,rect:entry.frames.length?undefined:r}
}

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function clean(value){
  return String(value??'').replace(/https?:\/\/[^\s]+/gi,s=>{try{return new URL(s).origin}catch{return '[网址]'}})
    // Text nodes are joined with newlines. Consume an optional auth scheme
    // together with its value, including when all three occupy separate nodes.
    .replace(/(?:bearer|password|token|cookie|authorization|secret|api[_-]?key)(?:\s*[:=：]\s*|\s+)(?:(?:bearer|basic)\s+)?\S+|(?<![\w.+-])[\w.+-]+@[\w.-]+|[\w-]{30,}/gi,'[已隐藏]')
}
function attach(t,notify){
  const wc=t.view.webContents,d=wc.debugger
  const log=s=>{t.errors.push(clean(s).slice(0,220));if(t.errors.length>40)t.errors.shift()}
  d.on('message',(_,method,p)=>{
    t.event?.(method,p)
    if(method==='Runtime.executionContextsCleared'||method==='Runtime.executionContextDestroyed'&&p.executionContextId===t.context){
      t.context=t.frame=t.prefix=null;t.failedFields=null
    }
    if(method==='Network.requestWillBeSent'&&p.type==='Document'&&p.request.method!=='GET'&&t.checkpoint)t.checkpoint.changed=true
    if(method==='Network.loadingFailed'&&!p.canceled)log(p.type+' '+p.errorText)
    if(method==='Network.responseReceived'&&p.response.status>=400)log(p.response.status+' '+p.response.url)
    if(method==='Page.javascriptDialogOpening')t.onDialog?.(p)
    if(method==='Page.javascriptDialogClosed'){clearTimeout(t.dialogTimer);t.dialog=null}
    if(method==='Page.fileChooserOpened'){
      if(t.expectFile)t.chooser=p.backendNodeId
      else notify(t,'请手动选择文件')
    }
    if(method==='Runtime.exceptionThrown')log(p.exceptionDetails.text)
    if(method==='Runtime.consoleAPICalled'&&['error','warning'].includes(p.type))
      log(p.type+' '+p.args.map(x=>typeof x.value==='string'?x.value:'').join(' '))
  })
  d.on('detach',()=>{t.connected=false;t.context=null;t.frame=null;t.prefix=null})
  t.command=async(method,params={},interruptible=false)=>{
    if(!d.isAttached())throw Error('调试会话已断开，请重新观察')
    let timer,wake
    // Chromium can hold the input acknowledgement until the dialog is answered.
    const pending=[d.sendCommand(method,params)]
    if(interruptible&&!t.dialog)pending.push(new Promise(resolve=>{t.dialogWake=wake=resolve}))
    try{return await Promise.race([...pending,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('页面响应超时')),8000)
    })])}finally{
      clearTimeout(timer)
      if(wake&&t.dialogWake===wake)delete t.dialogWake
    }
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
    if(t.child)await t.frameGuard()
    if(!t.context){
      const {frameTree}=await t.command('Page.getFrameTree')
      const world=await t.command('Page.createIsolatedWorld',{frameId:t.child?.id||frameTree.frame.id,worldName:'pi-observe'})
      if(epoch!==t.epoch)throw Error('网页正在切换，请重新观察')
      t.context=world.executionContextId
    }
    const executionContextId=t.context
    t.guard()
    const r=await t.command('Runtime.evaluate',{contextId:executionContextId,returnByValue:true,
      expression:'('+page.toString()+')('+JSON.stringify(op)+','+JSON.stringify(args)+')'},op==='condition')
    t.guard()
    if(r.dialog)return r
    if(epoch!==t.epoch)throw Error('页面已更新，请重新观察')
    if(r.exceptionDetails||!r.result?.value){
      const code=r.exceptionDetails?.exception?.description?.split('\n')[0]?.replace(/^Error: /,'')
      const reason={scroll:'目标所在区域不可滚动，请去掉 ref 滚动整个页面',disabled:'控件已禁用，请等待启用',covered:'目标被遮挡，请检查弹窗',stale:'控件已失效，请重新观察',
        changed:'目标内容已变化，请重新定位',option:'选项不存在或已禁用',input:'该控件无法填写',focus:'目标失去焦点',type:'该控件不支持输入'}
      throw Error(Object.hasOwn(reason,code)?reason[code]:'控件不可用或页面已变化，请重新观察')
    }
    if(r.result.value.handoff){if(!t.manual)notify(t,'请接管敏感步骤',r.result.value.kind||'sensitive');throw Error('需要用户接管')}
    return r.result.value
  }
}
module.exports={attach,sleep,clean}
