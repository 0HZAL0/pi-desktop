// Searching and reading a snippet never opens a chat or touches its composer.
const chatFinder=(()=>{
  let state,restore,seq=0
  function highlight(node,text,query){
    const pattern=new RegExp(RegExp.escape(query),'giu')
    let start=0
    for(const m of text.matchAll(pattern)){
      node.append(text.slice(start,m.index),el('mark','',m[0]))
      start=m.index+m[0].length
    }
    node.append(text.slice(start))
    return node
  }
  function open(pick=false){
    const previous=pick?null:restore
    restore=null
    const q=by('filter'),list=by('list'),tools=by('finder-tools'),reader=by('finder-reader')
    const mode=formSelect('搜索模式',[['-1','全部模式'],...modes.map((t,i)=>[String(i),t[0]])],String(pick?-1:previous?.args.mode??chat.mode))
    const role=formSelect('发送者',[['','所有发送者'],['user','我'],['assistant','助手']],previous?.args.role||'')
    const owner=formSelect('助手或项目',[['','全部助手和项目'],...previous?.owners||[]],previous?.args.owner||'')
    const tag=formSelect('标签',[['','全部标签'],...(previous?.tags||[]).map(v=>[v,v])],previous?.args.tag||'')
    const start=el('input',''),end=el('input','')
    start.type=end.type='date'
    start.ariaLabel='开始日期';end.ariaLabel='结束日期'
    start.value=previous?.from||'';end.value=previous?.to||''
    const archive=el('input','')
    archive.type='checkbox';archive.checked=previous?.args.archive||false
    const include=el('label','')
    include.append(archive,'包含归档')
    const extra=el('div','finder-extra')
    extra.append(role,tag,start,el('small','','至'),end,include)
    extra.hidden=!previous?.extra
    const more=button('sliders-horizontal','筛选',()=>{
      extra.hidden=!extra.hidden
      more.ariaExpanded=String(!extra.hidden)
    })
    more.ariaExpanded=String(!extra.hidden)
    tools.replaceChildren(mode,owner,more,extra)
    const date=(field,offset=0)=>{
      if(!field.value)return null
      const d=new Date(field.value+'T00:00:00')
      d.setDate(d.getDate()+offset)
      return d.getTime()
    }
    state={reader,previous,pick,origin:chat.id,owner,tag,extra,start,end,owners:previous?.owners||[],request:query=>({
      query,mode:Number(mode.value),owner:owner.value,tag:tag.value,role:role.value,start:date(start),end:date(end,1),archive:archive.checked
    })}
    for(const field of [mode,owner,tag,role,start,end,archive])field.onchange=()=>{
      if(field===mode||field===archive){owner.value='';tag.value=''}
      q.oninput()
    }
    dialog(pick?'引用消息':'搜索会话',results,'搜索标题、正文、助手、项目或路径')
    q.maxLength=500
    modal.addEventListener('close',()=>{
      if(!modal.open){
        ++seq;state=null;tools.replaceChildren();reader.replaceChildren();q.removeAttribute('maxlength')
      }
    },{once:true})
    if(previous){q.value=previous.args.query;q.oninput();q.select()}
  }
  function reset(){
    if(!state)return
    ++seq
    state.reader.replaceChildren()
    state.reader.append(el('p','','选择会话以预览匹配内容'))
  }
  function results(query,list){
    const view=state,args=view.request(query)
    const {reader,owner}=view
    const previous=view.previous
    view.previous=null
    const status=el('p','','正在搜索会话…')
    list.append(status)
    const render=result=>{
      if(!result){status.textContent='无法搜索会话内容';return}
      if(args.start!=null&&args.end!=null&&args.start>=args.end){status.textContent='请检查日期范围';return}
      const rows=result.results
      view.tags=result.tags
      view.tag.setItems([['','全部标签'],...result.tags.map(t=>[t,t])],args.tag)
      view.owners=result.owners
      owner.setItems([['','全部助手和项目'],...result.owners],args.owner)
      if(!rows.length){status.textContent='暂无结果';return}
      status.remove()
      let selected,index=0
      const buttons=new Map()
      async function go(c){
        if(!modal.open||state!==view)return
        const hit=c.matches[c===selected?index:0]
        restore={args,id:c.id,key:hit?.key,scroll:list.scrollTop,owners:view.owners,tags:view.tags,extra:!view.extra.hidden,from:view.start.value,to:view.end.value}
        modal.close()
        if(chat?.id!==c.id||!ready)await openChat(c.id,c.mode,c.folder||info.root,false,true,{navigate:true})
        if(ready&&chat.id===c.id){
          if(hit)locateMessage(query,hit)
          else CSS.highlights.delete('search-hit')
        }
      }
      async function show(c,i=0){
        if(state!==view||!modal.open)return
        const same=selected===c
        if(selected)buttons.get(selected).removeAttribute('aria-current')
        selected=c;index=Math.max(0,i)
        const b=buttons.get(c)
        b.ariaCurrent='true'
        const hit=c.matches[index]
        const token=++seq
        let body=reader.querySelector('.finder-content')
        if(same&&body){
          body.replaceChildren()
          const nav=reader.querySelector('.finder-nav')
          if(nav){
            nav.firstChild.textContent=(index+1)+' / '+c.matches.length+' 条匹配'
            nav.children[1].disabled=index===0
            nav.children[2].disabled=index===c.matches.length-1
            nav.querySelectorAll('details button').forEach((item,n)=>item.ariaCurrent=String(n===index))
          }
        }else{
        const head=el('div','finder-heading')
        head.append(el('strong','',c.title),button('arrow-up-right',hit?'前往原消息':'打开会话',()=>go(c)))
        const detail=el('small','',modes[c.mode][0]+' · '+c.label+(c.archived?' · 已归档':''))
        body=el('section','finder-content')
        reader.replaceChildren(head,detail)
        if(c.branch.length)reader.append(el('small','','分支 · '+[...c.branch,c.title].join(' › ')))
        if(c.matches.length){
          const nav=el('div','finder-nav')
          const prev=button('chevron-up','',()=>show(c,index-1))
          const next=button('chevron-down','',()=>show(c,index+1))
          prev.ariaLabel='上一条匹配';next.ariaLabel='下一条匹配'
          prev.disabled=index===0;next.disabled=index===c.matches.length-1
          nav.append(el('small','',(index+1)+' / '+c.matches.length+' 条匹配'),prev,next)
          if(c.matches.length>1){
            const all=el('details','')
            all.append(el('summary','','展开全部匹配'))
            all.ontoggle=()=>{
              if(!all.open||all.children.length>1)return
              c.matches.forEach((entry,n)=>{
                const item=button(null,'',()=>show(c,n))
                item.append(highlight(el('span',''),entry.snippet,query))
                item.ariaCurrent=String(n===index)
                item.ondblclick=()=>{index=n;go(c)}
                item.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();index=n;go(c)}}
                all.append(item)
              })
            }
            nav.append(all)
          }
          reader.append(nav)
        }
        reader.append(body)
        }
        try{
          const context=await call('findChats',{...args,context:c.id,key:hit?.key||c.first})
          if(seq!==token||!modal.open||view!==state)return
          const snapshot=view.pick&&context.length?await call('referenceContext',{id:c.id,key:context.find(t=>t.matched)?.key||context[0].key}):[]
          if(seq!==token||!modal.open||view!==state)return
          if(!context.length)body.append(el('p','','没有可预览的正文'))
          for(const item of context){
            const block=el('div',item.matched?'finder-match':'')
            block.append(el('small','',(item.role==='user'?'我':'助手')+(item.at?' · '+new Date(item.at).toLocaleString():'')),
              highlight(el('p',''),item.text,query))
            const target=snapshot.find(t=>t.key===item.key)
            if(view.pick&&target?.body){
              const paragraph=block.querySelector('p')
              paragraph.replaceChildren()
              highlight(paragraph,target.body,query)
              if(target.truncated)block.append(el('small','','正文较长，仅预览前 32,000 字符。请选择片段引用。'))
              const use=button('quote','引用这条消息',async()=>{
                use.disabled=true
                try{
                  if(seq!==token||!modal.open||view!==state||view.origin!==chat.id)return
                  const selection=getSelection()
                  const part=selection&&paragraph.contains(selection.anchorNode)&&paragraph.contains(selection.focusNode)?selection.toString():''
                  if(target.truncated&&!part.trim()){
                    use.textContent='请先选取片段'
                    return
                  }
                  const key=favoritesUI.version(item.key,target.body)
                  const added=await attachmentUI.quoteMessage(c,key,part.trim()?part:target.body,target.role)
                  if(use.isConnected)use.textContent=added?.length?'已加入草稿':'未添加或已引用'
                }catch(e){use.textContent=providerError(e)}
                finally{use.disabled=false}
              })
              use.onmousedown=e=>e.preventDefault()
              block.append(use)
            }
            body.append(block)
          }
          const target=body.querySelector('.finder-match mark')||body.querySelector('.finder-match')
          if(target)body.scrollTop+=target.getBoundingClientRect().top-body.getBoundingClientRect().top-50
        }catch{if(seq===token)body.textContent='预览失败，请重新搜索'}
      }
      for(const c of rows){
        const row=el('div','row')
        const b=button(modes[c.mode][1],'',()=>show(c,c===selected?index:0))
        const activate=async()=>{
          if(!view.pick)return go(c)
          if(selected!==c)await show(c)
          if(state===view&&selected===c)reader.querySelector('.finder-match button')?.focus()
        }
        b.ondblclick=activate
        b.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();void activate()}}
        b.openResult=activate
        const title=highlight(el('span',''),c.title,query)
        const detail=[modes[c.mode][0],c.label,c.folder,...(c.tags||[]).map(t=>'#'+t),c.archived?'已归档':''].filter(Boolean).join(' · ')
        title.append(highlight(el('em',''),detail,query))
        if(c.matches.length)title.append(highlight(el('div','search-snippet'),c.matches[0].snippet,query))
        b.append(title);row.append(b);list.append(row);buttons.set(c,b)
      }
      const c=rows.find(t=>t.id===previous?.id)||rows[0]
      show(c,c.matches.findIndex(t=>t.key===previous?.key))
      if(previous)list.scrollTop=previous.scroll
    }
    render.request=args
    return render
  }
  return {open,reset}
})()
