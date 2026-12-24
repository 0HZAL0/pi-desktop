// Fixed program for an isolated world. Never evaluate page-provided code or selectors from a model.
function inspect(op,a){
  const fail=message=>({error:message})
  const view={width:innerWidth,height:innerHeight}
  if(!a.path){a.x*=innerWidth;a.y*=innerHeight}
  if(op==='restore'){
    const old=globalThis.piPreview
    if(old?.e.isConnected){
      if(old.css===null)old.e.removeAttribute('style')
      else old.e.setAttribute('style',old.css)
      if(old.node)old.node.data=old.text
    }
    delete globalThis.piPreview
    return view
  }
  const fields=['fontFamily','fontSize','fontWeight','color','backgroundColor','borderRadius','width','height','margin','padding','lineHeight','gap']
  const trim=(s,n=160)=>String(s??'').replace(/\s+/g,' ').trim().slice(0,n)
  const privateNode=e=>e?.closest('input,textarea,select,script,style,noscript,[contenteditable],[data-private],[autocomplete],[aria-secret=true]')||
    /password|secret|token|captcha|验证码|密钥|密码/i.test([e?.id,e?.className,e?.ariaLabel].join(' '))
  function unsafe(root){
    for(const e of root.querySelectorAll('input,textarea,[contenteditable],[data-private],iframe,[autocomplete]')){
      const r=e.getBoundingClientRect()
      if(!r.width||!r.height)continue
      if(e.localName==='iframe'){
        if(!e.contentDocument||unsafe(e.contentDocument))return true
      }else return true
    }
    for(const e of root.querySelectorAll('*'))if(e.shadowRoot&&unsafe(e.shadowRoot))return true
    return false
  }
  function selector(e){
    const parts=[]
    for(let n=e;n;n=n.parentElement){
      if(n.id&&n.getRootNode().querySelectorAll('#'+CSS.escape(n.id)).length===1){
        parts.unshift('#'+CSS.escape(n.id));break
      }
      parts.unshift(CSS.escape(n.localName)+':nth-child('+([...n.parentNode.children].indexOf(n)+1)+')')
    }
    return parts.join(' > ')
  }
  let root=document,ox=0,oy=0,sx=1,sy=1,e
  const path=[]
  function enter(node,kind){
    path.push({kind,selector:selector(node)})
    if(kind==='shadow'){root=node.shadowRoot;return}
    const r=node.getBoundingClientRect()
    const dx=r.width/node.offsetWidth,dy=r.height/node.offsetHeight
    ox+=(r.x+node.clientLeft*dx)*sx;oy+=(r.y+node.clientTop*dy)*sy
    sx*=dx;sy*=dy
    root=node.contentDocument
  }
  if(a.path){
    for(const p of a.path){
      e=root?.querySelector(p.selector)
      if(!e)return fail('未能重新定位，请重新选择')
      if(p.kind!=='element')enter(e,p.kind)
    }
  }else{
    for(let i=0;i<16;i++){
      const n=root?.elementFromPoint((a.x-ox)/sx,(a.y-oy)/sy)
      if(!n||n===e)break
      e=n
      if(n.shadowRoot)enter(n,'shadow')
      else if(n.localName==='iframe'&&n.contentDocument)enter(n,'frame')
      else break
    }
  }
  if(!e||e.localName==='iframe'||privateNode(e))return fail('此区域不可标注')
  if(op==='scroll'){
    let p=e
    while(p&&p.scrollHeight<=p.clientHeight)p=p.parentElement
    const target=p||e.ownerDocument.scrollingElement
    const before=target.scrollTop
    target.scrollBy({left:a.dx,top:a.dy,behavior:'instant'})
    if(target.scrollTop===before&&e.ownerDocument!==document)window.scrollBy(0,a.dy)
    return view
  }
  const bounds=()=>{
    const r=e.getBoundingClientRect()
    return {x:ox+r.x*sx,y:oy+r.y*sy,width:r.width*sx,height:r.height*sy}
  }
  const tag=e.localName
  if(op==='hover')return {view,rect:bounds(),tag}
  if(op==='preview'){
      if(!e.style||!e.isConnected||e!==globalThis.piPicked)return fail('页面已变化，请重新选择')
      const node=e.childNodes.length===1&&e.firstChild.nodeType===3?e.firstChild:null
      globalThis.piPreview={e,css:e.getAttribute('style'),node,text:node?.data}
      for(const [k,v] of Object.entries(a.diff)){
        if(k==='text'&&node&&node.data.length<=500)node.data=v.slice(0,500)
        if(!fields.includes(k)||!v||v.length>100||/[;{}\\]|url|var\(|image|expression|attr\(/i.test(v))continue
        const prop=k.replace(/[A-Z]/g,m=>'-'+m.toLowerCase())
        if(CSS.supports(prop,v))e.style.setProperty(prop,v,'important')
      }
      const style=e.ownerDocument.defaultView.getComputedStyle(e)
      const computed=Object.fromEntries(fields.map(k=>[k,style[k]]))
      return {view,rect:bounds(),computed}
  }
  if(op==='select')globalThis.piPicked=e
  if(op==='confirm'&&globalThis.piPicked!==e)return fail('元素已替换，请重新选择')
  const style=e.ownerDocument.defaultView.getComputedStyle(e)
  path.push({kind:'element',selector:selector(e)})
  const text=trim(e.innerText??(e.namespaceURI?.includes('svg')?e.textContent:''),500)
  const role=e.getAttribute('role')||({button:'button',a:'link',img:'img',table:'table'}[tag]||tag)
  const name=trim(e.ariaLabel||e.alt||e.title||text)
  const source=[]
  for(let n=e;n&&source.length<4;n=n.parentElement){
    for(const key of ['data-source','data-v-inspector','data-component','data-source-file','data-loc','data-react-component']){
      const s=n.getAttribute(key)
      if(s)source.push(trim(s,200))
    }
  }
  const info={tag,role,name,text,path,view,rect:bounds(),source,
    image:tag==='img'?{alt:trim(e.alt),width:e.naturalWidth,height:e.naturalHeight}:undefined,
    rows:tag==='table'?[...e.rows].slice(0,15).map(row=>[...row.cells].slice(0,10).map(cell=>trim(cell.innerText,100))):undefined,
    classes:trim(e.getAttribute('class')),nearby:trim(e.parentElement?.innerText,320),
    editable:(e.textContent||'').length<=500&&e.childNodes.length===1&&e.firstChild.nodeType===3,
    styles:Object.fromEntries(fields.map(k=>[k,style[k]])),
    canCapture:!unsafe(document)&&!/(password|token|secret|验证码|密码|密钥)\s*[:：=]/i.test(document.body.innerText)}
  return info
}
module.exports=inspect
