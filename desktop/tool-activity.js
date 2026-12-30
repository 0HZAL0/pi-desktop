// One segment spans consecutive tool-only replies. Keep the position of the
// first call, even if parallel results arrive in reverse order.
const toolActivity=(()=>{
  const imageRead=Symbol('image read')
  const kinds={
    [imageRead]:['image','读取','张图片','读取图片'],
    bash:['square-terminal','执行','条命令','执行命令'],
    read:['files','读取','个文件','读取文件'],edit:['pencil','编辑','个文件','编辑文件'],
    write:['file-pen','写入','个文件','写入文件'],grep:['search','搜索','次','搜索'],
    find:['search','查找','次','查找文件'],ls:['folder','列出','个目录','列出目录'],
    desktop_resource:['wrench','工作工具','次','调用工作工具'],
    browser_use:['globe','内置浏览器','次','浏览网页'],
    freefall:['panels-top-left','FreeFall','次','填写已选窗口'],
    computer_use:['monitor','操作电脑','次','操作电脑'],
    desktop_context_read:['files','回读','次','回读工具结果']
  }
  const kind=name=>Object.hasOwn(kinds,name)?kinds[name]:['wrench',name||'工具调用','次','调用工具']
  const category=t=>t.name==='read_attachment'?'read':
    t.name==='read'&&(t.images?.length||t.path&&attachmentTypes.kind(t.path)==='image')?imageRead:t.name
  const skipped=t=>t.denied||t.phase==='denied'||t.error&&
    /未授权执行|已拒绝或授权发生变化|已拒绝修改或命令|was not executed: the response hit the output token limit/.test(t.output)
  const outcome=t=>skipped(t)?'未执行':t.phase==='end'?(t.error?'失败':'成功'):'已中断'
  function thumbnails(row,group,images,title){
    const item=el('div','tool-picture')
    const gallery=el('div','tool-images')
    // Keep preview buttons outside the filename disclosure.
    row.replaceWith(item)
    item.append(gallery,row)
    function draw(){
      if(!group.open)return
      group.removeEventListener('toggle',draw)
      images.forEach((src,i)=>{
        const name=title+(images.length>1?' · '+(i+1)+'/'+images.length:'')
        gallery.append(imagePreview.thumbnail(name,src))
      })
    }
    group.addEventListener('toggle',draw)
    draw()
  }
  function heading(name,counts,distinct){
    const [,verb,unit]=kind(name)
    const executed=counts.成功+counts.失败,total=executed+counts.未执行+counts.已中断
    if(!name)return '工具调用 · '+total
    if(!Object.hasOwn(kinds,name)||name==='desktop_resource')return verb+' · '+total+' 次'
    if(name===imageRead&&!executed)return '图片读取请求 · '+total+' 次'
    if(name===imageRead&&distinct!==executed)return '读取图片 '+executed+' 次'
    if(!executed)return (name==='bash'?'命令':verb)+'请求 · '+total+' 次'
    if(unit!=='次'&&name!=='bash'&&distinct!==executed)return verb+'了 '+executed+' 次'
    return verb+'了 '+executed+' '+unit
  }
  function computerAction(t){
    let action,app
    try{action=JSON.parse(t.params).action}catch{}
    try{app=JSON.parse(t.output).app}catch{}
    const label={select:'定位窗口',switch:'切换窗口',observe:'读取窗口',click:'点击控件',fill:'填写内容',
      scroll:'滚动',scroll_at:'滚动',screenshot:'观察画面',ocr:'识别文字',click_at:'点击',double_click_at:'双击',
      right_click_at:'右键点击',drag:'拖动',open_file:'打开文件',save_file:'保存文件',type_text:'输入文字',
      hotkey:'使用快捷键',copy:'复制',cut:'剪切',paste:'粘贴',paste_plain:'粘贴文本',pick_file:'选取文件',
      drop_file:'拖放文件',window:'调整窗口',wait:'等待界面更新',batch:'批量操作',find_apps:'查找应用',
      search_start:'搜索开始菜单',task_status:'检查进度',page:'读取网页',tabs:'查看标签页',tab_switch:'切换标签页'}[action]
    return [typeof label==='string'?label:'操作电脑',typeof app==='string'?app.slice(0,60):''].filter(Boolean).join(' · ')
  }
  function create(detail,on){
    const latest=new Map(),pending=new Set()
    let groups=new Map(),order=0
    let line,clock,current
    function boundary(){groups=new Map()}
    function clearLine(){
      clearInterval(clock)
      line?.remove()
      line=current=null
    }
    function reset(){
      clearLine();boundary();latest.clear();pending.clear()
    }
    function title(g,animate){
      const {counts,box}=g,summary=box.firstChild
      const label=el('span','',heading(g.name,counts,g.paths.size))
      if(animate)label.className='tool-count'
      for(const state of ['失败','成功','未执行','已中断']){
        if(!counts[state]||state==='成功'&&!counts.失败&&!counts.未执行&&!counts.已中断)continue
        label.append(' · ',el('span',state==='失败'?'tool-failures':'',state+' '+counts[state]+' 次'))
      }
      summary.replaceChildren(icon(kind(g.name)[0]),label)
    }
    // A read may only reveal its type in the result. Keep each call's original
    // position and segment until it settles, including out-of-order replies.
    function place(slot){
      const name=category(slot.t),old=slot.group
      if(old&&old.name===name)return old
      if(old){
        old.members.splice(old.members.indexOf(slot),1)
        old.counts[slot.state]--
        slot.state=null
        if(old.members.length){
          old.members[0].anchor.before(old.box)
          title(old,false)
        }else old.box.remove()
      }
      let g=slot.groups.get(name)
      if(!g){
        g={name,box:detail('','tool-log',name!=='computer_use'&&!on('foldTools')),members:[],
          counts:{成功:0,失败:0,未执行:0,已中断:0},paths:new Set()}
        slot.groups.set(name,g)
      }
      const index=g.members.findLastIndex(s=>s.order<slot.order)+1
      if(!index)slot.anchor.before(g.box)
      g.box.insertBefore(slot.row,g.box.children[index+1]??null)
      g.members.splice(index,0,slot)
      slot.group=g
      return g
    }
    function settle(slot,animate){
      pending.delete(slot)
      const {t}=slot
      const state=outcome(t)
      if(!slot.row){
        const row=slot.row=detail('','tool-call')
        const block=el('div','tool-code'),actions=el('div','tool-actions')
        const text=slot.text=el('pre','')
        actions.append(button('wrap-text','换行',()=>text.classList.toggle('wrap')),button('copy','复制',()=>call('copy',text.textContent)))
        const key=crypto.randomUUID(),owner=chat.id
        const view=()=>piWorkspace.previewTab(key,'工具记录','square-terminal',page=>{
          const log=el('pre','work-log',text.textContent)
          const bar=el('div','work-line')
          bar.append(el('strong','','历史记录 · '+kind(category(t))[1]),button('copy','复制',()=>call('copy',log.textContent)))
          if(t.path&&chat.mode&&chat.folder!==info.root){
            bar.append(button('file-text','查看当前文件',()=>piWorkspace.currentFile(t.path)))
          }
          if(['edit','write'].includes(t.name))bar.append(button('file-diff','会话差异',()=>piWorkspace.changes()))
          page.node.append(bar,log)
        })
        const details=button('panel-right','在工作面板查看',()=>{if(chat.id===owner)view()})
        actions.append(details)
        slot.preview=()=>{if(chat.id===owner&&row.isConnected)view()}
        block.append(actions,text)
        row.append(block)
      }
      const g=place(slot)
      const row=slot.row
      if(slot.state)g.counts[slot.state]--
      slot.state=state
      g.counts[state]++
      if(t.path&&(state==='成功'||state==='失败'))g.paths.add(t.path)
      const [glyph,verb]=kind(g.name)
      const filename=t.path?.split(/[\\/]/).at(-1)||t.path
      const arg=t.command||t.target||filename
      const label=el('span','tool-label')
      if(g.name==='computer_use')label.textContent=computerAction(t)
      else if((g.name==='read'||g.name===imageRead)&&filename){
        label.classList.add('tool-read')
        label.append(el('span','',verb),' ',el('span','tool-filename',filename))
      }else label.textContent=verb+(arg?'　'+arg:'')
      if(t.path)label.dataset.tip=t.path
      const result=el('span','tool-outcome',state+(t.ms!=null?' · '+elapsedLabel(t.ms):''))
      row.firstChild.replaceChildren(icon(glyph),label,result)
      if(t.images?.length)thumbnails(row,g.box,t.images,filename||'工具返回的图片')
      row.classList.toggle('tool-error',state==='失败')
      const params=t.params||[t.path,t.command,t.target].filter(Boolean).join('\n')
      slot.text.textContent=(params?'参数\n'+params+'\n\n':'')+'输出\n'+(t.output||(t.images?.length?'图片':'暂无文本输出'))
      if(slot.text.textContent.length>1800||slot.text.textContent.split('\n').length>24){
        slot.text.classList.add('tool-excerpt')
        row.ontoggle=()=>{if(row.open)slot.preview()}
      }else{
        slot.text.classList.remove('tool-excerpt')
        row.ontoggle=null
      }
      title(g,animate)
    }
    function register(t,insert,active){
      const slot={groups,t,order:order++,anchor:document.createComment('call')}
      insert(slot.anchor)
      latest.set(t.id,slot)
      if(active&&t.phase!=='end'&&!skipped(t))pending.add(slot)
      else settle(slot,false)
      return slot
    }
    function show(){
      // Queued calls have no execution event yet. An approval takes precedence.
      let next
      for(const slot of pending){
        if(slot.t.phase==='waiting'){next=slot;break}
        if(slot.t.phase&&!next)next=slot
      }
      if(!next){
        clearLine()
        if(on('runStatus'))status.textContent='等待响应…'
        return
      }
      const {t}=next
      const phase=t.phase==='waiting'?'等待授权':t.phase==='checking'?'正在检查权限':'正在'+kind(category(t))[3]
      const target=t.name==='computer_use'?computerAction(t):t.command||t.target||t.path||t.name||''
      if(on('runStatus'))status.textContent=phase
      if(!line){
        line=el('div','tool-live')
        const now=el('div','tool-now'),timer=el('span','tool-elapsed')
        const code=el('code',''),toggle=el('button','tool-command')
        toggle.type='button'
        toggle.onclick=()=>{
          code.hidden=!code.hidden
          toggle.ariaExpanded=String(!code.hidden)
          toggle.ariaLabel=code.hidden?'查看命令':'收起命令'
        }
        now.append(el('span','tool-verb'),code,timer,toggle)
        line.append(el('span','tool-wheel'),now)
        // An IPC approval can already be on screen when the ordered tool
        // details arrive. Keep the activity above the pending confirmations.
        let anchor=status
        while(anchor.previousElementSibling?.classList.contains('approval'))anchor=anchor.previousElementSibling
        anchor.before(line)
        const tick=()=>{
          if(!line?.isConnected)return clearLine()
          timer.textContent=(Math.max(0,Date.now()-current.t.startedAt)/1000).toFixed(1)+' 秒'
        }
        clock=setInterval(tick,100)
        line.tick=tick
      }
      line.classList.toggle('tool-running',t.phase!=='waiting')
      const now=line.lastChild
      now.firstChild.textContent=phase
      const code=now.children[1],toggle=now.lastChild
      if(next!==current||code.textContent!==target){
        const command=t.name==='bash'||!!t.command
        code.textContent=target
        code.hidden=command
        toggle.hidden=!command||!t.command
        toggle.ariaExpanded='false'
        toggle.ariaLabel='查看命令'
      }
      current=next
      line.tick()
    }
    function event(e){
      if(e.type==='failure'||e.type==='done'){
        for(const slot of pending)settle(slot,false)
        clearLine()
      }
      if(e.type==='fallback'||(e.type==='run-phase'&&e.phase==='compaction_start'))boundary()
      if(e.type==='answer-end'&&e.calls?.length){
        // A reopened stream may already contain all text before the first
        // delivered event. Inspect the assembled reply, not just new deltas.
        if(stream?.trim())boundary()
        for(const t of e.calls)register(t,node=>status.before(node),!e.interrupted)
      }
      if(e.type!=='tool-progress')return
      const follow=following()
      const t=e.tool,slot=latest.get(t.id)??register({name:t.name,id:t.id},node=>status.before(node),true)
      const old=slot.t
      // Resuming a running chat replays the latest known event for each ID.
      // A persisted result wins, including its original (unabridged) output.
      if(slot.row&&(t.phase!=='end'||old.phase==='end'))return
      slot.t={...old,...t,command:t.command||old.command,path:t.path||old.path,
        params:t.params||old.params,target:t.target||old.target,startedAt:t.startedAt??old.startedAt??Date.now()}
      if(t.phase==='end'||skipped(t))settle(slot,!slot.row)
      status.classList.remove('thinking')
      show()
      if(follow)bottom()
    }
    return {reset,boundary,register,event}
  }
  return {create,heading,outcome}
})()
if(typeof module!=='undefined')module.exports=toolActivity
