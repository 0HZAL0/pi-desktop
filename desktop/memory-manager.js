studio.register('notes','记忆',async({panel,api,btn,hint,report})=>{
  const {field,row,select}=studio
  const request=(op,args)=>api('memory',{op,...args})
  let items=await request('catalog'),limit=60,results=[],mutating=false
  const chosen=new Set()
  const search=field('搜索名称、全文或标签')
  const scope=select('记忆范围',[['','全部范围'],...new Map(items.map(t=>[t.scope,t.scopeName]))])
  const state=select('记忆状态',[['','全部状态'],['on','已启用'],['off','已停用'],['trash','回收站']])
  const calls={smart:'智能调用',always:'始终带入',manual:'仅手动引用'}
  const recall=select('调用方式',[['','全部调用方式'],...Object.entries(calls)])
  const count=hint(''),bar=el('div','studio-stack memory-batch'),cards=el('div','studio-stack')
  const tag=field('多个标签用逗号分隔')
  const trash=()=>state.value==='trash'
  const update=async(action,list)=>{
    if(mutating||!list.length)return
    mutating=true
    try{
      const rows=list.map(({id,version})=>({id,version}))
      const details=list.length+' 条 · '+[...new Set(list.map(t=>t.scopeName))].join('、')
      if(action==='trash'&&!await ask('trashMemory',details))return
      if(action==='purge'&&!await ask('eraseNote',details))return
      const values=tag.value.split(/[,，]/).map(t=>t.trim()).filter(Boolean)
      await request('batch',{action,rows,values})
      items=await request('catalog')
      chosen.clear();tag.value='';paint()
      memorySuggestions.refresh()
    }finally{mutating=false}
  }
  const selected=()=>results.filter(t=>chosen.has(t.id))
  const act=(icon,label,key)=>btn(icon,label,()=>update(key,selected()))
  const selectAll=btn('check','全选结果',()=>{
    const clear=results.length===chosen.size
    chosen.clear()
    if(!clear)for(const t of results)chosen.add(t.id)
    paint()
  })
  const clear=btn('trash-2','清空回收站',()=>update('purge',items.filter(t=>t.deletedAt)))
  function toolbar(){
    count.textContent=results.length+' 条 · 已选 '+chosen.size
    clear.hidden=!trash()||!items.some(t=>t.deletedAt)
    selectAll.disabled=!results.length
    selectAll.lastChild.textContent=chosen.size&&chosen.size===results.length?'取消全选':'全选结果'
    bar.replaceChildren()
    if(!chosen.size)return
    if(trash())bar.append(row(act('undo-2','恢复','restore'),act('trash-2','彻底删除','purge')))
    else bar.append(
      row(act('check','启用','enable'),act('pause','停用','disable'),act('brain','智能调用','smart'),act('pin','始终带入','always'),act('hand','仅手动','manual'),act('trash-2','删除','trash')),
      row(tag,act('plus','加标签','tag'),act('minus','减标签','untag')))
  }
  function paint(){
    const q=search.value.trim().toLowerCase()
    results=items.filter(t=>!!t.deletedAt===trash()&&(!scope.value||scope.value===t.scope)&&
      (!recall.value||recall.value===t.recall)&&(!state.value||trash()||!!t.on===(state.value==='on'))&&
      [t.title,t.body,...t.tags].some(s=>s.toLowerCase().includes(q)))
    cards.replaceChildren()
    toolbar()
    for(const t of results.slice(0,limit)){
      const box=el('section','studio-stack studio-item')
      const check=el('input','')
      check.type='checkbox';check.checked=chosen.has(t.id);check.ariaLabel='选择 '+t.title
      check.onchange=()=>{if(check.checked)chosen.add(t.id);else chosen.delete(t.id);toolbar()}
      const label=el('label','memory-choice')
      label.append(check,el('strong','',t.title))
      const body=el('pre','',t.body)
      const meta=[t.scopeName,t.on?'已启用':'已停用',calls[t.recall],...t.tags.map(tag=>'#'+tag)]
      if(t.deletedAt)meta.push(new Date(t.deletedAt).toLocaleString())
      box.append(label,hint(meta.join(' · ')),body)
      if(trash())box.append(row(btn('undo-2','恢复',()=>update('restore',[t])),btn('trash-2','彻底删除',()=>update('purge',[t]))))
      else box.append(row(btn('pencil','编辑',()=>editor(t)),btn('trash-2','删除',()=>update('trash',[t])),
        ...(t.revisionCount?[btn('history','版本历史 · '+t.revisionCount,()=>editor(t,true))]:[])))
      cards.append(box)
    }
    if(!results.length)cards.append(hint(trash()?'没有匹配的已删除记忆':'没有匹配的记忆'))
    if(results.length>limit)cards.append(btn('chevron-down','显示更多',()=>{limit+=60;paint()}))
  }
  async function editor(t,history=false){
    const d=insights.dialog(history?'记忆版本历史':'编辑记忆','pref-transfer')
    const error=hint('')
    const submit=async(title,body)=>{
      try{
        await request('manageEdit',{key:t.id,stamp:t.version,title,body})
        items=await request('catalog')
        chosen.clear();paint();memorySuggestions.refresh();d.close()
      }catch(e){error.textContent=providerError(e)}
    }
    if(history){
      const revisions=await request('manageHistory',{key:t.id,stamp:t.version})
      for(const r of revisions)d.append(settingsDetails(new Date(r.at).toLocaleString()+' · '+r.title,el('p','',r.body),
        button('undo-2','恢复此版本',()=>submit(r.title,r.body))))
    }else{
      const title=field('记忆名称',t.title),body=field('记忆正文',t.body,'area')
      body.rows=8
      d.append(title,body,button('check','保存修改',()=>submit(title.value,body.value)))
    }
    d.append(error);d.showModal()
  }
  function filter(){limit=60;chosen.clear();paint()}
  search.oninput=scope.onchange=state.onchange=recall.onchange=filter
  panel.append(hint('管理本机所有记忆。查看其他范围不会将内容带入当前会话。'),search,row(scope,state,recall),
    row(count,selectAll,clear,btn('refresh-cw','刷新',async()=>{items=await request('catalog');filter()})),bar,cards)
  paint()
})

