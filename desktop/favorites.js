// Legacy marks stay readable. Each new entry captures a specific version, never a live reference.
const favoritesUI=(()=>{
  const prefix='pi.saved.v1:'
  const field=id=>'marks.'+id
  function read(id){
    try{
      const value=JSON.parse(localStorage.getItem(field(id))||'{}')
      if(value&&typeof value==='object'&&!Array.isArray(value))return value
    }catch{}
    return {}
  }
  function decode(value){
    if(typeof value==='string'&&value.startsWith(prefix))try{
      const m=JSON.parse(value.slice(prefix.length))
      if(typeof m.text==='string'&&Array.isArray(m.tags)&&m.tags.every(s=>typeof s==='string')&&typeof m.note==='string')
        return {...m,fragment:m.fragment===true}
    }catch{}
    return {text:'',tags:value&&value!=='收藏'?[String(value)]:[],note:''}
  }
  const title=value=>value?[...decode(value).tags,decode(value).note].filter(Boolean).join(' · ')||'收藏':''
  const source=k=>k.split('|fragment:')[0]
  function version(id,text){
    let hash=2166136261
    for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619)
    return id+'|v:'+text.length+'-'+(hash>>>0)
  }
  const has=(marks,id)=>Object.keys(marks).some(k=>source(k)===id||k===id.split('|v:')[0])
  function put(owner,k,data,previous){
    const marks=read(owner)
    if(marks[k]!==previous){note('收藏已在另一窗口修改，请重新打开');return false}
    if(data)marks[k]=prefix+JSON.stringify(data)
    else delete marks[k]
    try{localStorage.setItem(field(owner),JSON.stringify(marks))}
    catch{note('本机收藏空间不足，请清理后重试');return false}
    window.dispatchEvent(new Event('pi-marks'))
    return true
  }
  function edit(owner,k,value){
    const data=decode(value),d=insights.dialog('编辑收藏','bookmark-dialog')
    const tags=el('input',''),memo=el('textarea',''),footer=el('footer','')
    tags.placeholder='添加标签，用逗号分隔';tags.maxLength=240;tags.value=data.tags.join('，')
    memo.placeholder='个人备注，不随引用发送';memo.maxLength=2000;memo.value=data.note
    const save=button('check','保存',()=>{
      const labels=[...new Set(tags.value.split(/[,，]/).map(s=>s.trim()).filter(Boolean))]
      if(put(owner,k,{...data,tags:labels,note:memo.value.trim()},value))d.close()
    })
    save.className='primary'
    footer.append(button('bookmark','取消收藏',()=>{if(put(owner,k,null,value))d.close()}),save)
    d.append(tags,memo,footer);d.showModal();tags.focus()
  }
  function save(owner,id,text,fragment=false){
    if(!owner||!id||!text?.trim())return note('请选择可收藏的消息文字')
    const k=fragment?id+'|fragment:'+crypto.randomUUID():id
    const marks=read(owner),old=marks[k]
    if(old)return edit(owner,k,old)
    const legacy=id.split('|v:')[0]
    if(!fragment&&marks[legacy])return edit(owner,legacy,marks[legacy])
    const data={text,tags:[],note:'',fragment,at:Date.now()}
    if(put(owner,k,data,undefined)){
      note(fragment?'已收藏选段':'已收藏消息')
      const value=read(owner)[k]
      by('notice').append(button('pencil','添加标签或备注',()=>edit(owner,k,value)))
    }
  }
  const trail=[]
  let back
  function updateBack(){
    if(!back){
      back=button('arrow-left','',async()=>{
        const prior=trail.at(-1)
        if(!prior||prior.to!==chat.id||opening||submitting)return
        await openChat(prior.saved?prior.id:null,prior.mode,prior.folder,false,true,{navigate:true,assistantId:prior.assistantId})
        if(prior.saved?chat.id!==prior.id:chat.mode!==prior.mode||chat.folder!==prior.folder)return
        prior.id=chat.id
        trail.pop();updateBack()
        requestAnimationFrame(()=>{if(chat.id===prior.id)feed.scrollTop=prior.top})
      })
      back.dataset.tip=back.ariaLabel='返回引用前的会话'
      by('title').before(back)
    }
    back.hidden=trail.at(-1)?.to!==chat?.id
  }
  function locate(k){
    historyPages.ensure(m=>messageIdentity.key(m)===k.split('|v:')[0])
    const attr=k.includes('|v:')?'data-favorite-version':'data-message-key'
    const n=article.querySelector('['+attr+'="'+CSS.escape(k)+'"]')
    if(!n)return note('原消息已不在当前分支，引用或收藏快照仍保留')
    n.scrollIntoView({block:'center'})
    n.classList.add('source-hit');setTimeout(()=>n.classList.remove('source-hit'),1800)
  }
  async function follow(c,k,data,owner){
    const key=source(k)
    if(c.id===chat.id)return locate(key)
    const rows=await call('referenceContext',{id:c.id,key:key.split('|v:')[0]})
    if(owner!==chat.id)return
    return piWorkspace.previewTab('reference:'+c.id+':'+k,c.title,'messages-square',page=>{
      const jump=button('arrow-up-right','前往原消息',async()=>{
        if(chat.id!==owner||opening||submitting)return
        const prior={id:owner,saved:!!chat.title,assistantId:chat.assistantId,top:feed.scrollTop,mode:chat.mode,folder:chat.folder,to:c.id}
        await openChat(c.id,c.mode,info.root,false,true,{navigate:true})
        if(chat.id!==c.id)return
        trail.push(prior)
        if(trail.length>30)trail.shift()
        updateBack();locate(key)
      })
      jump.classList.add('reference-jump')
      page.node.append(el('h4','',c.title),jump)
      const target=rows.find(m=>m.selected)
      if(!target||key.includes('|v:')&&version(key.split('|v:')[0],target.body)!==key){
        page.node.append(el('small','work-muted','当前分支或版本已变化，以下为已保留的快照。'),el('pre','context-copy',data.text))
        return
      }
      for(const m of rows){
        const section=el('section','source-item'+(m.selected?' source-hit':''))
        section.append(el('small','work-muted',(m.role==='user'?'我':'助手')+' · '+new Date(m.time).toLocaleString()),
          el('pre','context-copy',m.body+(m.truncated?'…':'')),copyMessage(m.body,'复制正文'))
        page.node.append(section)
      }
      requestAnimationFrame(()=>page.node.querySelector('.source-hit')?.scrollIntoView({block:'center'}))
    })
  }
  async function panel(node,close){
    const owner=chat.id,selected=new Map()
    const q=el('input','pref-filter'),list=el('section','work-list favorite-list')
    q.placeholder='搜索正文、会话、助手、项目、标签或备注'
    const select=(label)=>formSelect(label,[['',label]],'')
    const mode=select('全部模式'),origin=select('全部会话'),tag=select('全部标签')
    const filters=el('div','favorite-filters')
    const insert=button('quote','引用所选',async()=>{
      if(chat.id!==owner||submitting||!ready||!selected.size)return
      const chats=new Set((await call('chatInventory')).filter(c=>!c.deleted).map(c=>c.id))
      if(!node.isConnected||chat.id!==owner||submitting||!ready||!selected.size)return
      const rows=[...selected.values()]
      if(rows.some(t=>!chats.has(t.owner)||read(t.owner)[t.k]!==t.value)){
        note('收藏已变化，请重新选择');return refresh()
      }
      const text=rows.map(t=>t.data.text.split('\n').map(line=>'> '+line).join('\n')).join('\n\n')
      if(close)close()
      input.setRangeText(text+'\n\n',input.selectionStart,input.selectionStart,'end')
      input.dispatchEvent(new Event('input',{bubbles:true}));personal.keep();input.focus()
      selected.clear();draw()
    })
    filters.append(mode,origin,tag,insert)
    node.append(q,filters,list)
    count()
    let records=[],rev=0
    function count(){
      insert.disabled=!selected.size||chat.id!==owner
      insert.lastChild.textContent=selected.size?'引用所选 · '+selected.size:'引用所选'
    }
    function draw(){
      list.replaceChildren()
      for(const t of records){
        const {c,k,data,value}=t
        if(mode.value&&String(c.mode)!==mode.value||origin.value&&c.id!==origin.value||tag.value&&!data.tags.includes(tag.value))continue
        const originName=c.mode?(c.projectTitle||(c.folder===info.root?'未关联项目':folderName(c.folder))):assistantTitle(c.assistantId)
        if(![c.title,c.folder,originName,data.text,data.note,...data.tags].join(' ').toLowerCase().includes(q.value.trim().toLowerCase()))continue
        const item=el('section','favorite-item')
        const check=el('input','');check.type='checkbox';check.ariaLabel='选择收藏 · '+c.title
        check.disabled=!data.text;check.checked=selected.has(t.key)
        check.onchange=()=>{if(check.checked)selected.set(t.key,t);else selected.delete(t.key);count()}
        const open=button('bookmark',c.title,async()=>{
          if(close)close()
          await follow(c,k,data,owner).catch(fail)
        })
        const bar=el('div','favorite-filters')
        bar.append(check,open,el('small','work-muted',['聊天','查阅','编程'][c.mode]+' · '+originName+(data.fragment?' · 选段':'')))
        if(data.text)bar.append(copyMessage(data.text,'复制收藏'))
        const editButton=button('pencil','',()=>edit(c.id,k,value))
        editButton.ariaLabel='编辑收藏';bar.append(editButton)
        item.append(bar)
        if(data.text){
          const preview=el('details',''),summary=el('summary','',data.text.slice(0,96))
          preview.append(summary,el('pre','',data.text));item.append(preview)
        }
        if(data.tags.length||data.note)item.append(el('small','work-muted',title(value)))
        list.append(item)
      }
      if(!list.childElementCount)list.append(el('p','work-muted','还没有匹配的收藏'))
      count()
    }
    async function refresh(){
      const token=++rev
      const items=await call('chatInventory')
      if(token!==rev)return
      const chats=items.filter(c=>!c.deleted)
      records=chats.flatMap(c=>Object.entries(read(c.id)).map(([k,value])=>({
        c,k,value,owner:c.id,key:c.id+'#'+k,data:decode(value)
      }))).sort((a,b)=>(b.data.at||0)-(a.data.at||0))
      selected.clear()
      const set=(field,options)=>field.setItems(options,options.some(([v])=>v===field.value)?field.value:'')
      set(mode,[['','全部模式'],['0','聊天'],['1','查阅'],['2','编程']])
      const ids=new Set(records.map(t=>t.owner))
      set(origin,[['','全部会话'],...chats.filter(c=>ids.has(c.id)).map(c=>[c.id,c.title])])
      set(tag,[['','全部标签'],...[...new Set(records.flatMap(t=>t.data.tags))].map(v=>[v,v])])
      draw()
    }
    q.oninput=mode.onchange=origin.onchange=tag.onchange=draw
    node.refreshFavorites=()=>refresh().catch(fail)
    await refresh()
  }
  function sync(){
    for(const list of document.querySelectorAll('.favorite-list'))list.parentElement?.refreshFavorites?.()
    if(!chat)return
    const marks=read(chat.id)
    for(const b of article.querySelectorAll('[data-bookmark-key]'))b.ariaPressed=String(has(marks,b.dataset.bookmarkKey))
  }
  window.addEventListener('pi-marks',sync)
  window.addEventListener('storage',e=>{if(e.key?.startsWith('marks.'))sync()})
  return {has,title,save,read,panel,source,version,follow,entered(){if(back)updateBack()}}
})()
