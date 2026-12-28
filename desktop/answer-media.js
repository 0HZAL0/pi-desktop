const answerMedia=(()=>{
  // Tokenize before Markdown emphasis, while escaped dollars and code are still distinct.
  marked.use({extensions:[{
    name:'equation',level:'inline',
    start(src){return src.indexOf('$')},
    tokenizer(src){
      const match=/^\$\$([\s\S]+?)\$\$|^\$(?![\s$])([^$\n]+?)(?<![\\\s])\$(?![\d$])/.exec(src)
      if(!match||!match[1]&&/^\d[\d,. ]*$/.test(match[2]))return
      return {type:'equation',raw:match[0],display:!!match[1]}
    },
    renderer(token){
      const span=document.createElement('span')
      span.dataset.equation=token.display?'block':'inline'
      span.textContent=token.raw
      return span.outerHTML
    }
  }]})
  const refreshTheme=new WeakMap()
  let currentDark=document.body.classList.contains('dark')
  new MutationObserver(()=>{
    const next=document.body.classList.contains('dark')
    if(currentDark===next)return
    currentDark=next
    for(const n of document.querySelectorAll('.media-editor,.media-inline img,.media-block img'))refreshTheme.get(n)?.()
  }).observe(document.body,{attributes:true,attributeFilter:['class']})
  let engine
  const loaded=new Map()
  function frame(src){
    const f=el('iframe','')
    f.setAttribute('sandbox','allow-scripts')
    f.referrerPolicy='no-referrer'
    f.src=src
    return f
  }
  async function draw(kind,text,display=true){
    if(!['math','mermaid'].includes(kind)||!text.trim()||text.length>16000)throw Error('请检查源码长度')
    if(!engine){
      const f=frame('render-frame.html')
      // Mermaid measures SVG text during layout. display:none breaks sequence diagrams.
      f.inert=true
      f.tabIndex=-1
      f.setAttribute('aria-hidden','true')
      f.style.cssText='position:fixed;top:0;left:0;width:1024px;height:768px;border:0;opacity:0;pointer-events:none'
      engine=Promise.all([new Promise(resolve=>{f.onload=()=>resolve(f);document.body.append(f)}),call('mediaEngine','renderer')]).then(([frame,js])=>{
        frame.contentWindow.postMessage(js,'*')
        return frame
      }).catch(e=>{f.remove();engine=null;throw e})
    }
    if(!loaded.has(kind)){
      loaded.set(kind,call('mediaEngine',kind).then(code=>request({kind,code})).catch(e=>{loaded.delete(kind);throw e}))
    }
    await loaded.get(kind)
    const dark=document.body.classList.contains('dark')
    return {...await request({kind,text,display,dark}),dark}
  }
  function request(data){
    return new Promise((resolve,reject)=>{
      const {port1,port2}=new MessageChannel()
      const timer=setTimeout(()=>{port1.close();reject(Error('本地渲染超时'))},15000)
      port1.onmessage=({data})=>{
        clearTimeout(timer);port1.close()
        if(data.error)reject(Error(data.error))
        else resolve(data)
      }
      engine.then(f=>f.contentWindow.postMessage(data,'*',[port2])).catch(e=>{clearTimeout(timer);port1.close();reject(e)})
    })
  }
  const uri=svg=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
  function image(result,text){
    const img=el('img','rendered-media')
    img.alt=text;img.src=uri(result.source)
    return img
  }
  function themedImage(result,kind,text,display){
    const img=image(result,text)
    let seq=0
    const update=async()=>{
      const run=++seq
      if(result.dark===document.body.classList.contains('dark'))return
      try{
        const next=await draw(kind,text,display)
        if(run!==seq||!img.isConnected||next.dark!==document.body.classList.contains('dark'))return
        result=next;img.src=uri(next.source)
      }catch{} // Keep the last valid render.
    }
    refreshTheme.set(img,update)
    void update()
    return img
  }
  async function raster(result){
    const img=image(result,'')
    await img.decode()
    const canvas=el('canvas','')
    const w=img.naturalWidth,h=img.naturalHeight
    if(!w||!h||w*h>8000000||Math.max(w,h)>8192)throw Error('图形尺寸超出限制')
    canvas.width=w*2;canvas.height=h*2
    canvas.getContext('2d').drawImage(img,0,0,w*2,h*2)
    return canvas.toDataURL()
  }
  const names={math:'数学公式',mermaid:'Mermaid 图表',html:'交互作品'}
  const extensions={math:'tex',mermaid:'mmd',html:'html'}
  function download(text,language){
    return call('exportContent',[{text,language}]).catch(fail)
  }
  async function editor(key,kind,source,copy=''){
    if(Array.isArray(key)&&!key[0])return note('请等待本轮回答结束再编辑作品')
    const owner=chat.id
    const params={id:owner,source,kind,message:Array.isArray(key)?key[0]:key,position:Array.isArray(key)?key[1]:0,copy}
    let record
    try{record=await call('mediaVersions',{...params,op:'get'})}
    catch(e){fail(e);return}
    if(owner!==chat.id)return
    const id='media:'+record.key+':'+copy
    let versions=record.versions
    return piWorkspace.previewTab(id,names[kind],'file-code-2',entry=>{
      const {node}=entry
      node.classList.add('media-editor')
      const bar=el('div','media-bar'),area=el('div','media-split'),input=el('textarea',''),output=el('div','media-output')
      const copies=el('select',''),history=el('select',''),status=el('small','work-muted'),actions=el('div','media-bar')
      input.ariaLabel='源码';input.spellcheck=false;input.value=versions.at(-1)
      entry.media=true
      entry.dirty=()=>input.value!==versions.at(-1)
      copies.ariaLabel='作品副本'
      copies.onchange=()=>{
        const selected=copies.value
        copies.value=copy
        editor(key,kind,source,selected)
      }
      history.ariaLabel='历史版本'
      const refresh=()=>{
        copies.replaceChildren(new Option('原作品',''),...record.copies.map((id,i)=>new Option('副本 '+(i+1),id)))
        copies.value=copy
        history.replaceChildren(...versions.map((_,i)=>new Option('版本 '+(i+1),i)))
        history.selectedIndex=versions.length-1
      }
      refresh()
      let timer,seq=0,result,zoom=1,closed=false,comparing=false
      const mode=value=>{
        input.hidden=value==='预览';output.hidden=value==='源码'
        for(const btn of bar.querySelectorAll('button'))btn.ariaPressed=String(btn.textContent===value)
      }
      for(const value of ['源码','分屏','预览'])bar.append(button(null,value,()=>{mode(value);if(comparing&&value!=='源码')paint()}))
      mode('分屏')
      function showZoom(){
        const img=output.querySelector('img')
        if(img)img.style.width=zoom*100+'%'
      }
      async function paint(){
        const text=input.value,run=++seq
        comparing=false;result=null;status.textContent=''
        if(kind==='html'){
          const f=frame('artifact-frame.html')
          f.title='交互作品预览'
          f.onload=()=>{if(run===seq&&!closed)f.contentWindow.postMessage(text,'*')}
          output.replaceChildren(f)
          return
        }
        try{
          const next=await draw(kind,text)
          if(run!==seq||closed)return
          result=next
          output.replaceChildren(image(result,text))
          showZoom()
        }catch(e){
          if(run!==seq||closed)return
          output.replaceChildren(el('pre','',text))
          status.textContent=e.message
        }
      }
      input.oninput=()=>{
        seq++;result=null;clearTimeout(timer);timer=setTimeout(paint,300)
      }
      async function checkpoint(op='save',restore){
        const prior=input.value
        try{
          const next=await call('mediaVersions',{...params,op,revision:record.revision,text:restore??prior,prior:restore==null?undefined:prior})
          if(closed)return
          if(op==='copy'){
            record.copies=next.copies;refresh()
            if(chat.id===owner)await editor(key,kind,source,next.copy)
            return
          }
          record=next;versions=record.versions
          refresh()
          if(restore!=null&&input.value===prior){input.value=restore;paint()}
          status.textContent='已保存版本 '+versions.length
        }catch(e){status.textContent=providerError(e)}
      }
      const compare=()=>{
        clearTimeout(timer);seq++;result=null
        comparing=true;mode('分屏')
        output.replaceChildren(el('strong','',history.selectedOptions[0].text),el('pre','',versions[history.selectedIndex]))
        status.textContent='左侧为当前源码，右侧为历史版本'
      }
      history.onchange=compare
      bar.append(copies,history,button(null,'比较',compare),button(null,'恢复',()=>{
        const prior=versions[history.selectedIndex]
        checkpoint('save',prior)
      }),button(null,'保存版本',()=>checkpoint()))
      actions.append(button('download','源码',()=>download(input.value,extensions[kind])))
      if(kind!=='html'){
        const withResult=fn=>async()=>{
          if(!result)return note('请等待预览完成或检查源码')
          try{await fn(result)}catch(e){fail(e)}
        }
        const png=op=>withResult(async r=>call('exportImages',{op,items:[{name:names[kind],src:await raster(r)}]}))
        actions.append(button('zoom-out','',()=>{zoom=Math.max(.25,zoom-.25);showZoom()}),button('zoom-in','',()=>{zoom=Math.min(6,zoom+.25);showZoom()}),
          button(null,'SVG',withResult(r=>download(r.source,'svg'))),button(null,'PNG',png('save')),button(null,'复制图片',png('copy')))
        actions.children[1].ariaLabel='缩小';actions.children[2].ariaLabel='放大'
        if(kind==='math')actions.append(button(null,'LaTeX',()=>call('copy',input.value)),button(null,'Markdown',()=>call('copy','$$\n'+input.value+'\n$$')),button(null,'MathML',withResult(r=>call('copy',r.mml))))
      }
      actions.append(button('copy','独立副本',()=>checkpoint('copy')))
      area.append(input,output)
      node.append(bar,area,status,actions)
      if(kind!=='html')refreshTheme.set(node,()=>{if(!closed&&!comparing){clearTimeout(timer);void paint()}})
      node.addEventListener('close',()=>{closed=true;clearTimeout(timer);seq++},{once:true})
      paint()
    },false,'media-'+kind)
  }
  const liveMedia=new WeakMap()
  function progress(node){
    const cache=liveMedia.get(node)||new Map()
    liveMedia.set(node,cache)
    function paint(holder,kind,source,display){
      const key=JSON.stringify([kind,source,display,document.body.classList.contains('dark')])
      if(!cache.has(key)){
        if(cache.size>=32)return
        cache.set(key,draw(kind,source,display).catch(()=>null))
      }
      cache.get(key).then(result=>{
        if(!result||liveMedia.get(node)!==cache||!node.contains(holder))return
        holder.className=display?'media-block':'media-inline'
        holder.replaceChildren(themedImage(result,kind,source,display))
      })
    }
    for(const code of node.querySelectorAll('.code-body pre>code[data-complete]')){
      const lang=code.dataset.language?.toLowerCase()
      const kind=['math','latex','tex'].includes(lang)?'math':lang
      if(kind!=='math'&&kind!=='mermaid')continue
      const block=code.closest('.code-block')
      let slot=block.querySelector('[data-live-preview]')
      const source=code.textContent.trimEnd()
      if(slot?.previewSource===source)continue
      slot?.remove()
      slot=el('span','')
      slot.dataset.livePreview='true'
      slot.previewSource=source
      block.append(slot)
      paint(slot,kind,source,true)
    }
    for(const holder of node.querySelectorAll('span[data-equation]')){
      if(holder.closest('code,pre,a,button'))continue
      const display=holder.dataset.equation==='block',size=display?2:1
      paint(holder,'math',holder.textContent.slice(size,-size),display)
    }
  }
  function render(node){
    liveMedia.delete(node)
    for(const slot of node.querySelectorAll('.code-block > [data-live-preview]'))slot.remove()
    let index=0
    // The final streaming paint precedes history reconciliation. Read identity on click.
    const key=()=>{
      const position=index++
      return ()=>[node.dataset.messageKey||'',position]
    }
    function inline(kind,text,display,holder,open){
      draw(kind,text,display).then(result=>{
        const btn=button(null,'',open)
        btn.className=display?'media-block':'media-inline'
        btn.ariaLabel='编辑'+names[kind]
        btn.append(themedImage(result,kind,text,display))
        if(holder.classList.contains('section-hidden'))btn.classList.add('section-hidden')
        holder.replaceWith(btn)
      }).catch(()=>{}) // Preserve the original source on invalid input.
    }
    for(const pre of node.querySelectorAll('.code-body pre')){
      const lang=pre.querySelector('code')?.dataset.language?.toLowerCase()
      const kind=['math','latex','tex'].includes(lang)?'math':lang
      if(!Object.hasOwn(names,kind))continue
      const block=pre.closest('.code-block'),source=pre.textContent.trimEnd(),id=key()
      const open=()=>editor(id(),kind,source)
      const card=button(kind==='html'?'play':'file-code-2',names[kind]+' · 打开预览',open)
      card.className='media-card'
      block.before(card)
      if(kind!=='html')inline(kind,source,true,card,open)
    }
    for(const holder of node.querySelectorAll('span[data-equation]')){
      if(holder.closest('code,pre,a,button'))continue
      const display=holder.dataset.equation==='block',id=key(),size=display?2:1
      const source=holder.textContent.slice(size,-size)
      inline('math',source,display,holder,()=>editor(id(),'math',source))
    }
  }
  return {render,draw,editor,progress}
})()