async function documentHistory(t,call,draw){
  const key=t.id
  const {stamp,rows}=await call('documentVersions',{action:'list',key})
  const d=insights.dialog('文档版本 · '+t.title,'pref-transfer')
  const options=rows.map(r=>[String(r.index),(r.index?'第 '+(r.number||rows.length-r.index)+' 版':'当前版本')+' · '+(r.at?new Date(r.at).toLocaleDateString():'日期未知')+' · '+r.size+' 字'])
  const first=formSelect('对比起点',options,'1'),last=formSelect('对比终点',options,'0')
  const result=el('pre','document-comparison'),error=el('small','')
  let serial=0
  async function run(action){
    const rev=++serial,left=+first.value,right=+last.value
    try{
      error.textContent=''
      if(action==='restore'&&!await ask('restoreDocument',rows[left].title))return
      const value=await call('documentVersions',{action,left,right,key,stamp})
      if(rev!==serial)return
      if(action==='restore'){d.close();await draw();return}
      if(action==='view')result.textContent=value
      else result.replaceChildren(...value.map(p=>el(p.added?'ins':p.removed?'del':'span','',(p.added?'＋ ':p.removed?'− ':'')+p.value)))
    }catch(e){error.textContent=providerError(e)}
  }
  const restore=button('undo-2','恢复左侧版本',()=>run('restore'))
  first.onchange=last.onchange=()=>{restore.disabled=first.value==='0';run('diff')}
  d.append(studio.row(first,last),studio.row(button('file-text','查看左侧全文',()=>run('view')),button('file-diff','比较两版',()=>run('diff')),restore),error,result)
  d.showModal()
  await run('diff')
}

