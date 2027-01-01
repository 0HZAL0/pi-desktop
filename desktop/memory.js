const memorySuggestions=(()=>{
  const drafts=new Map()
  let sequence=0,received
  function receipts(root=article){
    if(!received||received.id!==chat?.id)return
    const {id,records,shown}=received
    for(const r of records){
      const bar=root.querySelector('.question[data-message-key="'+CSS.escape(r.source)+'"]')?.nextElementSibling
      if(!bar?.classList.contains('message-actions')||shown.get(bar)?.has(r))continue
      const b=button('brain',({merge:'已合并记忆',replace:'已更新记忆'}[r.change]||'已记住')+' · '+r.scope,()=>view(id,r).catch(fail))
      b.className='memory-receipt';b.dataset.tip=r.title
      bar.after(b)
      if(!shown.has(bar))shown.set(bar,new Set())
      shown.get(bar).add(r)
    }
  }
  async function refresh(){
    const id=chat?.id,token=++sequence
    if(received?.id!==id)received=null
    if(id&&panels.has(id))void panels.get(id)()
    if(!id||!chat.title)return
    try{
      const records=await call('memory',{id,op:'receipts'})
      if(token!==sequence||chat?.id!==id)return
      for(const n of article.querySelectorAll('.memory-receipt'))n.remove()
      received={id,records,shown:new WeakMap()}
      receipts()
    }catch(e){if(chat?.id===id&&token===sequence)fail(e)}
  }
  async function view(id,{key,title,body,latest,source,stamp}){
    if(chat.id!==id)return
    if(body==null)return refresh()
    const d=insights.dialog(title,'pref-transfer')
    const undo=button('undo-2','撤销保存',async()=>{
      try{
        await call('memory',{id,op:'undo',key,body,source,stamp})
        d.close();refresh()
      }catch(e){fail(e)}
    })
    d.append(el('p','',body),latest?undo:el('small','','这是当时保存的版本，后续已有修改。'),button('library','管理记忆',()=>{d.close();studio.open('notes')}))
    d.append(button('panel-right','会话记忆',()=>{d.close();panel()}))
    d.showModal()
  }
  function suggest(node,text,open=false,scope){
    drafts.set(chat.id,{source:node.dataset.messageKey,text,scope})
    if(open)return studio.open('memory')
    note('发现一条可保存的记忆')
    by('notice').append(button('bookmark','查看建议',()=>studio.open('memory')))
  }
  const considered=new Set()
  function excluded(text){
    const compact=text.normalize('NFKC').replace(/[\s\p{Cf}_.\-‐‑–—]/gu,'')
    return /[？?\r\n]/.test(text)||/密码|密钥|私钥|口令|验证码|令牌|证件|身份证|护照|银行卡|信用卡|社保号|手机号|token|secret|password|passwd|passphrase|privatekey|apikey|credential|bearer|忘记|撤销|删除|清除/i.test(compact)||
      /(?:不|别|禁止|拒绝|请勿|勿|无需|避免|切勿|莫).{0,16}(?:保存|保留|记|存储|存档|写入|录入|留存|存下|收录|持久化|归档|留下)|(?:don['’]?t|never|donot)(?:save|remember|store|record)/i.test(compact)||
      /临时|暂时|本次|这次|此次|这一次|这一(?:次|轮|条)|本轮|本条|仅限当前|只在当前|仅当前|本会话|当前对话|仅限本|(?:只|仅)(?:限|在|限于)?(?:这|本|当前)(?:个|一)?(?:会话|对话|回复|问题|任务|轮|回答)|justthistime|this(?:turn|message|session)only/i.test(compact)
  }
  async function scan(prior){
    const owner=chat,policy=preferencesUI.active().memoryWrite
    if(policy==='manual')return
    const questions=[...article.querySelectorAll('.question[data-message-key]')]
    const start=prior?questions.findLastIndex(n=>n.dataset.messageKey===prior):-1
    if(prior&&start<0)return
    for(const node of questions.slice(start+1)){
      if(chat!==owner||preferencesUI.active().memoryWrite!==policy)return
      await consider(node,policy)
    }
  }
  async function consider(latest,policy){
    const text=latest?.authored?.trim()
    if(!text||text.length>250||excluded(text))return
    if(!/^(?:请)?(记住|我喜欢|我希望|我偏好|始终|以后请|我的名字是|以后都|我习惯).{2,}$/u.test(text))return
    const owner=chat,id=chat.id,source=latest.dataset.messageKey
    const key=JSON.stringify([id,source])
    if(!source||considered.has(key))return
    considered.add(key)
    if(considered.size>2048)considered.delete(considered.values().next().value)
    const scoped=text.match(/^(?:请)?记住[：:，, ]*(?:在)?(全局|所有模式|当前模式|本模式|当前助手|当前项目)[：:，, ]+(.+)$/)
    try{
      const {choices}=await call('memory',{id,op:'get'})
      if(chat!==owner||preferencesUI.active().memoryWrite!==policy)return
      const label=scoped?.[1]
      const scope=!label?Object.keys(choices).at(-1):['全局','所有模式'].includes(label)?'global':
        label.endsWith('模式')?'mode:'+owner.mode:Object.keys(choices).find(k=>choices[k]===label)
      const body=scoped?.[2]||text
      if(!scope||policy==='ask'||policy==='explicit'&&!scoped||/修改|改为|替换|覆盖|不再|[「“]/.test(text))return suggest(latest,body,false,scope)
      const match=await call('memory',{id,op:'inspect',scope,body,title:'对话偏好'})
      if(owner!==chat||preferencesUI.active().memoryWrite!==policy||match?.duplicate)return
      if(match)return suggest(latest,body,false,scope)
      await call('memory',{op:'add',id,scope,body,title:'对话偏好',source})
      if(owner===chat){drafts.delete(id);refresh()}
    }catch(e){if(owner===chat)fail(e)}
  }
  const panels=new Map()
  function panel(startTab){
    const id=chat.id
    return piWorkspace.previewTab('notes:'+id,'会话记忆','brain',page=>{
      const {node}=page
      node.classList.add('session-notes')
      const search=studio.field('搜索当前范围的记忆或标签')
      const field=el('label','start-search')
      field.append(icon('search'),search)
      const list=el('section','studio-stack')
      let rows=[],revision=0
      function paint(){
        list.replaceChildren()
        const query=search.value.trim().toLowerCase()
        const results=rows.filter(t=>[t.title,t.body,t.scope,...t.tags].some(v=>v?.toLowerCase().includes(query)))
        if(!results.length)list.append(el('small','work-muted',query?'没有匹配的记忆':'当前范围没有已启用的记忆'))
        let index=0
        function more(){
          for(const t of results.slice(index,index+40)){
            const quote=button('quote','引用到草稿',async()=>{
              if(chat.id!==id)return
              try{
                const body=await call('memory',{id,op:'quoteNote',key:t.key,stamp:t.stamp})
                if(chat.id!==id||page.closed)return
                input.value+=(input.value?'\n\n':'')+'参考记忆\n'+body
                input.dispatchEvent(new Event('input',{bubbles:true}));input.focus()
              }catch(e){fail(e);load()}
            })
            const method=({always:'始终带入',smart:'智能调用'})[t.recall]||'仅手动引用'
            const details=settingsDetails(t.title||'记忆',el('small','work-muted',[t.scope,method,...t.tags].join(' · ')),
              el('pre','work-log',t.body),quote)
            details.open=!!query||results.length<=5
            list.append(details)
          }
          index+=40
          if(index<results.length){
            const next=button('chevron-down','显示更多',()=>{next.remove();more()})
            list.append(next)
          }
        }
        more()
      }
      async function load(){
        const seq=++revision
        if(chat?.id!==id||page.closed)return
        try{
          const result=await call('memory',{id,op:'applicable'})
          if(seq!==revision||chat?.id!==id||page.closed)return
          rows=result;paint()
        }catch(e){if(seq===revision)list.replaceChildren(el('small','work-muted',providerError(e)))}
      }
      panels.set(id,load)
      node.addEventListener('close',()=>{if(panels.get(id)===load)panels.delete(id)},{once:true})
      search.oninput=paint
      node.append(el('h4','','会话记忆'),studio.row(button('library','管理全部记忆',()=>studio.open('notes')),
        button('book-open','知识库',()=>studio.open('memory')),button('refresh-cw','刷新',load)),
        el('small','work-muted','显示当前范围内已启用的记忆。智能调用仅在相关时带入。'),field,list)
    },false,'memory',startTab).then(()=>panels.get(id)?.())
  }
  return {scan,refresh,receipts,suggest,drafts,panel}
})()
studio.register('memory','资料',async({panel,api,area,hint,draw,insert,btn,toggle,protect})=>{
  const {field,select,row}=studio
  const call=(op,args)=>api('memory',{op,...args})
  const {choices,items,used,trash,bases,links,docScopes,sources=[]}=await call('get')
  const scope=select('作用域',Object.entries(choices),Object.keys(choices).at(-1))
  const docScope=select('导入目标',Object.entries({...choices,...docScopes}),bases[0]?.scope||scope.value)
  const title=field('记忆名称'),body=field('希望下次引用的内容','','area')
  const update=async(op,arg)=>{await call(op,{scope:scope.value,...arg});memorySuggestions.refresh();await draw()}
  async function importFiles(op){
    const scope=docScope.value
    const web=op==='body'||op==='selection'
    const snapshot=web?await window.piWebDocument(op):null
    if(!panel.isConnected||scope!==docScope.value)return
    const data=await call(web?'webSnapshot':op,{scope,preview:true,...snapshot})
    if(!data)return
    if(!panel.isConnected)return call('discardImport',{token:data.token}).catch(()=>{})
    const {token,items}=data
    const d=insights.dialog('核对导入资料','pref-transfer')
    const selected=new Map(items.filter(t=>!t.duplicate).map(t=>[t.id,null])),error=hint(''),footer=el('footer','')
    const apply=button('check','确认导入',async()=>{
      apply.disabled=true
      try{
        const rows=[...selected].map(([id,replace])=>({id,replace}))
        const r=await call('applyImport',{scope,token,rows})
        d.close();await draw()
        note('新增 '+r.added+' 份，替换 '+r.replaced+' 份')
      }catch(e){error.textContent=providerError(e);refresh()}
    })
    const count=hint('')
    function refresh(){
      count.textContent='已选 '+selected.size+' / '+items.length+' 份 · 完全重复 '+items.filter(t=>t.duplicate).length+' 份'
      apply.disabled=!selected.size
    }
    d.append(hint('目标 · '+(docScopes[scope]||choices[scope])+'。同名文档默认保留独立副本，替换时会保存旧版本。'))
    if(data.skipped.length)d.append(settingsDetails('未导入 · '+data.skipped.length+' 份',el('pre','document-comparison',data.skipped.map(t=>t.name+' · '+t.reason).join('\n'))))
    const page=el('section','studio-stack')
    let start=0
    function drawPage(){
      page.replaceChildren()
      for(const t of items.slice(start,start+40)){
        const details=settingsDetails(t.title+' · '+t.size+' 字',el('p','',t.body+(t.size>t.body.length?'…':'')))
        if(web)details.open=true
        if(t.duplicate)page.append(details,hint('正文相同，自动跳过'))
        else{
          const method=select('处理 '+t.title,[['skip','跳过'],['new',t.same.length?'保存独立副本':'新增文档'],...t.same.map((v,i)=>[v.id,'替换第 '+(i+1)+' 份 · '+v.body])],selected.has(t.id)?selected.get(t.id)||'new':'skip')
          method.onchange=()=>{
            if(method.value==='skip')selected.delete(t.id)
            else selected.set(t.id,method.value==='new'?null:method.value)
            refresh()
          }
          page.append(details,method)
        }
      }
      const prev=button('chevron-left','上一页',()=>{start-=40;drawPage()})
      const next=button('chevron-right','下一页',()=>{start+=40;drawPage()})
      prev.disabled=!start;next.disabled=start+40>=items.length
      if(items.length>40)page.prepend(row(prev,hint('第 '+(start/40+1)+' / '+Math.ceil(items.length/40)+' 页'),next))
      d.scrollTop=0
      refresh()
    }
    d.append(row(button('check','全选可导入项',()=>{for(const t of items)if(!t.duplicate&&!selected.has(t.id))selected.set(t.id,null);drawPage()}),button('x','取消全选',()=>{selected.clear();drawPage()})),page)
    drawPage()
    apply.className='primary';refresh()
    footer.append(count,button(null,'取消',()=>d.close()),apply);d.append(error,footer)
    d.addEventListener('close',()=>call('discardImport',{token}).catch(()=>{}),{once:true})
    d.showModal()
  }
  const name=field('新知识库名称')
  area('知识库',hint('新建后关联当前模式。关闭关联不删除文档，复制后可独立编辑。'),
    row(name,btn('plus','新建',()=>update('baseCreate',{title:name.value}))),
    row(docScope,btn('file-plus','导入文档',()=>importFiles('file')),btn('folder-open','导入文件夹',()=>importFiles('directory'))),
    row(btn('globe','导入网页正文',()=>importFiles('body')),btn('quote','导入网页选区',()=>importFiles('selection'))),
    hint('从内置浏览器当前标签读取一次，正文最多 24000 字。确认后存入所选范围，可能包含私人信息。'),
    btn('rotate-ccw','恢复本会话默认关联',()=>update('baseReset')))
  for(const b of bases){
    const key=b.id
    const details=el('details','')
    details.append(el('summary','',b.name+' · '+b.count+' 份文档'+(b.enabled?' · 使用中':'')))
    const name=field('知识库名称',b.name)
    details.append(btn('hard-drive','版本存储与清理',()=>documentStorage(b,api,draw)))
    const check=(action,s)=>previewSource(call,draw,b,{action,key:s?.id,stamp:s?.stamp})
    details.append(row(btn('file-plus','关联文件',()=>check('file')),btn('folder-open','关联文件夹',()=>check('folder'))))
    const url=field('公开 HTTPS 网页地址')
    details.append(row(url,btn('globe','预览网页',()=>previewSource(call,draw,b,{action:'web',url:url.value.trim()}))),
      hint('仅请求公开网页，不携带登录信息。请使用不含账号、参数或片段的直达地址。'))
    for(const s of sources.filter(s=>s.scope===b.scope)){
      if(s.auto)details.append(btn('pause','停止自动更新 · '+s.path,()=>update('sourceStop',{scope:b.scope,key:s.id,stamp:s.stamp})))
      const status=[s.auto?'每 15 分钟检查':'手动更新',s.count+' 份文档',s.pending?'待确认 '+s.pending+' 项':'',s.issues?'缺失或跳过 '+s.issues+' 项':'',s.error].filter(Boolean).join(' · ')
      details.append(hint(s.path),row(hint(status),btn('refresh-cw','检查更新',()=>check('refresh',s)),
        btn('unlink','解除关联',()=>update('sourceRemove',{scope:b.scope,key:s.id,stamp:s.stamp}))))
    }
    details.append(toggle('本会话使用',b.enabled,on=>update('baseUse',{key,on})))
    for(const [scope,label] of Object.entries(links))
      details.append(toggle('关联'+label,b.links.includes(scope),on=>update('baseLink',{key,scope,on})))
    details.append(name,row(btn('pencil','改名',()=>update('baseRename',{key,title:name.value})),
      btn('copy','复制为独立库',()=>update('baseCopy',{key,title:name.value===b.name?b.name+' 副本':name.value})),
      btn('trash-2','删除知识库',async()=>{if(await ask('eraseBase',b.name+' · '+b.count+' 份文档'))await update('baseDelete',{key})})))
    panel.append(details)
  }
  let context=''
  const query=field('检索关键词',input.value),budget=field('字数上限','3000','number')
  const preview=el('pre',''),use=btn('plus','引用到输入框',()=>insert('参考资料\n'+context))
  use.hidden=true
  let citations=[]
  const attach=btn('paperclip','引用为附件',()=>{
    attachmentUI.add([new File([context],'知识库摘录.txt',{type:'text/plain'})],{private:true,editable:true,citations})
  })
  attach.hidden=true
  const picks=el('div','studio-stack')
  const refresh=async()=>{
    const rows=await call('rank',{q:query.value,budget:budget.value})
    const paint=()=>{
      context=rows.map(t=>t.text).join('\n\n')
      preview.textContent=context||'没有可供引用的资料'
      use.hidden=!context
      citations=rows.map(t=>t.citation).filter(Boolean)
      attach.hidden=!citations.length
      picks.replaceChildren(...rows.map((t,i)=>row(hint((t.doc?'文档':'记忆')+' · '+t.title+' '+t.location),btn('x','移除',()=>{rows.splice(i,1);paint()}))))
    }
    paint()
  }
  query.oninput=budget.oninput=()=>{attach.hidden=use.hidden=true;preview.textContent='';picks.replaceChildren()}
  area('上下文预览',hint('手动引用后仍可编辑。新记忆默认按需传给当前对话模型，旧记忆可单独选择调用方式。'),
    row(query,hint('字数上限'),budget,btn('search','预览',refresh)),preview,picks,row(use,attach))
  const candidate=memorySuggestions.drafts.get(chat.id)
  if(candidate){
    body.value=candidate.text;title.value='对话偏好'
    if(Object.hasOwn(choices,candidate.scope))scope.value=candidate.scope
  }
  async function saveNote(){
    const args={scope:scope.value,title:title.value.trim(),body:body.value,source:candidate?.source}
    if(!args.title||!args.body.trim())throw Error('请填写记忆名称和正文')
    const match=await call('inspect',args)
    if(match?.duplicate)throw Error('同一范围已有相同记忆，无需重复保存')
    async function save(action){
      if(action==='add')await call('add',args)
      else await call('reconcile',{...args,key:match.key,stamp:match.stamp,action})
      memorySuggestions.drafts.delete(chat.id)
      memorySuggestions.refresh();await draw()
    }
    if(!match)return save('add')
    const d=insights.dialog('核对相近记忆','pref-transfer')
    const error=hint('')
    const pick=(label,action)=>button(null,label,async()=>{
      try{await save(action);d.close()}catch(e){error.textContent=providerError(e)}
    })
    d.append(hint(choices[args.scope]+' · 替换和合并会保留原版本。'),el('strong','',match.title),el('p','',match.body),
      el('strong','','新增内容'),el('p','',args.body),error,row(button(null,'取消',()=>d.close()),pick('单独保存','add'),pick('合并','merge'),pick('替换','replace')))
    d.showModal()
  }
  const initial=JSON.stringify([title.value,body.value])
  protect(()=>JSON.stringify([title.value,body.value])!==initial)
  area('记忆与知识库',hint('资料总量 '+used.toLocaleString()+' / 4,000,000 字 · 相同内容自动跳过'),
    row(hint('记忆范围'),scope),title,body,
    row(hint('支持 TXT、MD、CSV、JSON、PDF、DOCX、XLSX。仅提取文本，每份最多 20 万字。'),btn('plus','添加记忆',saveNote)))
  const search=field('筛选资料名称或摘要')
  const filter=select('资料类型',[['all','全部资料'],['notes','记忆'],['docs','文档']])
  const cards=[]
  const apply=()=>{for(const [node,t] of cards)node.hidden=(filter.value!=='all'&&!!t.doc!==(filter.value==='docs'))||!(t.title+' '+t.body).toLowerCase().includes(search.value.trim().toLowerCase())}
  search.oninput=filter.onchange=apply
  if(items.length)panel.append(row(search,filter))
  for(const t of items){
    const content=el('pre','',t.body)
    const detail=btn('file-text','全文',async()=>{content.textContent=await call('view',{key:t.id})})
    const item=area(t.title,hint((choices[t.scope]||docScopes[t.scope])+(t.doc?' · 文档':' · 记忆')),content,
      toggle('参与检索',t.on,()=>update('toggle',{key:t.id,stamp:t.stamp})),row(detail,
        btn('trash-2','删除',async()=>{if(await ask(t.doc?'eraseNote':'trashMemory',t.title))await update('remove',{key:t.id,stamp:t.stamp})})))
    cards.push([item,t])
    if(t.doc)item.append(row(btn('refresh-cw','替换文档',async()=>{
      if(await ask('replaceDocument',t.title))await update('replace',{key:t.id,scope:t.scope,stamp:t.stamp})
    })))
    if(t.doc&&t.revisionCount)item.append(btn('history','文档版本 · '+(t.revisionCount+1),()=>documentHistory(t,call,draw)))
    if(!t.doc){
      const method=select('调用方式',[['manual','仅手动引用'],['smart','智能调用'],['always','始终带入']],t.recall||'manual')
      method.onchange=()=>update('recall',{key:t.id,stamp:t.stamp,body:method.value})
      item.append(row(hint('调用方式'),method))
      if(t.revisionCount)item.append(btn('history','版本历史 · '+t.revisionCount,async()=>{
        const history=await call('history',{key:t.id})
        const d=insights.dialog('版本历史','pref-transfer')
        for(const r of history){
          const entry=el('details','')
          entry.append(el('summary','',new Date(r.at).toLocaleString()+' · '+r.title),el('p','',r.body),
            btn('undo-2','恢复此版本',async()=>{await update('edit',{key:t.id,stamp:t.stamp,title:r.title,body:r.body});d.close()}))
          d.append(entry)
        }
        d.showModal()
      }))
    }
    if(!t.doc)item.append(row(btn('pencil','编辑记忆',async()=>{
      const title=field('记忆名称',t.title),text=field('记忆正文',await call('view',{key:t.id}),'area')
      item.replaceChildren(title,text,row(btn('x','取消',()=>draw()),btn('check','保存修改',()=>update('edit',{key:t.id,stamp:t.stamp,title:title.value,body:text.value}))))
      const before=JSON.stringify([title.value,text.value])
      protect(()=>JSON.stringify([title.value,text.value])!==before)
      title.focus()
    })))
  }
  if(trash.length){
    const list=el('details','')
    list.append(el('summary','','记忆回收站 · '+trash.length))
    for(const t of trash)list.append(row(hint(t.title+' · '+choices[t.scope]),
      btn('undo-2','恢复',()=>update('restore',{key:t.id,stamp:t.stamp})),
      btn('trash-2','彻底删除',async()=>{if(await ask('eraseNote',t.title))await update('purge',{key:t.id,stamp:t.stamp})})))
    panel.append(list)
  }
})
