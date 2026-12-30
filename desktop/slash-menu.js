const slashMenu=(()=>{
  const menu=el('div','skill-menu'),list=el('div','slash-options'),hint=el('div','slash-keys'),tray=by('slash-tags')
  menu.popover='auto'
  list.id='slash-options'
  list.role='listbox'
  list.ariaLabel='指令和技能'
  for(const field of [plainInput,refInput]){
    field.setAttribute('aria-autocomplete','list')
    field.setAttribute('aria-controls',list.id)
  }
  hint.role='group'
  hint.ariaLabel='指令快捷键'
  menu.append(list,hint)
  document.body.append(menu)
  const visible=()=>menu.matches(':popover-open')
  const read=key=>{try{const data=JSON.parse(localStorage.getItem(key));return Array.isArray(data)?data:[]}catch{return []}}
  const identity=t=>t.skill?'skill:'+t.skill:t.custom?'custom:'+t.id:t.id
  const recent=()=>read('slash.recent')
  const custom=()=>templates().filter(t=>allowed(t,chat.mode)).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)).map(({id,body})=>slashRules.index({
    id,name:id,body,custom:true,group:'自定义',glyph:'square-pen',desc:body.slice(0,80)
  }))
  function remember(item){
    const key=identity(item)
    try{localStorage.setItem('slash.recent',JSON.stringify([key,...recent().filter(k=>k!==key)].slice(0,3)))}catch{}
  }
  let session,items=[],index=-1,composition,tags=[],replacing=false
  const mode=()=>tags.find(t=>t.prompt)?.id
  const active=()=>session&&session.owner===chat&&ready&&!submitting
  function reset(){
    input.removeAttribute('aria-activedescendant')
    session=null;items=[];index=-1
  }
  function close(){
    if(visible())menu.hidePopover()
    reset()
  }
  menu.onbeforetoggle=e=>{if(e.newState==='closed')reset()}
  menu.onmousedown=e=>e.preventDefault()
  onComposer('blur',()=>{if(!replacing)close()})
  function repaint(){
    tray.replaceChildren()
    function chip(name,glyph,remove,detail){
      const b=button(glyph,name,remove)
      b.ariaLabel='移除'+name
      b.dataset.tip=detail||b.ariaLabel
      b.append(icon('x'));tray.append(b)
    }
    if(chat?.goal)chip('目标 · '+chat.goal,'target',()=>setGoal(''),chat.goal)
    for(const t of tags)chip(t.name,t.glyph,()=>{
      tags=tags.filter(a=>a!==t);repaint();personal.keep();input.focus()
    },t.desc)
    tray.hidden=!tray.childElementCount
    if(chat)updatePlaceholder()
    update()
  }
  async function setGoal(text){
    const owner=chat
    try{
      const goal=await call('setGoal',{id:chat.id,text})
      if(chat!==owner)return
      chat.goal=goal
      if(text){input.value='';tags=tags.filter(t=>!t.prompt)}
      repaint();personal.keep();input.focus()
    }catch(e){fail(e)}
  }
  function replace(s,value){
    replacing=true
    try{
      if(composition){
        // End Chromium's composition before editing. The IME may commit or cancel on blur.
        const {before,after}=composition
        composition=null;input.blur()
        input.value=before+after
        s.token.end=before.length
      }
      input.setRangeText(value,s.token.start,s.token.end,'end')
      input.focus({preventScroll:true})
      input.dispatchEvent(new Event('input'))
    }finally{replacing=false}
  }
  function attach(s,t){
    close();remember(t)
    if(t.prompt)tags=tags.filter(a=>!a.prompt)
    if(!tags.some(a=>identity(a)===identity(t)))tags.push(t)
    replace(s,'');repaint();personal.keep()
  }
  const scopeNames=['聊天','查阅','编程']
  function templates(){
    return read('slash.custom').filter(t=>typeof t?.body==='string'&&typeof t.id==='string')
  }
  const allowed=(t,mode)=>t.scope==null||t.scope===mode
  function bindKey(t,value){
    const all=templates(),entry=all.find(x=>x.id===t.id&&x.scope===t.scope)
    if(!entry||entry.shortcut!==t.shortcut)throw Error('模板已变化，请重新打开设置')
    if(value){
      const name=preferencesUI.occupied('Ctrl+Shift+'+value)
      if(name)throw Error('已用于'+name)
      const other=all.find(x=>x!==entry&&x.shortcut===value&&(x.scope==null||entry.scope==null||x.scope===entry.scope))
      if(other)throw Error('已用于模板 /'+other.id+'（'+(other.scope==null?'全部模式':modes[other.scope][0])+'）')
    }
    entry.shortcut=value
    localStorage.setItem('slash.custom',JSON.stringify(all))
    t.shortcut=value
    refreshPins()
  }
  function fill(t,s,selected=''){
    const before=input.value,fields=new Map()
    const pattern=/\{\{([^{}|\n]{1,64})(?:\|([^{}\n]*))?\}\}/g
    for(const [,raw,opts] of t.body.matchAll(pattern)){
      const k=raw.trim()
      if(!k||fields.has(k))continue
      const choices=opts?.split('|')||[]
      const node=k==='选中内容'&&selected?studio.field(k,selected,'area'):choices.length>1?
        formSelect(k,choices.map(v=>[v,v]),choices[0]):studio.field(k,choices[0]||'')
      fields.set(k,node)
    }
    function insert(){
      if(submitting||opening||input.readOnly||!ready)return note('请等待当前操作完成后再插入模板')
      if(chat!==s.owner||input.value!==before)return note('会话或草稿已变化，请重新选择模板')
      const text=t.body.replace(pattern,(raw,k)=>fields.get(k.trim())?.value??raw)
      if(text.length>1000000)return note('模板展开后过长，请缩短内容')
      replace(s,text);personal.keep()
    }
    if(!fields.size||selected&&fields.size===1&&fields.has('选中内容'))return insert()
    const d=insights.dialog('填写模板 · /'+t.id,'usage-dialog slash-dialog')
    for(const [k,n] of fields)d.append(el('span','',k),n)
    const use=button('arrow-down-to-line','插入草稿',()=>{
      const missing=[...fields.values()].find(n=>!n.value.trim())
      if(missing)return missing.focus()
      d.close();insert()
    })
    use.className='primary';d.append(use);d.showModal()
    fields.values().next().value.focus()
  }
  function draftTarget(){
    return {owner:chat,token:{start:input.selectionStart,end:input.selectionEnd},skills:[]}
  }
  function library(scope=chat.mode,selected='',back){
    editCustom(draftTarget(),scope,selected,false,back)
  }
  function refreshPins(){
    document.querySelectorAll('#tools .template-pin').forEach(n=>n.remove())
    if(!chat)return
    const pins=templates().filter(t=>allowed(t,chat.mode)&&t.tools?.includes(chat.mode))
    if(!pins.length)return
    const b=button('scroll-text','',()=>{
      if(submitting||opening||input.readOnly||!ready)return
      const d=insights.dialog('常用模板','usage-dialog slash-dialog')
      for(const t of pins)d.append(button('scroll-text','/'+t.id,()=>{d.close();fill(t,draftTarget())}))
      d.showModal()
    })
    b.className='template-pin';b.ariaLabel=b.dataset.tip='常用模板'
    by('studio').after(b)
  }
  window.addEventListener('storage',e=>{if(e.key==='slash.custom')refreshPins()})
  window.addEventListener('keydown',e=>{
    if(!e.ctrlKey||!e.shiftKey||e.altKey||e.metaKey||e.isComposing||e.repeat||!ready||submitting||opening||input.readOnly||document.querySelector('dialog[open]'))return
    const key=e.code.match(/^Digit([1-9])$/)?.[1]
    const t=key&&templates().find(t=>t.shortcut===key&&allowed(t,chat.mode))
    if(t){e.preventDefault();e.stopImmediatePropagation();close();fill(t,draftTarget())}
  },true)
  function editCustom(s,mode=chat.mode,selected='',slash=true,back){
    const d=insights.dialog('提示词模板与自定义指令','usage-dialog slash-dialog template-library',back)
    const name=studio.field('指令名称，例如 summary'),category=studio.field('分类')
    const body=studio.field('提示词','','area'),error=el('small','provider-status'),saved=el('section','slash-saved')
    const scope=formSelect('适用范围',[['','通用'],...scopeNames.map((v,i)=>[String(i),v])],'')
    const shortcut=formSelect('快捷键',[['','不设快捷键'],...Array.from({length:9},(_,i)=>[String(i+1),'Ctrl + Shift + '+(i+1)])],'')
    const search=studio.field('搜索名称、分类或内容')
    const all=templates()
    let original=localStorage.getItem('slash.custom'),editing,pinned=false,tools=[]
    name.maxLength=32;body.maxLength=4000;category.maxLength=32
    const pin=providerSwitch('置顶',false,on=>{pinned=on;pin.ariaChecked=String(on)})
    const tool=providerSwitch('固定到'+scopeNames[mode]+'输入栏',false,on=>{
      tools=on?[...new Set([...tools,mode])]:tools.filter(i=>i!==mode);tool.ariaChecked=String(on)
    })
    function persist(next){
      if(original!==localStorage.getItem('slash.custom')){error.textContent='模板已在其他窗口更新，请重新打开。';return false}
      try{localStorage.setItem('slash.custom',JSON.stringify(next))}
      catch{error.textContent='无法保存，请检查本地存储空间。';return false}
      original=localStorage.getItem('slash.custom')
      all.splice(0,all.length,...next);refreshPins();draw();return true
    }
    function load(t,copy=false){
      editing=copy?null:t
      name.value=t?t.id+(copy?'-copy':''):''
      category.value=t?.category||'';body.value=t?.body||''
      scope.value=copy?String(mode):String(t?.scope??'')
      shortcut.value=copy?'':t?.shortcut||''
      pinned=!copy&&!!t?.pinned;tools=copy?[]:[...(t?.tools||[])]
      pin.ariaChecked=String(pinned);tool.ariaChecked=String(tools.includes(mode))
      error.textContent='';name.focus()
    }
    function submit(tryIt){
      const id=name.value.trim().replace(/^[/／]/,'').toLowerCase(),text=body.value.trim()
      const range=scope.value===''?null:Number(scope.value)
      const others=all.filter(t=>t!==editing)
      const overlaps=t=>range===null||allowed(t,range)
      if(!/^[\p{L}\p{N}_-]+$/u.test(id)||id.length>32||!text||others.some(t=>t.id===id&&overlaps(t))||
        [...slashRules.commands,...s.skills].some(t=>t.primary.includes(id))){
        error.textContent='请填写未占用的指令名和提示词，名称中不能有空格。';return
      }
      const assigned=shortcut.value&&preferencesUI.occupied('Ctrl+Shift+'+shortcut.value)
      if(assigned){error.textContent='快捷键已用于'+assigned;return}
      if(shortcut.value&&others.some(t=>t.shortcut===shortcut.value&&overlaps(t))){
        error.textContent='快捷键已被其他模板占用。';return
      }
      const next={id,body:text,category:category.value.trim(),scope:range,pinned,shortcut:shortcut.value,tools:tools.filter(i=>range===null||range===i)}
      if(!persist(editing?all.map(t=>t===editing?next:t):[...all,next]))return
      if(!tryIt||!allowed(next,chat.mode)){load(null);return}
      d.close()
      if(chat!==s.owner)return
      if(slash){replace(s,'/'+id);refresh()}
      else fill(next,s,selected)
    }
    function draw(){
      saved.replaceChildren()
      const rows=all.filter(t=>allowed(t,mode)&&[t.id,t.category,t.body].join(' ').toLowerCase().includes(search.value.trim().toLowerCase()))
        .sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned))
      for(const [i,t] of rows.entries()){
        const use=button(t.pinned?'pin':'scroll-text','/'+t.id,()=>{
          d.close();if(modal.open)modal.close();fill(t,s,selected)
        })
        use.disabled=!allowed(t,chat.mode)
        use.lastChild.append(el('em','',[scopeNames[t.scope]||'通用',t.category].filter(Boolean).join(' · ')))
        const row=el('div','meter-line')
        row.append(use)
        function control(icon,title,fn){
          const b=button(icon,'',fn)
          b.ariaLabel=b.dataset.tip=title+' /'+t.id;row.append(b);return b
        }
        for(const dir of [-1,1]){
          const neighbor=rows[i+dir]
          control(dir<0?'arrow-up':'arrow-down',dir<0?'上移':'下移',()=>{
            const list=all.slice(),a=list.indexOf(t),b=list.indexOf(neighbor)
            list[a]=neighbor;list[b]=t;persist(list)
          }).disabled=!neighbor||!!neighbor.pinned!==!!t.pinned
        }
        control('pencil','编辑',()=>load(t))
        control('copy','复制',()=>load(t,true))
        const remove=control('trash-2','删除',()=>confirmAction(remove,'delete','删除模板',()=>{
          if(persist(all.filter(a=>a!==t))&&editing===t)load(null)
        }))
        saved.append(row)
      }
    }
    const save=button('plus',slash?'保存并试用':'保存',()=>submit(slash))
    save.className='primary'
    search.oninput=draw
    name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();body.focus()}}
    d.append(studio.row(name,scope),studio.row(category,shortcut),body,
      el('small','','变量示例  {{选中内容}}  {{字数|300}}  {{风格|简洁|详细}}'),pin,tool,error,
      studio.row(button('plus','清空新建',()=>load(null)),save),search,saved)
    draw();d.showModal();(selected?search:name).focus()
  }
  function finish(s,t,run){
    if(!active()||session!==s||!slashActions.available(t.id))return close()
    close();remember(t);replace(s,'')
    if(run)Promise.resolve(run()).catch(fail)
  }
  function open(t){
    if(!active())return close()
    const s=session
    if(t.skill||t.prompt)return attach(s,t)
    if(t.custom){close();remember(t);return fill(t,s)}
    if(!slashActions.available(t.id))return close()
    if(t.id==='custom'){
      close();remember(t)
      if(composition){replace(s,'/custom');s.token.end=s.token.start+7}
      return editCustom(s)
    }
    const run=slashActions.immediate[t.id]
    if(run)return finish(s,t,run)
    const page={t,previous:index,scroll:list.scrollTop}
    s.stack.push(page)
    const rows=slashActions.page(t.id,open,action=>finish(s,t,action),back)
    if(!rows.then){page.rows=rows;return draw()}
    draw()
    rows.then(data=>{
      page.rows=data
      if(active()&&session===s&&s.stack.at(-1)===page)draw(0,0,true)
    }).catch(e=>{if(session===s&&s.stack.at(-1)===page){close();fail(e)}})
  }
  function back(){
    if(!active()||!session.stack.length)return close()
    const page=session.stack.pop()
    draw(page.previous,page.scroll)
  }
  function select(i,scroll=true){
    if(items[index])items[index].row.ariaSelected='false'
    index=i
    if(!items[i])return input.removeAttribute('aria-activedescendant')
    const row=items[i].row
    row.ariaSelected='true'
    input.setAttribute('aria-activedescendant',row.id)
    if(scroll){
      if(i===0)list.scrollTop=0
      row.scrollIntoView({block:'nearest'})
    }
  }
  function pick(i){
    const t=items[i]?.item
    if(!t||!active())return
    if(t.run)t.run()
    else open(t)
  }
  function render(t){
    if(t.stat){
      const line=el('div','meter-line')
      line.append(el('span','',t.stat),el('strong','',t.desc))
      list.append(line);return
    }
    const i=items.length,row=button(t.glyph||'circle',t.name,()=>pick(i))
    row.role='option';row.tabIndex=-1;row.id='slash-option-'+i
    row.ariaSelected='false'
    if(t.id){
      row.dataset.command=t.id
      if(t.custom)row.querySelector('span').textContent='/'+t.id
      if(t.id!==t.name)row.append(el('em','', '/'+t.id))
    }
    row.append(el('span','slash-desc',t.desc))
    if(t.checked||t.next)row.append(icon(t.checked?'check':'chevron-right'))
    row.onpointermove=()=>{if(active()&&index!==i){session.moved=true;select(i,false)}}
    if(session.filled===identity(t))row.classList.add('filled')
    items.push({item:t,row});list.append(row)
  }
  function draw(preferred=0,scroll=0,loaded=false){
    const s=session,page=s.stack.at(-1)
    const finish=loaded&&visible()?motion.measure(menu):null
    if(!finish)motion.cancel(menu)
    items=[];index=-1;list.replaceChildren()
    function group(label,rows){
      if(!rows.length)return
      list.append(el('div','slash-group',label));rows.forEach(render)
    }
    if(page){
      const backButton=button('arrow-left',page.t.name,back)
      backButton.className='slash-back';backButton.ariaLabel='返回上一级';backButton.tabIndex=-1
      list.append(backButton)
      if(page.rows)page.rows.forEach(render)
      else list.append(el('div','slash-empty','正在读取…'))
    }else{
      const rows=all(s),q=s.token.q
      if(q){
        const matches=slashRules.rank(rows,q)
        group('匹配结果 · '+matches.length,matches)
        if(!matches.length)list.append(el('div','slash-empty',s.loading?'正在查找技能…':'未找到匹配的指令或技能'))
      }else{
        const last=recent().map(id=>rows.find(t=>identity(t)===id)).filter(Boolean)
        group('最近使用',last)
        for(const [name,part] of Map.groupBy(rows.filter(t=>!last.includes(t)),t=>t.group))group(name,part)
      }
    }
    drawKeys(page)
    if(!visible())menu.showPopover()
    list.scrollTop=scroll
    select(Math.min(preferred,items.length-1),!scroll)
    finish?.()
  }
  const all=s=>[...slashActions.commands(),...s.skills,...s.custom]
  function show(token){
    if(!token||!ready||submitting||!chat?.id)return close()
    if(active()){
      session.stack=[];session.argument=null;session.filled=null;session.token=token;session.moved=false
      return draw()
    }
    const s=session={owner:chat,token,stack:[],custom:custom(),skills:[],loading:true}
    call('resources',{op:'slashCatalog',id:chat.id}).then(skills=>{
      if(session!==s||!active())return
      s.loading=false;s.skills=skills.map(slashRules.skill)
      if(s.stack.length||s.filled)return
      if(s.argument&&!composition)return argument(s,s.argument)
      draw(s.moved?index:0,s.moved?list.scrollTop:0,true)
    }).catch(e=>{if(session===s){close();fail(e)}})
    draw()
  }
  function argument(s,token){
    const item=all(s).find(t=>t.primary.includes(token.q))
    s.token=token
    if(item?.prompt||item?.skill)return attach(s,item)
    if(item?.custom){close();remember(item);return replace(s,item.body+' ')}
    if(!item&&s.loading){s.argument=token;return}
    if(token.start>0)return show(slashRules.token(input.value.slice(0,input.selectionStart)))
    close()
  }
  function refresh(){
    if(replacing||composition||!ready||submitting||input.closest('#draft-dialog'))return
    if(input.selectionStart!==input.selectionEnd)return close()
    const before=input.value.slice(0,input.selectionStart)
    // A pasted "/btw question" and a space just typed after an inline command
    // both consume only the command and its separator.
    const prefix=before.match(/^[/／][^\s/／\\]+ +/u)
    const end=prefix?.[0].length??(before.endsWith(' ')?before.length:0)
    const arg=end&&slashRules.token(before.slice(0,end).trimEnd())
    if(arg){
      arg.end=end
      if(!active())show(arg)
      if(active())return argument(session,arg)
    }
    show(slashRules.token(before))
  }
  // Windows IMEs may deliver Process/229, a new preedit string, or both for
  // one physical key. Wait through the composition update and count it once.
  const trailingKeys=text=>text.match(/[+＋=＝\-−－]+$/u)?.[0]||''
  function queueMove(c){
    if(c.timer)return
    c.timer=setTimeout(()=>{
      c.timer=null
      if(composition===c)finishMove(c)
    },0)
  }
  function finishMove(c){
    const suffix=trailingKeys(c.text),keys=suffix.length>=c.keys.length?suffix:c.keys
    if(!keys||!active()||!visible()||document.activeElement!==input||!items.length)return false
    const prefix=c.before+c.text.slice(0,c.text.length-suffix.length)
    const s=session
    // Commit just the original search spelling. Ending the composition prevents
    // the native candidate window from inserting the same signs again on Tab.
    replace(s,prefix.slice(s.token.start))
    s.token.end=prefix.length
    drawKeys(s.stack.at(-1))
    for(const k of keys)perform(/[-−－]/u.test(k)?'next':'prev')
    return true
  }
  function preview(text){
    const c=composition
    if(!c)return
    c.text=text
    const suffix=trailingKeys(text)
    const query=text.slice(0,text.length-suffix.length).replace(/\s/g,'')
    const token=slashRules.token(c.before+query)
    if(!token){c.shown=null;return close()}
    token.end=c.before.length+text.length
    if(c.shown!==token.q){c.shown=token.q;show(token)}
    if(suffix)queueMove(c)
  }
  onComposer('compositionstart',()=>{
    composition={before:input.value.slice(0,input.selectionStart),after:input.value.slice(input.selectionEnd),text:'',keys:''}
  })
  onComposer('compositionupdate',e=>preview(e.data||''))
  onComposer('compositionend',e=>{
    if(!composition)return
    if(e.data&&e.data!==composition.text)preview(e.data)
    if(finishMove(composition))return
    composition=null;refresh()
  })
  onComposer('input',e=>{
    if(composition)return preview(input.value.slice(composition.before.length,input.value.length-composition.after.length))
    if(!e.isComposing)refresh()
  })
  onComposer('click',refresh)
  onComposer('keyup',e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key))refresh()})
  function drawKeys(page){
    hint.replaceChildren()
    if(composition){
      hint.append(el('span','','拼音输入中 · + 上一项　− 下一项　可直接点击指令'))
      return
    }
    function control(action,keys,label){
      const b=button(null,'',()=>perform(action))
      b.tabIndex=-1
      b.dataset.action=action
      b.ariaLabel=keys.join(' 或 ')+'，'+label
      for(const key of keys)b.append(el('kbd',key.length===1?'symbol':'',key))
      b.append(el('span',keys.length>1?'move-label':'key-label',label))
      hint.append(b)
    }
    if(items.length){
      control('prev',['+','PgUp'],'上一项')
      control('next',['−','PgDn'],'下一项')
      if(!page)control('fill',['Tab'],'填充')
      control('pick',['Enter'],'确认')
    }
    control('back',['Esc'],page?'返回':'关闭')
  }
  function perform(action){
    if(!active()||composition)return
    const control=hint.querySelector('[data-action="'+action+'"]')
    if(!control)return
    clearTimeout(control.fade)
    control.classList.add('hit')
    control.fade=setTimeout(()=>control.classList.remove('hit'),170)
    if(action==='back')return back()
    if(action==='pick')return pick(index)
    if(action==='fill'){
      const item=items[index]?.item
      if(!item?.id||session.stack.length)return
      // Only advance the replacement range. Keep the source query and its rendered rows.
      const value='/'+item.id
      replace(session,value)
      session.token.end=session.token.start+value.length
      session.filled=identity(item)
      session.argument=null
      list.querySelector('.filled')?.classList.remove('filled')
      items[index].row.classList.add('filled')
      return
    }
    session.moved=true
    select((index+(action==='prev'?-1:1)+items.length)%items.length)
  }
  function key(e){
    const ime=!!composition||e.isComposing||e.keyCode===229
    if(!visible()||document.activeElement!==input)return ime
    // Bypass composer send as well, leaving modified shortcuts to the window.
    if(e.altKey||e.metaKey||e.ctrlKey)return true
    const k=ime&&(!e.key||e.key==='Process'||e.key==='Unidentified')?
      ({Equal:'+',Minus:'-',NumpadAdd:'+',NumpadSubtract:'-'})[e.code]:e.key
    if(ime){
      if(!k||k.length!==1||!trailingKeys(k)||!items.length||!active())return true
      if(e.shiftKey&&!/[+＋=＝]/u.test(k))return true
      e.preventDefault();e.stopPropagation()
      if(composition){
        composition.keys+=k
        queueMove(composition)
      }else perform(/[-−－]/u.test(k)?'next':'prev')
      return true
    }
    if(e.shiftKey&&k!=='+'&&k!=='=')return false
    const prev=['ArrowUp','PageUp','+','='].includes(k)||e.code==='NumpadAdd'
    const next=['ArrowDown','PageDown','-','−'].includes(k)||e.code==='NumpadSubtract'
    const action=prev?'prev':next?'next':k==='Tab'?'fill':k==='Enter'?'pick':k==='Escape'?'back':null
    if(!action)return false
    e.preventDefault();e.stopPropagation()
    if(prev||next||!e.repeat)perform(action)
    return true
  }
  function guardSend(){
    if(composition||visible())return true
    const start=input.value.match(/^[/／][^\s]*/u)?.[0]
    const token=slashRules.token(input.value.slice(0,input.selectionStart))||(start&&slashRules.token(start))
    if(!token)return false
    input.focus();show(token)
    return true
  }
  return {key,templates,bindKey,close,guardSend,mode,setGoal,library,refreshPins,
    get composing(){return !!composition},
    get tags(){return [...tags]},
    restore(next=[]){tags=[...next];repaint()},
    get placeholder(){return slashActions.prompts[mode()]},
    get optional(){return ['init','review'].includes(mode())}}
})()