function messageCitations(layout){
  const refs=[],seen=new Map()
  for(const list of [layout?.citations,...(Array.isArray(layout?.files)?layout.files.map(f=>f?.citations):[])]){
    if(!Array.isArray(list))continue
    for(const r of list){
      if(!r||typeof r.key!=='string'||typeof r.title!=='string'||typeof r.location!=='string'||typeof r.stamp!=='string')continue
      const identity=JSON.stringify([r.key,r.stamp,r.left,r.right])
      if(!Number.isInteger(r.length)||r.length<1||r.length>1800)continue
      if(!seen.has(identity)){seen.set(identity,refs.length);refs.push(r)}
      else if(r.length>refs[seen.get(identity)].length)refs[seen.get(identity)]=r
    }
  }
  return refs
}
function showCitations(id,refs){
  const d=insights.dialog('知识库引用','pref-transfer')
  const choices=formSelect('引用片段',refs.map((r,i)=>[String(i),[r.title,r.location].filter(Boolean).join(' · ')]),'0')
  const status=el('small',''),content=el('pre','document-comparison')
  let serial=0,latest=false
  const change=button('history','切换至最新版',()=>load(!latest))
  async function load(current){
    const request=++serial
    const {key,stamp,left,right,length}=refs[Number(choices.value)]
    status.textContent='正在查找原文…'
    content.replaceChildren()
    change.hidden=true
    try{
      const entry=await call('memory',{id,op:'openCitation',key,stamp,left,right,length,action:current?'latest':'original'})
      if(request!==serial||!d.open||chat.id!==id)return
      latest=current
      change.hidden=!entry.changed
      change.textContent=current?'返回引用版本':'切换至最新版'
      status.textContent=(current?'最新版':'引用版本')+' · 第 '+entry.version+' / '+entry.total+' 版'+(entry.at?' · '+new Date(entry.at).toLocaleString():'')
      if(entry.start<0){
        content.textContent=entry.body
        status.textContent+=' · 未定位到相同段落'
      }else{
        const end=entry.start+entry.length,mark=el('mark','',entry.body.slice(entry.start,end))
        content.append(entry.body.slice(0,entry.start),mark,entry.body.slice(end))
        requestAnimationFrame(()=>{if(mark.isConnected)mark.scrollIntoView({block:'center'})})
      }
    }catch(e){if(request===serial)status.textContent=providerError(e)}
  }
  choices.onchange=()=>load(false)
  d.append(choices,studio.row(status,change),content)
  d.showModal()
  load(false)
}

