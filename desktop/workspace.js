// Reuse live browser tabs. A blank manual tab hosts one local tool at a time.
window.piWorkspace=(()=>{
const body=document.body,desk=by('pi-browser'),head=desk.querySelector('.wb-top')
const toggleWork=by('web-toggle')
const layout=()=>window.piBrowserLayout?.()
const box=(cls,...children)=>{const n=el('div',cls);n.append(...children);return n}
const action=(glyph,label,fn)=>{
  const b=button(glyph,'',fn)
  b.dataset.tip=b.ariaLabel=label
  return b
}
const meta={tasks:['list-checks','运行中心'],diff:['file-diff','文件差异'],sources:['book-open','来源'],context:['chart-pie','上下文']}
let records=[],diffTarget=null,summarySeq=0,web={},selected=null
const openWeb=(op,args={})=>{
 if(op==='show')window.piFoldBrowser(false)
 return call('browser',{op,...args})
}
const pagesByOwner=new Map(),sideChats=new Map(),filters=new Map()
const panel=el('section','local-tools')
panel.hidden=true;desk.append(panel)
const {launches}=modeSettings
const launcher=kind=>modeSettings.launcher(kind,chat?.mode,projectViews.available())
let tabPages=new Map()
const blank=t=>t?.manual&&!t.owner&&!t.url&&!t.busy
let sourceAnchor
function showSource(a){
 sourceAnchor=a
 setOverview('sources')
 sourceAnchor=null
}
const sources=()=>historyPages.sources()
const activity=()=>navigation.state.tasks.length||web.tabs?.some(t=>t.running||t.attention)
const summaryPolicy=()=>localStorage.getItem('pi.summary.fixed')==='1'
const overview=el('section',''),ovHead=box('ov-heading'),ovContent=box('ov-scroll'),ovBack=action('arrow-left','返回会话摘要',()=>setOverview(summaryMode()))
const ovTitle=el('strong','','会话摘要')
const ovButton=action('list-checks','会话摘要',()=>setOverview(overview.hidden?summaryMode():''))
const ovPin=action('pin','固定摘要',()=>{keepDock=!keepDock;localStorage.setItem('pi.summary.fixed',keepDock?'1':'0');setOverview(summaryMode())})
ovPin.id='summary-pin'
const ovClose=action('x','关闭摘要',()=>setOverview(''))
const ovSide=action('panel-right-open','切换到工作面板',()=>{setOverview('');if(desk.hidden)toggleWork.click()})
const ovResize=box('wb-divider')
const summaryMode=()=>keepDock?'dock':'float'
let overviewMode='',keepDock=summaryPolicy(),ovWidth=Math.max(300,Math.min(580,Number(localStorage.piSummaryWidth)||384)),detailWidth=660,lastScope='',detailPage=null
const collapsedGroups=new Map()
overview.id='overview';overview.hidden=true;overview.ariaLabel='会话摘要'
ovButton.id='summary-toggle';ovButton.setAttribute('aria-controls','overview')
ovResize.tabIndex=0;ovResize.role='separator';ovResize.ariaLabel='调整详情宽度，双击恢复默认'
ovSide.id='summary-switch'
overview.append(ovHead,ovContent);body.append(overview)
function updateOverviewButton(){
 const dock=!overview.hidden&&overviewMode!=='float'
 const parent=dock?ovHead:by('run-actions')
 const neighbor=dock?ovSide:toggleWork
 if(ovButton.parentElement!==parent||ovButton.nextSibling!==neighbor)parent.insertBefore(ovButton,neighbor)
 ovButton.ariaPressed=String(!overview.hidden)
 ovButton.classList.toggle('has-activity',!!activity())
}
function sizeOverview(){
 if(overview.hidden)return
 const float=overviewMode==='float'
 const available=innerWidth-(body.classList.contains('collapsed')?0:$('aside').offsetWidth)
 const layoutMode=body.dataset.layout
 const cover=!float&&(available<700||layoutMode==='chat'&&available<1050||layoutMode==='auto'&&innerWidth<860)
 overview.classList.toggle('ov-cover',cover)

 const w=float?Math.min(340,innerWidth-24):cover?innerWidth:Math.min(detailPage?detailWidth:ovWidth,available-364)
 overview.style.width=w+'px'
 if(float){
 const r=ovButton.getBoundingClientRect()
 overview.style.right=Math.max(12,Math.min(innerWidth-w-12,innerWidth-r.right-36))+'px'
 overview.style.top=Math.max(8,r.bottom+8)+'px'
 }else{overview.style.right='';overview.style.top=''}
}
function resetOverviewWidth(w){
 const available=innerWidth-(body.classList.contains('collapsed')?0:$('aside').offsetWidth)-364
 if(detailPage){
   detailWidth=w?Math.max(340,Math.min(available,w)):660
   const key='pi.workspace.width.overview.'+overviewMode
   if(w)localStorage.setItem(key,String(detailWidth))
   else localStorage.removeItem(key)
 }
 else {ovWidth=w?Math.max(300,Math.min(available,580,w)):384;localStorage.piSummaryWidth=String(ovWidth)}
 sizeOverview()
}
ovResize.onpointerdown=e=>{if(e.button===0)ovResize.setPointerCapture(e.pointerId)}
ovResize.onpointermove=e=>{if(ovResize.hasPointerCapture(e.pointerId)&&e.buttons===1)resetOverviewWidth(innerWidth-e.clientX)}
ovResize.ondblclick=()=>resetOverviewWidth(0)
ovResize.onkeydown=e=>{if(e.key==='Home')resetOverviewWidth(0);else if(['ArrowLeft','ArrowRight'].includes(e.key))resetOverviewWidth(overview.offsetWidth+(e.key==='ArrowLeft'?24:-24))}
// Follow the existing split/overlay breakpoints. Only crossing a boundary changes the layout,
// so manual toggles and vertical resizing remain usable even on narrow displays.
const narrowWork=matchMedia('(max-width:1020px)'),narrowRail=matchMedia('(max-width:860px)')
let workNarrow=false,railNarrow=false
function foldRight(fold){
 if(overviewMode&&overviewMode!=='float'){
   overview.hidden=fold
   body.classList.toggle('summary-docked',!fold)
 }
 window.piFoldBrowser(fold)
 updateOverviewButton()
 layout()
}
function resizeWorkspace(){
 const auto=body.dataset.layout==='auto'
 const work=auto&&narrowWork.matches,rail=auto&&narrowRail.matches
 if(work&&!workNarrow||rail&&!railNarrow)foldRight(true)
 if(rail!==railNarrow)setSidebarCollapsed(rail,true)
 if(!work&&workNarrow)foldRight(false)
 workNarrow=work;railNarrow=rail
 sizeOverview()
}
window.addEventListener('resize',resizeWorkspace)
new MutationObserver(resizeWorkspace).observe(body,{attributes:true,attributeFilter:['data-layout']})
toggleWork.addEventListener('click',()=>{if(overviewMode&&overview.hidden)setOverview('')},true)
new MutationObserver(sizeOverview).observe(body,{attributes:true,attributeFilter:['class']})
document.addEventListener('pointerdown',e=>{
 if(overviewMode==='float'&&!overview.contains(e.target)&&!ovButton.contains(e.target))setOverview('')
},true)
function setOverview(mode){
 if(mode==='diff'&&chat?.mode!==2)mode=summaryMode()
 if(overviewMode==='float'&&overview.matches(':popover-open'))overview.hidePopover()
 overview.removeAttribute('popover')
 overviewMode=mode
 const float=mode==='float',detail=['tasks','diff','sources','context'].includes(mode)
 body.classList.toggle('summary-docked',!!mode&&!float)
 overview.hidden=!mode
 overview.classList.toggle('ov-floating',float)
 overview.classList.toggle('ov-detail',detail)
 if(detailPage){detailPage.remove();detailPage=null}
 if(float||!mode)ovResize.remove()
 else {
 ovResize.ariaLabel=detail?'调整详情宽度，双击恢复默认':'调整摘要宽度，双击恢复默认'
 overview.prepend(ovResize)
 }
 if(!mode){updateOverviewButton();layout();return}
 ovPin.ariaLabel=ovPin.dataset.tip=keepDock?'取消固定摘要':'固定摘要'
 ovPin.ariaPressed=String(keepDock)
 ovPin.replaceChildren(icon(keepDock?'pin-off':'pin'))
 ovTitle.textContent=detail?meta[mode][1]:'会话摘要'
 ovContent.hidden=detail
 if(float){
 ovHead.replaceChildren(ovTitle,ovPin,ovClose)
 overview.popover='manual'
 }else{
 if(detail)ovHead.replaceChildren(ovBack,ovTitle,ovSide)
 else ovHead.replaceChildren(ovTitle,ovPin,ovSide)
 }
 if(detail){
   const saved=Number(localStorage.getItem('pi.workspace.width.overview.'+mode))
   detailWidth=Number.isFinite(saved)&&saved>=340?saved:660
   detailPage=el('section','ov-page')
   overview.append(detailPage)
   renderDetail(mode,detailPage).catch(fail)
 }else summaryRows()
 updateOverviewButton()
 sizeOverview()
 if(float)overview.showPopover({source:ovButton});layout();if(!detail)loadRecords()
}
function summaryRows(){

 lastScope=chat?.id
 ovContent.replaceChildren()
 const section=(id,title,metaText,go)=>{
 const section=box('ov-section'),headRow=box('ov-group-head'),items=box('ov-items')
 const key=lastScope+'/'+id
 const b=button('chevron-down',title,()=>{collapsedGroups.set(key,!items.hidden);sync()})
 function sync(){items.hidden=!!collapsedGroups.get(key);b.ariaExpanded=String(!items.hidden)}
 sync()
 b.className='ov-fold';b.append(el('small','',metaText));headRow.append(b)
 if(go){
 const all=button(null,'查看全部',()=>setOverview(go))
 all.className='ov-all';all.ariaLabel='查看全部'+title;all.append(icon('chevron-right'));headRow.append(all)
 }
 section.append(headRow,items);ovContent.append(section);return items
 }
 const row=(group,ic,t,hint,fn,tag)=>{
 const b=button(ic,t,fn)
 b.className='ov-item'
 b.title=[t,hint].filter(Boolean).join(' · ')
 if(hint&&!tag?.classList.contains('ov-live'))b.append(el('small','',hint))
 if(tag)b.append(tag)
 b.append(icon('chevron-right'));group.append(b);return b
 }
 const tasks=navigation.taskEntries()
 const jobs=section('tasks','运行中心',tasks.length?tasks.length+' 项任务':'','tasks')
 for(const t of tasks.slice(0,4)){
   const paused=t.kind==='paused'
   const icon=paused?'pause':t.waiting?'shield-alert':'loader-circle'
   const label=paused?'已暂停':t.queued||(t.waiting?'等待授权':'运行中')
   const item=row(jobs,icon,t.title||'新对话','',()=>setOverview('tasks'),el('span',paused?'':'ov-live',label))
   if(!paused)item.classList.add('running')
 }
 if(!tasks.length)row(jobs,'circle-check','当前没有运行中的会话','',()=>setOverview('tasks'))
 if(chat?.mode===2){
   const files=changedFiles()
   const changes=section('diff','文件差异',files.length+' 个文件','diff')
   if(!files.length)row(changes,'file-diff','查看修改记录','',()=>setOverview('diff'))
   for(const target of files.slice(0,5)){
     const {file}=target
     row(changes,'file-code-2',file.name,file.status,()=>{diffTarget=target;setOverview('diff')})
   }
 }
 const refs=[...new Map(sources().map(a=>[a.href,a])).values()]
 if(refs.length){
   const links=section('sources','来源',refs.length+' 项','sources')
   for(const a of refs.slice(0,3))row(links,'globe',a.textContent||a.hostname,a.hostname,()=>setOverview('sources'))
 }
 const ctx=section('context','会话信息','')
 const ring=by('context-ring'),percent=ring.classList.contains('unknown')?null:Number(ring.style.getPropertyValue('--percent'))
 const c=row(ctx,'chart-pie','上下文',percent==null?'查看用量':Math.round(percent)+'%',()=>setOverview('context'))
 if(percent!=null){
   const meter=el('i','');meter.style.width=percent+'%'
   c.querySelector('small').before(box('ov-meter',meter))
 }
 row(ctx,'brain','会话记忆','',()=>memorySuggestions.panel())
 row(ctx,'book-open','知识库','',()=>{setOverview('');studio.open('memory')})
}
function changedFiles(){
 const files=new Map()
 for(const entry of records)for(const [index,file] of (entry.files||[]).entries()){
   if(!files.has(file.name))files.set(file.name,{entry,index,file})
 }
 return [...files.values()]
}
async function loadRecords(){
 const seq=++summarySeq,owner=chat?.id
 if(!owner||chat.mode!==2||!chat.title)return
 try{
   const next=await call('checkpoints')
   if(owner!==chat?.id||summarySeq!==seq)return
   records=next
   if(['float','dock'].includes(overviewMode))summaryRows()
 }catch(e){if(owner===chat?.id)fail(e)}
}
async function renderDetail(mode,node){
 const content=box('wkbody'),id=chat.id
 node.replaceChildren(content)
 if(mode==='tasks'){
   node.drawTasks=navigation.taskList(content,()=>setOverview(''))
 }else if(mode==='diff'){
   const files=changedFiles()
   const select=target=>{diffTarget=target;renderDetail(mode,node).catch(fail)}
   for(const target of files){
     const b=button('file-code-2',target.file.name,()=>select(target))
     b.append(el('small','',target.file.status));content.append(box('work-line',b))
   }
   content.append(button('history','全部修改与撤销',()=>{setOverview('');changeUI.show()}))
   const target=diffTarget||files[0]
   if(!target)return
   const file=await call('changeFile',{id:target.entry.id,index:target.index})
   if(detailPage!==node||chat.id!==id||target!==(diffTarget||files[0]))return
         const tools=el('div','diff-controls'),code=el('div','diff-code')
      function draw(v){
        code.className='diff-code '+v
        code.replaceChildren()
        if(v==='file')code.append(el('pre','',file.after??file.before))
        else if(v==='split'){
          const left=el('pre',''),right=el('pre','')
          for(const part of file.parts){
            const lines=part.text.split('\n').length-(part.text.endsWith('\n')?1:0)
            const pad='\n'.repeat(lines)
            left.append(el('span',part.mode==='del'?'del':'',part.mode==='add'?pad:part.text))
            right.append(el('span',part.mode==='add'?'add':'',part.mode==='del'?pad:part.text))
          }
          code.append(left,right)
        }else{
          const block=el('pre','')
          for(const p of file.parts)block.append(el('span',p.mode,p.text.replace(/^(?=.)/gm,p.mode==='add'?'+ ':p.mode==='del'?'- ':'  ')))
          code.append(block)
        }
      }

   const key=id+'/diff',choice=filters.get(key)||'inline'
   tools.append(segments({inline:'行内',split:'并排',file:'文件'},choice,v=>{filters.set(key,v);draw(v)}))
   content.append(el('h4','',target.file.name),tools,code);draw(choice)
 }else if(mode==='sources'){
   const search=el('input','pref-filter'),list=box('work-list'),chosen=new Set(),anchor=sourceAnchor
   const refs=sources()
   const excerpts=new Map(await call('sourceExcerpts',{id}).catch(()=>[]))
   if(chat.id!==id||!node.contains(content))return
   const excerpt=a=>excerpts.get(a.href.split('#')[0])||'回答摘录 · '+(a.closest('p,li,td,blockquote')?.textContent.trim()||a.textContent)
   const filter=formSelect('筛选来源',[['','全部站点'],...[...new Set(refs.map(a=>a.hostname))].map(host=>[host,host])],'')
   const follow=button('messages-square','引用到草稿',()=>{
     if(!chosen.size||chat.id!==id||!ready||submitting)return
     const text=[...chosen].map(a=>'> '+(a.textContent+' · '+a.href+'\n'+excerpt(a)).replaceAll('\n','\n> ')).join('\n\n')+'\n\n'
     input.setRangeText(text,input.selectionStart,input.selectionEnd,'end')
     personal.keep();update();input.focus()
   })
   follow.disabled=true
   search.placeholder='搜索标题、引用或网址'
   filter.onchange=search.oninput=()=>{
     list.replaceChildren()
     for(const a of refs){
       if(filter.value&&filter.value!==a.hostname||!(a.href+' '+a.textContent+' '+excerpt(a)).toLowerCase().includes(search.value.toLowerCase()))continue
       const b=button('globe',a.textContent||a.href,()=>url(a.href))
       b.dataset.tip=a.href
       const check=el('input','')
       check.type='checkbox';check.ariaLabel='选择来源 '+a.textContent;check.checked=chosen.has(a)
       check.onchange=()=>{if(check.checked)chosen.add(a);else chosen.delete(a);follow.disabled=!chosen.size}
       const locate=()=>{
         const target=historyPages.sourceNode(a)
         if(!target)return note('原引用已变化')
         setOverview('');target.scrollIntoView({block:'center'});target.focus()
         target.classList.add('source-hit')
         setTimeout(()=>target.classList.remove('source-hit'),1800)
       }
       const item=box('source-item',box('work-line',b,check,action('locate','定位引用',locate),
         action('copy','复制标题',()=>call('copy',a.textContent)),action('link','复制链接',()=>call('copy',a.href)),
         action('quote','复制引用内容',()=>call('copy',excerpt(a)))),
         el('small','work-muted',a.hostname+' · '+excerpt(a)))
       list.append(item)
       if(a===anchor){
         item.classList.add('source-hit')
         requestAnimationFrame(()=>item.scrollIntoView({block:'center'}))
       }
     }
   }
   content.append(search,box('work-line',filter,follow),list);search.oninput()
 }else{
   content.append(el('p','',by('context-ring').ariaLabel||'暂无上下文数据'),button('chart-pie','查看占用明细',()=>{setOverview('');by('context-ring').click()}),button('chart-column','查看用量统计',insights.dashboard))
   if(chat.title)await showContext(content,id)

 }
}
async function showContext(content,id){
 const result=await call('contextNotes',{id,op:'list'})
 if(!content.isConnected||chat.id!==id)return
 const revise=async(op,args)=>{
   if(chat.id!==id)return
   try{
     await call('contextNotes',{id,op,revision:result.revision,...args})
     if(detailPage&&overviewMode==='context')await renderDetail('context',detailPage)
     return true
   }catch(e){fail(e)}
 }
 function correct(entry,record){
   const d=insights.dialog('纠正摘要','large-draft')
   const field=el('textarea','')
   field.placeholder='写下应纠正的内容，原摘要将保留。'
   field.value=record?.text||''
   d.append(field,button('check','保存纠正',async()=>{
     if(await revise(record?'edit':'correction',{entry,key:record?.key,text:field.value}))d.close()
   }))
   d.showModal();field.focus()
 }
 for(const [title,decision] of [['决策来源',true],['待办与阻塞',false]]){
   const items=result.markers.filter(t=>(t.status==='决策')===decision)
   const group=el('details','context-record')
   group.open=!!items.length
   group.append(el('summary','',title+' · '+items.length))
   if(!items.length)group.append(el('p','work-muted',decision?'在消息中用「决策[名称] 内容」标记决定。':'用「待办[名称] 内容」标记任务，「已完成[名称]」结束。'))
   for(const t of items){
     const locate=button('arrow-up','定位原文',()=>{
       historyPages.ensure(m=>m.entryId===t.entry)
       const source=[...article.querySelectorAll('[data-message-key]')].find(n=>n.dataset.messageKey.endsWith(':'+encodeURIComponent(t.entry)))
       if(!source)return note('这条原文已折叠或不在当前显示范围。')
       source.scrollIntoView({block:'center'})
     })
     group.append(el('p','context-copy',t.text),box('work-line',el('small','','用户消息'+(t.time?' · '+new Date(t.time).toLocaleString():'')),locate))
   }
   content.append(group)
 }
 content.append(el('h4','','保留原文与纠正 · 约 '+result.tokens+' Token'))
 for(const t of result.records){
   const row=box('work-line',el('small','',t.kind==='quote'?'保留原文':'摘要纠正'))
   if(t.kind==='correction')row.append(action('pencil','修改纠正',()=>correct(t.entry,t)))
   row.append(action('x','取消保留',()=>revise('remove',{key:t.key})))
   content.append(row,el('p','context-copy',t.text))
 }
 if(!result.records.length)content.append(el('p','work-muted','在消息下方选择「压缩时保留原文」，也可先选中片段。'))
 content.append(el('h4','','压缩记录'))
 if(!result.summaries.length)content.append(el('p','work-muted','当前分支还没有压缩记录'))
 for(const [i,m] of result.summaries.reverse().entries()){
   const d=el('details','context-record')
   d.open=i===0
   d.append(el('summary','',[(i?'历史摘要':'当前摘要'),m.summaryModel,m.timestamp&&new Date(m.timestamp).toLocaleString()].filter(Boolean).join(' · ')),
     el('p','context-copy',m.content),box('work-line',button('copy','复制',()=>call('copy',m.content)),
       button('pencil','纠正摘要',()=>correct(m.entryId))))
   content.append(d)
 }
}
async function preserve(entry,text){
 const id=chat.id
 try{
   const {revision}=await call('contextNotes',{id,op:'list'})
   if(id!==chat.id)return
   await call('contextNotes',{id,op:'quote',entry,text,revision})
   if(id===chat.id)setOverview('context')
 }catch(e){fail(e)}
}
async function webTasks(){
 setOverview('')
 await openWeb('show')
 window.piBrowserJobs()
}
function refresh(){
 updateOverviewButton()
 if(['float','dock'].includes(overviewMode))summaryRows()
 if(overviewMode==='tasks')detailPage?.drawTasks?.()
}
function start(node){
 const owner=chat.id,tab=selected.id,mode=chat.mode
 const current=()=>node.isConnected&&chat?.id===owner&&selected?.id===tab&&blank(selected)&&!desk.hidden
 async function saveTools(next){
   if(!current())return
   if(!await preferencesUI.save(mode,{quickTools:next}))return false
   cards()
   return true
 }
 const center=box('start-center'),q=el('input',''),grid=box('start-grid'),results=box('start-results')
 const search=el('label','start-search')
 search.append(icon('search'),q)
 q.placeholder=chat?.mode?'搜索文件或输入 URL':'输入 URL 或搜索网页'
 q.ariaLabel=q.placeholder
 const more=action('ellipsis','更多工具',()=>{
   const d=insights.dialog('新标签页快捷入口','pref-transfer')
   const holder=box('shortcut-list')
   let saving=false,queued,tools=pinned()
   function sync(){
     for(const b of holder.querySelectorAll('[data-tool]')){
       const on=tools.includes(b.dataset.tool)
       b.ariaChecked=String(on)
       b.disabled=on&&tools.length===1
       if(b.disabled)b.dataset.tip='至少保留一个快捷入口'
       else delete b.dataset.tip
     }
   }
   async function change(next,redraw=false){
     if(!current())return
     // Reflect each click immediately and serialize writes using the latest complete selection.
     tools=modeSettings.quickTools(mode,next)
     if(redraw)draw()
     else sync()
     queued=next
     if(saving)return
     saving=true
     try{
       while(queued){
         const order=queued
         queued=null
         if(!await saveTools(order))break
       }
     }finally{
       saving=false
       queued=null
       if(d.open&&current()){
         const saved=pinned()
         if(saved.join(',')!==tools.join(',')){tools=saved;draw()}
       }
     }
   }
   function draw(){
     const scroll=d.scrollTop
     const key=document.activeElement?.closest('.provider-line')?.querySelector('[data-tool]')?.dataset.tool
     const list=modeSettings.quickTools(mode,[...new Set([...tools,...Object.keys(launches)])])
     holder.replaceChildren(sortable(list,k=>{
       const label=launcher(k)[1]+(modeSettings.projectTools.includes(k)&&!projectViews.available()?'（关联项目后显示）':'')
       const b=providerSwitch(label,tools.includes(k),on=>{
         const next=list.filter(t=>t===k?on:tools.includes(t))
         if(next.length)void change(next)
       })
       b.dataset.tool=k
       return [b]
     },order=>change(order.filter(k=>tools.includes(k)),true)))
     sync()
     if(key)holder.querySelector('[data-tool="'+key+'"]')?.parentElement.firstElementChild.focus({preventScroll:true})
     d.scrollTop=scroll
   }
   d.append(holder)
   draw()
   d.append(button('rotate-ccw','恢复默认顺序',()=>change([],true)))
   d.append(button('globe','浏览器工具与设置',()=>{d.close();desk.querySelector('[data-op=settings]').click()}))
   d.showModal()
 })
 function pinned(){
   const p=preferencesUI.active().quickTools
   return modeSettings.quickTools(mode,p)
 }
 function cards(){
   if(chat?.id!==owner)return
   const tools=pinned()
   // Keep project tools in the saved order when this conversation has no project.
   const linked=projectViews.available()
   const visible=tools.filter(k=>linked||!modeSettings.projectTools.includes(k))
   const order=tools.join(',')+':'+linked
   if(grid.dataset.order===order)return
   grid.dataset.order=order
   grid.replaceChildren()
   if(!visible.length)grid.append(el('small','work-muted','关联编程项目后显示所选工具'))
   let drag
   for(const k of visible){
     const [glyph,title]=launcher(k)
     const b=button(glyph,title,()=>{if(current())launch(k)})
     b.dataset.tip=title
     b.dataset.launch=k;b.draggable=true
     b.ondragstart=e=>{drag=k;e.dataTransfer.setData('text/plain',k)}
     b.ondragover=e=>{if(drag)e.preventDefault()}
     b.ondragend=()=>{drag=null}
     b.ondrop=e=>{
       if(!drag)return
       e.preventDefault()
       const next=tools.filter(t=>t!==drag)
       next.splice(tools.indexOf(k),0,drag)
       drag=null;void saveTools(next)
     }
     b.oncontextmenu=e=>{
       e.preventDefault()
       const menu=el('div','queue-actions link-actions')
       menu.popover='auto'
       const add=(ic,label,next)=>menu.append(button(ic,label,()=>{menu.hidePopover();void saveTools(next)}))
       const rest=tools.filter(t=>t!==k)
       if(visible[0]!==k)add('pin','移到首位',[k,...rest])
       if(visible.length>1)add('pin-off','从新标签页移除',rest)
       add('rotate-ccw','恢复默认顺序',[])
       menu.ontoggle=()=>{if(!menu.matches(':popover-open'))menu.remove()}
       node.append(menu);menu.showPopover()
       menu.style.left=Math.max(4,Math.min(innerWidth-menu.offsetWidth-6,e.clientX))+'px'
       menu.style.top=Math.max(4,Math.min(innerHeight-menu.offsetHeight-6,e.clientY))+'px'
     }
     grid.append(b)
   }
 }
 node.refreshTools=cards
 cards();center.append(search,box('start-label',el('span','','打开'),more),grid,results);node.append(center)
 let timer,seq=0,lookup
 const full=value=>/^(https?:\/\/|(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$))/i.test(value)
 const local=text=>mode!==0&&!full(text)
 const navigate=text=>{if(current()&&text)window.piNavigate(text)}
 function lookupFiles(text){
   if(lookup?.text===text)return lookup.promise
   const ticket=seq
   const valid=()=>ticket===seq&&current()&&q.value.trim()===text
   const promise=(async()=>{
     try{
       const rows=chat.folder===info.root?[]:(await call('workbench',{id:owner,op:'search',name:text,content:false})).rows
       if(!valid())return
       for(const f of rows.slice(0,8)){
         const b=button('file-text',f.name,()=>{if(valid())launch('file',f.file)})
         b.append(el('small','',f.file));results.append(b)
       }
       if(!rows.length)results.append(el('small','','没有匹配的项目文件'))
       results.append(button('globe','在网页中打开或搜索',()=>{if(valid())navigate(text)}))
       return rows[0]
     }catch(e){if(valid())results.append(el('small','',providerError(e)))}
   })()
   lookup={text,promise}
   return promise
 }
 function reset(){
   clearTimeout(timer);seq++;lookup=null;results.replaceChildren()
 }
 node.addEventListener('deactivate',()=>{reset();q.value='';grid.hidden=false})
 q.oninput=()=>{
   reset()
   const text=q.value.trim()
   grid.hidden=!!text
   if(!text)return
   if(!local(text))results.append(button('globe',text,()=>navigate(text)))
   else timer=setTimeout(()=>lookupFiles(text),180)
 }
 q.onkeydown=async e=>{
   if(e.isComposing||e.keyCode===229)return
   if(e.key==='Escape'&&q.value){e.preventDefault();e.stopPropagation();q.value='';q.oninput();return}
   const text=q.value.trim()
   if(!text||!['Enter','ArrowDown'].includes(e.key))return
   e.preventDefault()
   if(e.repeat)return
   const ticket=seq
   clearTimeout(timer)
   const hit=local(text)?await lookupFiles(text):null
   if(ticket!==seq||!current()||q.value.trim()!==text||q.ownerDocument.activeElement!==q)return
   if(e.key==='ArrowDown')results.querySelector('button')?.focus()
   else if(hit)launch('file',hit.file)
   else if(!local(text))navigate(text)
 }
}
function sideKey(owner,anchor){
 return anchor?favoritesUI.version(owner+'|'+anchor.entryId,anchor.text):owner
}
function syncSide(){panel.firstElementChild?.syncSide?.()}
function syncSideCode(){
 for(const b of panel.querySelectorAll('.side-log .code-wrap'))syncCodeLayout(b)
 for(const b of panel.querySelectorAll('.side-log .code-body'))syncCodeFold(b)
 for(const b of panel.querySelectorAll('.side-log [data-pin-scope=code]'))b.syncPins?.()
}
new ResizeObserver(syncSideCode).observe(panel)
function findLocal(){
 const node=panel.firstElementChild
 if(panel.hidden||panel.inert||!node)return false
 if(node.openFind)node.openFind()
 else{
   const q=node.querySelector('input.pref-filter, .start-search input')
   if(!q)return false
   q.focus();q.select()
 }
 return true
}
function sideFind(node,log,field){
 const bar=box('wb-row wb-find side-find'),q=el('input',''),count=el('small','')
 const prev=action('chevron-up','上一处',()=>step(-1))
 const next=action('chevron-down','下一处',()=>step(1))
 let matches=[],index=0
 q.ariaLabel=q.placeholder='在侧边聊天中查找'
 count.role='status'
 bar.hidden=true
 bar.append(q,count,prev,next,action('x','关闭查找',()=>end()))
 function end(restore=true){
   if(bar.hidden)return false
   bar.hidden=true
   CSS.highlights.delete('side-search-hit')
   codeColors.sideSearch(log,false)
   matches=[]
   if(restore)field.focus({preventScroll:true})
   return true
 }
 function step(delta){
   CSS.highlights.delete('side-search-hit')
   prev.disabled=next.disabled=!matches.length
   if(!matches.length){count.textContent=q.value.trim()?'无匹配':'';return}
   index=(index+matches.length+delta)%matches.length
   count.textContent=(index+1)+' / '+matches.length
   const hit=matches[index],parent=hit.startContainer.parentElement
   const block=parent.closest('.code-region')
   if(block)revealSearchCode(block)
   parent.closest('.answer-table.compact')?.querySelector('button[aria-expanded=false]')?.click()
   CSS.highlights.set('side-search-hit',new Highlight(hit))
   const rect=hit.getClientRects()[0]
   if(!rect)return
   log.scrollTop+=rect.top+rect.height/2-log.getBoundingClientRect().top-log.clientHeight/2
   const scroll=parent.closest('pre,.answer-table-scroll')
   if(scroll)scroll.scrollLeft+=rect.left-scroll.getBoundingClientRect().left-scroll.clientWidth/2
 }
 function search(reset=false){
   if(bar.hidden)return
   const value=q.value.trim()
   if(reset)index=0
   matches=[]
   if(value){
     const pattern=new RegExp(value.split(/\s+/).map(RegExp.escape).join('\\s+'),'giu')
     matches=Array.from(log.querySelectorAll('.side-message')).flatMap(m=>messageRanges(m,pattern))
   }
   codeColors.sideSearch(log,matches.length>0)
   step(0)
 }
 q.oninput=()=>search(true)
 bar.onkeydown=e=>{
   if(e.isComposing||e.keyCode===229)return
   if(e.key==='Escape'){e.preventDefault();end()}
   if(e.key==='Enter'&&e.target===q){e.preventDefault();step(e.shiftKey?-1:1)}
 }
 node.openFind=()=>{bar.hidden=false;q.focus();q.select();search()}
 node.closeFind=end
 node.addEventListener('deactivate',()=>end(false))
 return {bar,search}
}
function sidePage(node,owner,initial){
 const anchor=initial?.anchor,key=sideKey(owner,anchor),text=initial?.text??initial
 let data=sideChats.get(key)
 if(!data){data={owner,anchor,history:[],draft:'',running:false};sideChats.set(key,data)}
 if(text)data.draft=[data.draft,text].filter(Boolean).join('\n')
 const scope=el('input',''),hint=el('label',''),branch=button('git-branch','转为分支')
 scope.type='checkbox';scope.checked=!!data.include
 scope.onchange=()=>{data.include=scope.checked}
 hint.append(scope,'带入截至来源消息的对话')
 hint.title='本次带入当前分支可容纳的文字，不带入之后的消息和附件原件'
 branch.onclick=async()=>{
   if(branch.disabled||owner!==chat.id)return
   data.branching=true;sync()
   try{
     const tokens=data.history.filter(t=>t.role==='reply').map(t=>t.token)
     const {id}=await call('messageBranch',{id:owner,action:'side-branch',entryId:data.anchor?.entryId,anchor:data.anchor,tokens})
     if(chat.id===owner)await openChat(id,0,info.root,false,true,{navigate:true})
   }catch(e){data.error=providerError(e)}
   finally{data.branching=false;draw()}
 }
 const tools=box('work-line',hint,branch)
 data.syncSource=()=>{hint.hidden=!data.anchor;scope.checked=!!data.include}
 data.syncSource()
 const log=box('side-log'),field=el('textarea','side-text'),send=button('arrow-up','')
 const find=sideFind(node,log,field)
 function sync(){
   const unavailable=owner!==chat?.id||opening||!ready||chat.unlinked
   const reason=unavailable?'请先打开原会话':data.branching?'正在创建分支':
     data.running||busy||submitting||continuing?'请等待主会话和侧边聊天空闲':
     !data.history.some(t=>t.role==='reply')?'收到侧边回复后可转为分支':!chat.title?'请先完成主会话的第一轮对话':''
   branch.disabled=!!reason
   branch.dataset.tip=reason
   branch.ariaDescription=reason
   scope.disabled=data.running
   const label=data.running?'停止':'发送'
   send.disabled=owner!==chat?.id||!data.running&&(unavailable||data.branching||!field.value.trim())
   if(send.ariaLabel!==label){
     send.ariaLabel=send.dataset.tip=label
     send.replaceChildren(icon(data.running?'square':'arrow-up'),el('span','',label))
     send.lastChild.hidden=true
   }
 }
 node.syncSide=sync
 field.placeholder='在侧边聊天中提问…';field.value=data.draft
 field.oninput=()=>{data.draft=field.value;sync()}
 let paused=false
 const jump=button('arrow-down','回到最新',()=>{paused=false;log.scrollTop=log.scrollHeight;track()})
 jump.hidden=true
 function track(){
   const far=log.scrollHeight-log.clientHeight-log.scrollTop>24
   const mode=preferencesUI.active().follow
   paused=mode==='manual'&&data.running&&(paused||far)
   const hidden=!far&&!paused,label=paused?'继续跟随':'回到最新'
   if(jump.hidden!==hidden)jump.hidden=hidden
   if(jump.lastChild.textContent!==label)jump.lastChild.textContent=label
 }
 log.onscroll=track
 const draw=()=>{
   sync()
   const selection=getSelection()
   const follow=!paused&&preferencesUI.active().follow!=='never'&&log.scrollHeight-log.clientHeight-log.scrollTop<24&&!(selection&&!selection.isCollapsed&&log.contains(selection.anchorNode))
   log.querySelector('.side-error')?.remove()
   if(data.history.length)log.querySelector(':scope > .work-muted')?.remove()
   for(const child of [...log.children])if(child.message&&!data.history.includes(child.message))child.remove()
   if(!data.history.length&&!log.children.length)log.append(el('small','work-muted','独立对话。只发送这里的消息和你主动引用的内容。'))
   for(const m of data.history){
     if([...log.children].some(c=>c.message===m))continue
     const p=m.role==='reply'?comparisonAnswer(m.text):el('div','',m.text)
     p.classList.add('side-message',m.role)
     p.message=m
     log.append(p)
     if(m.role==='reply')log.append(button('quote','引用到主对话',()=>{
       if(owner!==chat.id)return
       const selection=getSelection()
       const part=selection&&p.contains(selection.anchorNode)&&p.contains(selection.focusNode)&&selection.toString().trim()
       input.value=[input.value,part||m.text].filter(Boolean).join('\n');input.dispatchEvent(new Event('input',{bubbles:true}));input.focus()
     }))
   }
   if(data.error)log.append(el('p','work-muted side-error',data.error))
   if(node.isConnected)syncSideCode()
   if(follow&&find.bar.hidden)log.scrollTop=log.scrollHeight
   find.search()
   track()
 }
 data.draw=draw
 send.onclick=async()=>{
   if(data.running)return call('cancelSide',owner).catch(fail)
   if(!field.value.trim()||owner!==chat.id)return
   const text=field.value.trim(),message=[...data.history.map(m=>(m.role==='reply'?'助手':'用户')+'：'+m.text),'用户：'+text].join('\n\n')
   data.running=true;data.error='';data.history.push({role:'user',text});field.value=data.draft='';draw()
   try{
     const answer=await call('sideRequest',{id:owner,kind:'btw',message,images:[],attachments:[],isolated:true,
       sideQuestion:text,sourceAnchor:data.anchor,includeSource:!!data.include})
     data.history.push({role:'reply',text:answer.reply,token:answer.token})
   }catch(e){data.error=providerError(e);data.history.pop();data.draft=[text,data.draft].filter(Boolean).join('\n');if(data.field)data.field.value=data.draft}
   finally{data.running=false;data.draw?.()}
 }
 field.onkeydown=e=>{
   if(e.key!=='Enter'||e.shiftKey||e.altKey||e.metaKey||e.isComposing||e.keyCode===229||data.running)return
   if(modeSettings.sendKey(preferencesUI.active(),false,e.ctrlKey)==='newline')return
   e.preventDefault()
   if(!e.repeat)send.click()
 }
 data.field=field;node.append(tools,find.bar,log,jump,box('side-compose',field,send));draw()
}
async function filePage(node,owner,name,target){
 const api=(op,args)=>call('workbench',{op,id:owner,...args})
 const project=!!chat.mode&&chat.folder!==info.root&&!chat.unlinked
 let tree,request=0
 const browse=async(dir,attachments=false)=>{
   if(owner!==chat.id)return
   const token=++request
   delete node.refreshTools
   delete node.dataset.filename
   updateTabLabels()
   const list=box('file-tree')
   if(!project||attachments){
     const refresh=()=>browse('',true).catch(fail)
     const header=box('work-line',el('h4','','会话附件'),action('refresh-cw','刷新附件',refresh))
     if(project)header.prepend(action('arrow-left','项目文件',()=>browse('').catch(fail)))
     if(files.length)list.append(el('small','work-muted','待发送'))
     for(const f of files)list.append(button('paperclip',f.name,()=>{
       if(chat.id!==owner||!files.includes(f))return refresh()
       attachmentUI.preview(f)
     }))
     historyPages.ensure((m,s)=>m.role==='user'&&(m.attachmentLayout||Array.isArray(m.content)&&m.content.some(p=>p.type==='image')||uxRules.split(s.text).items.length))
     const sent=[...article.querySelectorAll('.sent-file,.sent-image')].filter(item=>item.previewKey).reverse()
     if(sent.length)list.append(el('small','work-muted','已发送'))
     for(const item of sent){
       const img=item.querySelector('img'),text=item.querySelector('pre')?.textContent
       const label=item.querySelector('.att-label')?.textContent||item.dataset.tip||'附件'
       list.append(button(img?'image':'file-text',label,()=>{
         if(chat.id!==owner||!article.contains(item))return refresh()
         if(img||text!=null)sentPreview(item.previewKey,label,img?.src,text)
       }))
     }
     if(!sent.length&&!files.length)list.append(el('p','work-muted','这里会显示本次会话的附件。'))
     node.replaceChildren(header,list)
     return
   }
   if(!dir&&projectViews.available(owner)){
     tree??=projectViews.files(owner,show,()=>browse('',true))
     node.replaceChildren(tree)
     return
   }
   if(!dir)list.append(button('paperclip','会话附件',()=>browse('',true).catch(fail)))
   const rows=await api('tree',{name:dir})
   if(token!==request)return
   if(dir)list.append(button('arrow-left','返回上一级',()=>browse(dir.split(/[\\/]/).slice(0,-1).join('/')).catch(fail)))
   for(const r of rows)list.append(button(r.dir?'folder':'file-text',r.name,()=> (r.dir?browse(r.file):show(r.file)).catch(fail)))
   node.replaceChildren(list)
 }
 async function show(file,offset,needle){
   const token=++request
   const text=await api('view',{name:file})
   if(token===request)display(file,text,offset,needle)
 }
 function display(file,text,offset,needle){
   const q=el('input','pref-filter'),code=el('textarea','file-view')
   code.readOnly=true;code.value=text??'文件已移除';code.spellcheck=false;code.ariaLabel=file
   code.classList.toggle('prose',/\.(txt|md|mdx|markdown|rst|adoc)$/i.test(file))
   code.setSelectionRange(0,0)
   node.dataset.filename=file.split(/[\\/]/).at(-1)
   updateTabLabels()
   q.ariaLabel=q.placeholder='查找文件内容'
   q.onkeydown=e=>{
     if(e.key!=='Enter'||!q.value)return
     const a=code.value.indexOf(q.value,code.selectionEnd),i=a<0?code.value.indexOf(q.value):a
     if(i>=0){code.focus();code.setSelectionRange(i,i+q.value.length)}
   }
   const back=button('arrow-left',file,()=>browse('').catch(fail))
   back.dataset.tip='返回文件树 · '+file
   const header=box('work-line',back,action('copy','复制',()=>call('copy',code.value)))
   const status=el('small','work-muted')
   if(text!=null){
     const position=()=>{
       const pos=code.value.slice(0,code.selectionStart).split('\n')
       status.textContent='第 '+pos.length+' 行，第 '+(pos.at(-1).length+1)+' 列 · UTF-8 · '+(text.includes('\r\n')?'CRLF':'LF')
     }
     code.onkeyup=code.onclick=code.onselect=position
     position()
     let preview
     function togglePreview(kind,b){
       const close=preview?.dataset.preview===kind
       preview?.remove();preview=null
       for(const item of header.querySelectorAll('[aria-pressed]'))item.ariaPressed='false'
       code.hidden=q.hidden=status.hidden=!close
       if(close)return
       if(kind==='markdown')preview=comparisonAnswer(code.value)
       else{
         preview=el('pre','work-log',code.value)
         preview.dataset.language=file.split('.').at(-1)
         if(code.value.length<=200000)highlightCode(preview)
       }
       b.ariaPressed='true'
       preview.dataset.preview=kind
       node.append(preview)
     }
     for(const [kind,glyph,title] of [['code','code','代码预览'],['markdown','book-open','阅读 Markdown']]){
       if(kind==='markdown'&&!/\.(md|markdown)$/i.test(file))continue
       const b=action(glyph,title,()=>togglePreview(kind,b))
       b.ariaPressed='false';header.append(b)
     }
     const edit=action('pencil','编辑文件',async()=>{
       if(!projectViews.available(owner)||info.permission==='read')return
       try{
         const latest=await api('view',{name:file})
         if(!projectViews.available(owner)||info.permission==='read'||!header.isConnected||desk.hidden)return
         if(latest==null)return note('文件已移除，请刷新文件树')
         await singleFile.open(latest,'',file)
       }catch(e){fail(e)}
     })
     header.append(edit)
     node.refreshTools=()=>{edit.hidden=!projectViews.available(owner)||info.permission==='read'}
     node.refreshTools()
   }
   node.replaceChildren(header,q,code,status)
   if(offset!=null&&text!=null){
     q.value=needle
     const start=text.slice(0,offset).replaceAll('\r\n','\n').length
     code.focus();code.setSelectionRange(start,start+needle.length)
     code.scrollTop=Math.max(0,(code.value.slice(0,start).split('\n').length-3)*parseFloat(getComputedStyle(code).lineHeight))
   }else if(target&&text!=null){
     const lines=code.value.split('\n'),first=Math.min(lines.length-1,target.start-1),last=Math.min(lines.length,target.end)
     const offset=first?lines.slice(0,first).join('\n').length+1:0
     code.focus();code.setSelectionRange(offset,lines.slice(0,last).join('\n').length)
     code.scrollTop=Math.max(0,(first-3)*parseFloat(getComputedStyle(code).lineHeight))
   }
 }
 return target?.dir?browse(name):name?show(name):browse('')
}
async function favorites(node){
 return favoritesUI.panel(node)
}
function launch(kind,data){
 if(!chat)return
 if(kind==='context')return setOverview('context')
 if(!blank(selected))return
 if(modeSettings.projectTools.includes(kind)&&!projectViews.available())return
 if(kind==='memory')return memorySuggestions.panel(selected.id)
 const previous=[...tabPages].find(([id,p])=>p.kind===kind&&p.owner===chat.id&&id!==selected.id&&
   (kind!=='side'||p.sideKey===sideKey(chat.id,data?.anchor)))
 if(previous&&!data)return openWeb('show',{id:previous[0]})
 const node=box('local-page')
 node.dataset.kind=kind
 const entry={owner:chat.id,kind,node}
 tabPages.set(selected.id,entry)
 const error=e=>node.append(el('p','work-muted',providerError(e)))
 if(kind==='side'){entry.sideKey=sideKey(chat.id,data?.anchor);sidePage(node,chat.id,data)}
 if(kind==='file')filePage(node,chat.id,data).catch(error)
 if(kind==='terminal')projectViews.terminal(node,chat.id)
 if(kind==='git')projectViews.git(node,chat.id)
 if(kind==='star')favorites(node).catch(error)
 if(kind==='log'){
   const log=el('pre','work-log')
   const sync=()=>{
     historyPages.ensure((m,s)=>s.tools.size||s.fallback||m.errorMessage||m.stopReason==='error'||m.role==='interruption'||m.role==='compaction'||m.role==='assistant'&&Array.isArray(m.content)&&m.content.some(p=>p.type==='summary_text'))
     log.textContent=[...article.querySelectorAll('.tool-log,.status,.turn-process')].map(x=>x.textContent.trim()).filter(Boolean).join('\n\n')||'当前会话暂无执行记录'
   }
   sync()
   node.append(box('work-line',button('refresh-cw','刷新执行记录',sync)),log)
 }
 updateTabs()
}
function updateTabs(){
 const local=chat&&blank(selected)
 let entry=local?tabPages.get(selected.id):null
 if(entry&&entry.owner!==chat.id)entry=null
 if(local&&!entry){
   const node=box('local-page')
   node.dataset.kind='start'
   entry={owner:chat.id,kind:'start',node}
   tabPages.set(selected.id,entry);start(node)
 }
 desk.classList.toggle('local-active',!!entry)
 panel.hidden=!entry
 if(panel.firstChild&&panel.firstChild!==entry?.node){
   panel.firstChild.dispatchEvent(new Event('deactivate'))
   panel.replaceChildren()
 }
 if(entry&&panel.firstChild!==entry.node){
   panel.replaceChildren(entry.node)
   entry.node.refreshTools?.()
   entry.node.refreshFavorites?.()
   if(entry.kind==='side')syncSideCode()
 }
 updateTabLabels()
 entry?.node.syncSide?.()
 const kind=entry?.widthKind||entry?.kind||'web'
 if(desk.dataset.page!==kind){
   desk.dataset.page=kind
   const width=localStorage.getItem('pi.workspace.width.'+kind)||(kind==='web'&&localStorage.piBrowserWidth)
   if(Number(width)>0)desk.style.setProperty('--wb-width',Number(width)+'px')
   else desk.style.removeProperty('--wb-width')
 }
}
function updateTabLabels(){
 for(const b of head.querySelectorAll('[data-op=show]')){
   const page=tabPages.get(b.dataset.id)
   if(!page)continue
   const file=page.node.dataset.filename
   const [glyph,title]=page.owner!==chat?.id||page.kind==='start'?['plus','新标签页']:
     file?['file-text',file]:page.title?[page.glyph,page.title]:launcher(page.kind)
   if(b.dataset.tip===title&&b.dataset.glyph===glyph)continue
   b.dataset.glyph=glyph;b.dataset.tip=title;b.replaceChildren(icon(glyph),el('span','',title))
 }
}
let queuedTool,activeOwner,workspacePinned=false

window.pi.listen(e=>{
 if(e.type!=='workspace-forgotten')return
 for(const [key,data] of sideChats)if(data.owner===e.owner)sideChats.delete(key)
 filters.delete(e.owner+'/diff')
 const pages=pagesByOwner.get(e.owner)
 if(!pages)return
 for(const page of pages.values())page.dispose?.()
 pages.clear()
 pagesByOwner.delete(e.owner)
})
function browser(state,tab){
 if(activeOwner&&state.space&&state.space!==activeOwner){
   if(workspacePinned&&!state.visible)pin.click()
   updateOverviewButton()
   return
 }
 web=state;selected=tab

 const live=new Set(state.tabs.filter(blank).map(t=>t.id))
 for(const [owner,pages] of pagesByOwner){
   if(owner!==state.space)continue
   for(const [id,page] of pages)if(!live.has(id)){
     page.dispose?.();pages.delete(id)
   }
   if(!pages.size&&owner!==activeOwner)pagesByOwner.delete(owner)
 }
 if(!state.visible)panel.firstChild?.dispatchEvent(new Event('deactivate'))
 if(state.visible&&tab){
   updateTabs()
   syncAttachments()
   if(queuedTool&&blank(tab)&&queuedTool.owner===chat?.id){
     const {kind,data}=queuedTool;queuedTool=null;launch(kind,data)
   }
 }
 updateOverviewButton()
 if(overviewMode==='float')sizeOverview()
}
function enter(){
 const previous=activeOwner
 activeOwner=chat?.id
 if(previous===activeOwner)return
 tabPages=pagesByOwner.get(activeOwner)||new Map()
 pagesByOwner.set(activeOwner,tabPages)
 summarySeq++;records=[];diffTarget=null;queuedTool=null
 if(overviewMode){
   const folded=overview.hidden
   setOverview(keepDock?'dock':'')
   if(folded&&keepDock)foldRight(true)
 }
 panel.firstChild?.dispatchEvent(new Event('deactivate'))
 panel.inert=!!(workspacePinned&&web.space!==activeOwner)
 if(!workspacePinned)openWeb('enter-space',{chatId:activeOwner}).catch(fail)
}
// Bind previews to the exact manual tab returned by the host. A different
// blank tab may have appeared while the new-tab request was in flight.
let pendingPreview=Promise.resolve()
function previewTab(key,title,glyph,render,draft=false,widthKind,startTab){
 const owner=chat.id
 // A delayed preview must never claim a different tab, a web page, or another local tool.
 const canOpen=()=>chat.id===owner&&(!startTab||!desk.hidden&&web.space===owner&&
   selected?.id===startTab&&blank(selected)&&tabPages.get(startTab)?.kind==='start')
 const open=async()=>{
   if(!canOpen()||draft&&!files.includes(key))return
   if(workspacePinned&&web.space!==owner)pin.click()
   setOverview('')
   await window.piShowLocalTool?.()
   if(!canOpen())return
   const current=[...tabPages].find(([,p])=>p.kind==='attachment'&&p.previewKey===key&&p.owner===owner&&!p.closed)
   if(current){
     const [id,page]=current
     await openWeb('show',{id})
     if(widthKind!=='single-file'||!page.singleFile||owner!==chat.id||page.closed)return
     if(page.dirty()&&!await ask('discardSingleFile',page.title))return
     if(owner!==chat.id||page.closed||tabPages.get(id)!==page)return
     page.node.replaceChildren()
     page.title=title
     render(page);updateTabs()
     return
   }
   const id=startTab||await openWeb('new',{persistent:true,previewOwner:owner})
   if(!id||chat.id!==owner||activeOwner!==owner)return
   if(draft&&!files.includes(key)){await openWeb('close',{id});return}
   const node=box('local-page')
   node.dataset.kind='attachment'
   const entry={node,kind:'attachment',owner,title,glyph,previewKey:key,draft,widthKind}
   const close=()=>{
     if(entry.closed||chat.id!==owner||tabPages.get(id)!==entry)return
     entry.closed=true
     openWeb('close',{id}).catch(e=>{entry.closed=false;fail(e)})
   }
   entry.close=close
   entry.dispose=()=>{entry.closed=true;node.dispatchEvent(new Event('close'));node.remove()}
   entry.active=()=>!entry.closed&&web.space===owner&&chat.id===owner&&tabPages.get(id)===entry&&selected?.id===id&&!desk.hidden&&(!draft||files.includes(key))
   tabPages.set(id,entry)
   updateTabs()
   try{render(entry)}catch(e){close();throw e}
   layout()
 }
 pendingPreview=pendingPreview.then(open).catch(fail)
 return pendingPreview
}
function sentPreview(key,title,src,text,items){
 return previewTab(key,title,src?'image':'file-text',({node})=>{
   node.classList.add('sent-preview')
   node.append(el('small','work-muted','已发送 · '+title))
   if(src){
     const image=el('img','att-image')
     image.alt=title;image.src=src
     image.onclick=()=>imagePreview.preview(title,src,items)
     node.append(image)
   }else node.append(el('pre','work-log',text))
 })
}
function syncAttachments(){
 if(!chat||chat.id!==activeOwner||web.space!==chat.id)return
 for(const entry of tabPages.values())if(entry.draft&&!files.includes(entry.previewKey))entry.close()
}
function side(text,anchor){
 const key=sideKey(chat.id,anchor)
 if(workspacePinned&&web.space!==chat.id)pin.click()
 setOverview('')
 const existing=[...tabPages].find(([,p])=>p.owner===chat?.id&&p.kind==='side'&&p.sideKey===key)
 if(existing){
   const data=sideChats.get(key)
   data.draft=[data.draft,text].filter(Boolean).join('\n')
   data.field.value=data.draft
   existing[1].node.syncSide()
   return openWeb('show',{id:existing[0]})
 }
 queuedTool={kind:'side',data:{text,anchor},owner:chat.id}
 return openWeb('new',{persistent:true}).catch(e=>{queuedTool=null;fail(e)})
}
function url(value,background=false){
 if(!/^https?:\/\//i.test(value))return
 if(!background)setOverview('')
 if(workspacePinned&&web.space!==chat.id)pin.click()
 return openWeb('url-tab',{url:value,background}).catch(fail)
}
function guardClose(id){
 const page=pagesByOwner.get(web.space)?.get(id)
 if(!page?.dirty?.())return false
 if(page.owner!==chat.id)note('请返回原会话处理未保存的修改')
 else ask(page.singleFile?'discardSingleFile':page.sheet?'discardTablePreview':page.media?'discardMediaPreview':'discardAttachmentPreview',page.title).then(ok=>{if(ok)page.close()}).catch(fail)
 return true
}
const pin=action('pin','固定工作面板',()=>{
 workspacePinned=!workspacePinned
 pin.ariaPressed=String(workspacePinned)
 pin.ariaLabel=pin.dataset.tip=workspacePinned?'取消固定工作面板':'固定工作面板'
 pin.replaceChildren(icon(workspacePinned?'pin-off':'pin'))
 if(!workspacePinned){
   panel.inert=false
   openWeb('enter-space',{chatId:chat.id}).catch(fail)
 }

})
head.querySelector('[data-op=full]').before(pin)
const expand=action('maximize-2','展开编辑器',preferencesUI.editor)
expand.id='draft-expand';by('input-area').append(expand)
article.addEventListener('auxclick',e=>{
 const a=e.target.closest('a[href]')
 if(e.button===1&&a&&/^https?:/i.test(a.href)){e.preventDefault();url(a.href,true)}
})
function escape(){
 if(!desk.hidden&&panel.firstElementChild?.closeFind?.())return true
 if(overview.hidden)return false
 setOverview(detailPage?summaryMode():'')
 return true
}
updateOverviewButton()
resizeWorkspace()
const dirtyOwners=()=>[...pagesByOwner].filter(([,pages])=>[...pages.values()].some(p=>p.media&&p.dirty())).map(([id])=>id)
const dirtyMedia=()=>dirtyOwners().length>0
function relocate(owner,target,operation){
 if(owner!==chat?.id)return
 const dialog=insights.dialog('重新定位文件','large-draft')
 const input=el('input','form-input'),list=el('div','studio-stack')
 input.value=target.name
 input.ariaLabel='在当前项目中搜索文件'
 let timer,revision=0
 const search=async()=>{
   const name=input.value.trim(),request=++revision
   list.replaceChildren()
   if(!name||owner!==chat?.id)return
   try{
     const result=await call('workbench',{id:owner,op:'search',name,content:false})
     if(request!==revision||!dialog.open||owner!==chat?.id)return
     for(const {file} of result.rows){
       list.append(button('file-text',file,()=>{
         dialog.close()
         if(owner===chat?.id)openProjectLink(encodeURIComponent(file)+target.suffix,false,operation)
       }))
     }
     if(!result.rows.length||result.partial)list.append(el('small','work-muted',result.partial?'仅显示部分结果，请缩小搜索范围':'未找到文件，请尝试其他名称'))
   }catch(e){if(request===revision)list.append(el('small','work-muted',providerError(e)))}
 }
 input.oninput=()=>{revision++;list.replaceChildren();clearTimeout(timer);timer=setTimeout(search,220)}
 dialog.onclose=()=>{revision++;clearTimeout(timer)}
 dialog.append(el('small','work-muted','选择当前项目中的文件，保留原行号，仅对本次打开生效。'),input,list)
 dialog.showModal();input.select();search()
}
async function openProjectLink(raw,reverse=false,op){
 const owner=chat.id
 const operation=op||((preferencesUI.active().fileLink==='editor')!==reverse?'editor':'view')
 try{
   const target=await call('projectLink',{id:owner,raw,op:operation})
   if(owner!==chat.id||target.opened)return
   if(target.missing){
     const message=el('span','','未找到 '+target.name+' ')
     message.append(button('folder','重新定位',()=>relocate(owner,target,operation)))
     return note(message)
   }
   if(operation==='reveal')return
   if(operation==='editor'&&!target.dir)note('外部编辑器不可用或项目只读，已在工作面板预览')
   if(['name','relative','file','position'].includes(operation)){
     await call('copy',operation==='position'?target.file+':'+target.start:target[operation])
     return note('已复制')
   }
   return currentFile(target.relative,target)
 }catch(e){fail(e)}
}
article.addEventListener('contextmenu',e=>{
 const a=e.target.closest('a[href]')
 if(!a||a.closest('button'))return
 const file=a.dataset.projectLink,href=a.href,owner=chat.id
 if(!file&&!/^https?:/i.test(href))return
 e.preventDefault()
 const menu=el('div','queue-actions link-actions')
 menu.popover='auto'
 function add(glyph,title,fn){
   menu.append(button(glyph,title,()=>{
     menu.hidePopover()
     if(owner===chat.id&&a.isConnected)Promise.resolve(fn()).catch(fail)
   }))
 }
 if(file){
   for(const [op,title] of Object.entries({view:'工作面板预览',editor:'外部编辑器',reveal:'在资源管理器显示',name:'复制文件名',relative:'复制相对路径',file:'复制绝对路径',position:'复制路径及行号'})){
     if(op==='editor'&&(chat.mode!==2||info.permission==='read'))continue
     add(['view','editor','reveal'].includes(op)?'file-text':'copy',title,()=>openProjectLink(file,false,op))
   }
 }else{
   add('globe','内置浏览器',()=>url(href))
   add('external-link','系统浏览器',()=>call('link',href))
   add('book-open','查看来源',()=>showSource(a))
   add('copy','复制链接',()=>call('copy',href))
 }
 menu.ontoggle=()=>{if(!menu.matches(':popover-open'))menu.remove()}
 document.body.append(menu);menu.showPopover()
 menu.style.left=Math.max(4,Math.min(innerWidth-menu.offsetWidth-6,e.clientX))+'px'
 menu.style.top=Math.max(4,Math.min(innerHeight-menu.offsetHeight-6,e.clientY))+'px'
})
function currentFile(file,target){
 const owner=chat.id
 return previewTab(crypto.randomUUID(),'当前文件','file-text',page=>{
   filePage(page.node,owner,file,target).catch(e=>page.node.append(el('p','work-muted',providerError(e))))
 })
}
const dirtySide=()=>[...sideChats.values()].some(t=>t.running||t.draft.trim())
const refreshTools=()=>panel.firstChild?.refreshTools?.()
function pendingEdits(owner){
 const changes=[]
 if([...(pagesByOwner.get(owner)?.values()||[])].some(page=>page.dirty?.()))changes.push('未保存的文件或附件修改')
 if([...sideChats.values()].some(t=>t.owner===owner&&(t.running||t.draft.trim())))changes.push('未发送或正在处理的侧边聊天')
 return changes.join('、')
}
return {escape,webTasks,syncSide,syncSideCode,findLocal,pendingEdits,dirtySide,refreshTools,showSource,openProjectLink,currentFile,changes:()=>setOverview('diff'),browser,enter,side,url,refresh,preserve,previewTab,sentPreview,syncAttachments,guardClose,dirtyMedia,dirtyOwners,context:()=>setOverview('context')}
})()
