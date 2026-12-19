const memorySuggestions=(()=>{
  const drafts=new Map()
  const scope=()=>chat.mode?'project.'+chat.mode+'.'+chat.folder:'assistant.'+(chat.assistantId||'default')
  const enabled=()=>localStorage.getItem('suggest.'+scope())==='1'
  function scan(){
    if(!enabled())return
    const latest=[...article.querySelectorAll('.question')].at(-1)
    const text=latest?.textContent.match(/(?:记住|我喜欢|我希望|我偏好|请始终|以后请|我的名字是)[^。！\n]{2,250}/u)?.[0]
    if(!text)return
    drafts.set(chat.id,text)
    note('发现一条可保存的记忆')
    by('notice').append(button('bookmark','查看建议',()=>studio.open('memory')))
  }
  return {scan,enabled,drafts,set(v){localStorage.setItem('suggest.'+scope(),v?'1':'0');if(!v)drafts.delete(chat.id)}}
})()
studio.register('memory','资料',async({panel,api,area,hint,draw,insert,btn,toggle})=>{
  const {field,select,row}=studio
  const call=(op,args)=>api('memory',{op,...args})
  const {choices,items}=await call('get')
  const scope=select('作用域',Object.entries(choices),Object.keys(choices).at(-1))
  const title=field('记忆名称'),body=field('希望下次引用的内容','','area')
  const update=async(op,arg)=>{await call(op,{scope:scope.value,...arg});await draw()}
  let context=''
  const query=field('检索关键词',input.value),budget=field('字数上限','3000','number')
  const preview=el('pre',''),use=btn('plus','引用到输入框',()=>insert('参考资料\n'+context))
  use.hidden=true
  const picks=el('div','studio-stack')
  const refresh=async()=>{
    const rows=await call('rank',{q:query.value,budget:budget.value})
    const paint=()=>{
      context=rows.map(t=>t.text).join('\n\n')
      preview.textContent=context||'没有可供引用的资料'
      use.hidden=!context
      picks.replaceChildren(...rows.map((t,i)=>row(hint((t.doc?'文档':'记忆')+' · '+t.title+' '+t.location),btn('x','移除',()=>{rows.splice(i,1);paint()}))))
    }
    paint()
  }
  query.oninput=budget.oninput=()=>{use.hidden=true;preview.textContent='';picks.replaceChildren()}
  area('上下文预览',hint('仅检索已启用的本地资料。引用后仍可编辑，不自动加入对话。'),
    row(query,hint('字数上限'),budget,btn('search','预览',refresh)),preview,picks,row(use))
  const candidate=memorySuggestions.drafts.get(chat.id)
  if(candidate){body.value=candidate;title.value='对话偏好'}
  area('记忆与知识库',toggle('自动提取偏好建议 · 保存前确认',memorySuggestions.enabled(),v=>{memorySuggestions.set(v);draw()}),
    row(scope,btn('file-plus','导入文档',()=>update('file')),btn('folder-open','代码目录',()=>update('directory'))),title,body,
    row(hint('支持 TXT、MD、CSV、JSON、PDF、DOCX、XLSX。仅提取文本，每份最多 20 万字。'),btn('plus','添加记忆',async()=>{await call('add',{scope:scope.value,title:title.value,body:body.value});memorySuggestions.drafts.delete(chat.id);await draw()})))
  for(const t of items){
    const content=el('pre','',t.body)
    const detail=btn('file-text','全文',async()=>{content.textContent=await call('view',{key:t.id})})
    const item=area(t.title,hint(choices[t.scope]+(t.doc?' · 文档':' · 记忆')),content,
      toggle('参与检索',t.on,()=>update('toggle',{key:t.id})),row(detail,
        btn('trash-2','删除',async()=>{if(await ask('eraseNote',t.title))await update('remove',{key:t.id})})))
    if(!t.doc)item.append(row(btn('pencil','编辑记忆',async()=>{
      const title=field('记忆名称',t.title),text=field('记忆正文',await call('view',{key:t.id}),'area')
      item.replaceChildren(title,text,row(btn('x','取消',()=>draw()),btn('check','保存修改',()=>update('edit',{key:t.id,title:title.value,body:text.value}))))
      title.focus()
    })))
  }
})