async function previewSource(call,draw,base,options){
  const scope=base.scope
  const plan=await call('sourcePreview',{scope,...options})
  if(!plan)return
  const {token,changes,skipped}=plan
  const d=insights.dialog(plan.web?'检查网页来源':'检查本地来源','pref-transfer')
  const selected=new Set(),error=el('small',''),count=el('small','')
  const check=(label,on,change)=>{
    const node=el('label','studio-row'),box=el('input','')
    box.type='checkbox';box.checked=on;box.onchange=()=>change(box.checked)
    node.append(box,el('span','',label))
    return node
  }
  const fresh=check('自动纳入文件夹中后续新增的文件',plan.includeNew,v=>plan.includeNew=v)
  const existingCopy=changes.some(c=>c.attach)
  let link=!plan.web||!!options.key||existingCopy
  const associate=check('关联该网页，允许以后手动检查更新',link,v=>{
    link=v
    if(!v){plan.auto=false;auto.querySelector('input').checked=false}
    show()
  })
  associate.hidden=!plan.web||!!options.key||existingCopy
  function show(){fresh.hidden=!plan.folder||!plan.auto;auto.hidden=!link}
  const auto=check('应用运行时，每 15 分钟自动更新所选来源',plan.auto,v=>{plan.auto=v;show()})
  show()
  const list=el('section','studio-stack')
  const apply=button('check',options.key?'应用更新':plan.web?'确认保存':'确认关联',async()=>{
    apply.disabled=true
    try{
      const n=await call('sourceApply',{scope,token,link,rows:[...selected],on:plan.auto,includeNew:plan.includeNew})
      d.close();await draw();note('已更新 '+n+' 份文档')
    }catch(e){error.textContent=providerError(e);refresh()}
  })
  function refresh(){
    count.textContent='已选 '+selected.size+' / '+changes.length
    apply.disabled=!options.key&&!selected.size&&!plan.folder
  }
  for(const item of changes){
    if(!item.conflict)selected.add(item.id)
    const title=item.attach?'关联已保存的相同正文 · '+item.name:(item.existing?'更新':'新增')+' · '+item.name+(item.conflict?' · 本地同名或已修改，需确认':'')
    list.append(check(title,!item.conflict,v=>{if(v)selected.add(item.id);else selected.delete(item.id);refresh()}),
      settingsDetails('预览内容',el('pre','document-comparison',item.preview)))
  }
  if(!changes.length)list.append(el('small','','没有待更新的正文'))
  if(skipped.length)list.append(settingsDetails('缺失或跳过 · '+skipped.length,el('pre','document-comparison',skipped.map(s=>s.name+' · '+s.reason).join('\n'))))
  d.classList.add('source-preview')
  d.append(el('strong','',base.name),el('small','',plan.path),el('small','',plan.web?(existingCopy?'已有相同副本。勾选后可手动检查更新，不会新增文档。':options.key?'':'默认仅保存副本。')+'开启自动更新后会定期访问此地址，更新影响所有关联会话。读取失败保留原文。':'只读取本地来源。更新保留历史版本，文件缺失时保留已入库的内容。'),list,associate,auto,fresh,error,
    studio.row(count,button(null,'取消',()=>d.close()),apply))
  d.addEventListener('close',()=>call('sourceDiscard',{token,scope}).catch(()=>{}),{once:true})
  refresh()
  d.showModal()
}

async function documentStorage(base,api,draw){
  const send=(action,args)=>api('documentStorage',{scope:base.scope,action,...args})
  const d=insights.dialog('版本存储与清理','pref-transfer')
  const body=el('section','studio-stack'),error=el('small','')
  d.append(body,error)
  const fmt=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(2)+' MB'
  let dirty=false,waiting=false
  d.addEventListener('close',()=>{if(dirty)draw().catch(fail)},{once:true})
  d.showModal()
  async function execute(fn){
    if(waiting||!d.open)return
    waiting=true;body.inert=true;error.textContent=''
    try{
      if(fn){
        if(await fn()===false)return
        dirty=true
        if(!d.open){await draw();return}
      }
      const data=await send('list')
      if(d.open)render(data)
    }catch(e){
      error.textContent=providerError(e)
      body.replaceChildren(button('refresh-cw','重新检查',()=>execute()))
    }finally{waiting=false;body.inert=false}
  }
  function render({rows,bytes,policies,expected,rule,total,limit,disk}){
    const selected=new Map()
    const quota=studio.field('全部知识库容量上限（MB）',String(limit),'number')
    quota.min=0;quota.max=4096;quota.step=1
    const saveQuota=button('check','保存上限',()=>execute(async()=>{
      const value=quota.valueAsNumber
      if(value===limit)return false
      await send('quota',{expected,limit:value})
    }))
    const filter=formSelect('历史版本保留策略',Object.entries(policies),rule)
    const set=button('check','保存策略',()=>execute(async()=>{
      if(filter.value===rule)return false
      if(filter.value!=='all'&&!await ask('retainDocuments',base.name+' · '+policies[filter.value]))return false
      await send('policy',{expected,rule:filter.value})
    }))
    const count=el('small','')
    let revision=0,estimateTimer
    const remove=button('trash-2','清理选中版本',()=>execute(async()=>{
      if(!await ask('cleanDocuments',base.name+' · '+count.textContent))return false
      await send('clean',{expected,selected:[...selected.keys()]})
    }))
    const update=()=>{
      const byDocument=new Map()
      let saved=0
      for(const r of selected.values()){
        const n=(byDocument.get(r.key)||0)+1
        byDocument.set(r.key,n)
        saved+=r.saved-(n===1?r.overhead:0)-(n===r.count?1:0)
      }
      count.textContent='已选 '+selected.size+' 版 · '+(saved<0?'编号补全后增加 ':'预计释放 ')+fmt(Math.abs(saved))
      clearTimeout(estimateTimer);revision++
      remove.disabled=!selected.size
      if(disk?.enabled&&selected.size){
        const seq=revision
        remove.disabled=true
        count.textContent='核算共享内容…'
        estimateTimer=setTimeout(()=>send('estimate',{expected,selected:[...selected.keys()]}).then(n=>{
          if(seq!==revision||!selected.size)return
          count.textContent='已选 '+selected.size+' 版 · 预计释放 '+fmt(Math.max(0,n))
          remove.disabled=false
        }).catch(e=>{if(seq===revision)count.textContent=providerError(e)}),250)
      }
    }
    update()
    const list=el('div','document-storage')
    if(!rows.length)list.append(el('small','','暂无历史版本'))
    for(const r of rows){
      const line=el('div','studio-row'),pick=el('input','')
      pick.type='checkbox';pick.disabled=!!r.reason;pick.ariaLabel='选择 '+r.title+' 第 '+r.number+' 版'
      pick.onchange=()=>{if(pick.checked)selected.set(r.tag,r);else selected.delete(r.tag);update()}
      const note=[r.at?new Date(r.at).toLocaleDateString():'日期未知',fmt(r.size),r.reason||(r.expired?'待自动清理':'')].filter(Boolean).join(' · ')
      const text=el('span','',r.title+' · 第 '+r.number+' 版')
      text.append(el('small','',note))
      line.append(pick,text,button('pin',r.reason==='手动保留'?'取消保留':'保留',()=>execute(()=>send('keep',{expected,key:r.key,index:r.index}))))
      list.append(line)
    }
    const migrate=local=>execute(async()=>{
      if(!await ask('migrateDocs',local?'应用索引内去重':'选择目录并创建独立的 Pi-Knowledge 子目录'))return false
      return (await send('migrate',{expected,local}))!==undefined
    })
    const location=settingsDetails('存储位置与去重',el('small','',disk.dir||'应用数据目录 · '+(disk.enabled?'已去重':'原有索引')),
      el('small','','索引文件（含会话配置） '+fmt(disk.indexBytes)+' · 外部正文文件 '+fmt(disk.fileBytes)),
      el('small','','按内容共享副本，修改互不影响。切换前请备份。外部目录不可用时应用将停止加载，原目录保留迁移前的副本。'),
      studio.row(button('hard-drive','在应用内去重',()=>migrate(true)),button('folder','更改目录',()=>migrate(false))))
    if(disk.enabled)location.querySelector('.details-panel').append(button('undo-2','恢复原版索引格式',()=>execute(async()=>{
      if(!await ask('restoreDocs','恢复兼容旧版的索引，独立副本将分别保存。'))return false
      await send('migrate',{expected,legacy:true})
    })))
    location.hidden=disk.portable
    body.replaceChildren(el('strong','',base.name+' · 文档原始记录 '+fmt(bytes)),location,
      el('small','','容量按文档存储字节统计，共享内容只计算一次。当前版本、手动保留和消息引用不会自动清理。'),
      studio.row(filter,set),list,studio.row(count,remove),
      settingsDetails('容量上限 · 所有知识库共用 '+fmt(total),
        el('small','','单位 MB，0 表示不另设容量上限。超限时暂停新增，仍可检索。原有资料总字数限制继续生效。'),
        studio.row(quota,saveQuota)))
  }
  body.append(el('small','','正在核对历史会话引用…'))
  await execute()
}
