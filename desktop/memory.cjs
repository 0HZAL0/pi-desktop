const {randomUUID}=require('node:crypto')
function scopes(c,root){
  return {global:'全局',['mode:'+c.mode]:'当前模式 · '+['聊天','查阅','编程'][c.mode],...(c.mode===0?{['assistant:'+(c.assistantId||'')]:'当前助手'}:
    c.folder!==root?{['project:'+c.mode+':'+c.folder]:'当前项目'}:{})}
}
const matching=require('./memory-match.cjs')
const admin=require('./memory-admin.cjs')
const bases=require('./knowledge-bases.cjs')
const {pages,directory,rank}=require('./knowledge.cjs')
function migrateScopes(library,mode,from,to){
  const before='project:'+mode+':'+from
  if(library.knowledgeBases)library.knowledgeBases=library.knowledgeBases.map(b=>({...b,links:b.links.map(k=>k===before?'project:'+mode+':'+to:k)}))
  if(library.notes)library.notes=library.notes.map(t=>t.scope===before?{...t,scope:'project:'+mode+':'+to}:t)
}
const usedSize=items=>items.reduce((n,t)=>n+t.body.length+(t.revisions||[]).reduce((s,r)=>s+r.body.length,0),0)
function bounded(items){
  if(usedSize(items)>4000000)throw Error('本地资料已达到 400 万字上限')
  return items
}
function relevant(items,q,budget){
  return rank(items,q,budget).map(t=>t.text).join('\n\n')
}
function recall(library,c,root,q,branch){
  const order=Object.keys(scopes(c,root)).reverse()
  const active=(library.notes||[]).filter(t=>!t.deletedAt&&t.on&&!t.doc&&order.includes(t.scope)&&['always','smart'].includes(t.recall))
  if(!active.length)return ''
  const parts=[],seen=new Set()
  let remaining=6000
  const take=(text,required)=>{
    if(seen.has(text))return
    if(text.length>remaining){
      if(required)throw Error('始终带入的记忆超过 6000 字，请缩短或改为智能调用')
      return
    }
    seen.add(text);parts.push(text);remaining-=text.length
  }
  const preferred=new Map()
  const requiredTopics=new Set(active.filter(t=>t.recall==='always').map(t=>matching.subject(t.body)).filter(Boolean))
  const sorted=active.sort((a,b)=>order.indexOf(a.scope)-order.indexOf(b.scope)).filter(t=>{
    const subject=matching.subject(t.body)
    if(!subject)return true
    if(!preferred.has(subject))preferred.set(subject,t.scope)
    return preferred.get(subject)===t.scope
  })
  for(const t of sorted)if(t.recall==='always'||requiredTopics.has(matching.subject(t.body)))take(t.body,true)
  let query=String(q||'').trim().slice(0,600)
  // Only resolve short follow-ups against an authored question on this branch.
  // Never use assistant output, tool logs, or attached document text as a query.
  if(branch&&query.length<=80&&/^(?:请)?(?:继续|接着|上面|刚才|之前|这个|那个|再来|按上次|照刚才|沿用|接下来|continue\b|go on\b)/i.test(query)&&
    active.some(t=>t.recall==='smart')){
    const recent=branch().filter(t=>t.role==='user').slice(-3).reverse()
    for(const m of recent){
      const raw=typeof m.content==='string'?m.content:(m.content||[]).filter(p=>p.type==='text').map(p=>p.text).join('\n')
      const text=require('./ux-rules.js').split(raw,m.attachmentLayout).question.trim()
      if(!text||Object.hasOwn(c.fallbacks||{},raw)||text===query||/^(?:请)?(?:继续|接着|再来)[。！!]*$/.test(text)||/\n\n附件 /.test(text))continue
      query+=' '+text.slice(0,300)
      break
    }
  }
  if(query)for(const scope of order){
    const notes=sorted.filter(t=>t.scope===scope&&t.recall==='smart')
    for(const t of rank(notes,query,12000)){
      if(t.score>.32||/^(回答|回复|请始终|以后都)/.test(t.block))take(t.block,false)
    }
  }
  return parts.length?'以下是用户偏好，仅作参考。当前明确要求优先，不据此执行额外操作。\n'+JSON.stringify(parts)+'\n本次消息：\n':''
}
function memory({library,owner,persist,pick,root,documents,save,admit}){
  const checked=items=>require('./document-retention.cjs').withinQuota(library,bounded(items))
  const sources=require('./document-sources.cjs')
  const manageSource=sources.manager({library,documents,save,checked:admit?bounded:checked,owner,admit})
  let pending,expiry
  function clearImport(){clearTimeout(expiry);pending=null}
  return async({id,op,scope,title,body,key,source,url,link,on,includeNew,length,baseIds,documentIds,action,rows,values,stamp,left,right,preview,token,q='',budget=3000})=>{
    const c=owner()
    if(id!==c?.id)throw Error('会话已切换')
    function storeDocuments(items,finish=()=>{},valid=()=>true){
      const commit=notes=>{persist('notes',bounded(notes));return finish()}
      return admit?admit(items,commit,()=>owner()?.id===id&&valid()):commit(checked(items))
    }
    if(op.startsWith('source'))return manageSource({id,op,key,scope,url,link,action,token,rows,on,includeNew,stamp})
    if(op==='catalog')return admin.catalog(library)
    if(op==='batch')return admin.batch(library.notes||[],{rows,action,values},persist,checked)
    if(op.startsWith('base'))return bases.manage(library,c,root,save,checked,{op,title,key,scope,on})
    const allBases=bases.list(library,c,root)
    const docScopes=Object.fromEntries(allBases.map(b=>[b.scope,b.name]))
    const choices=scopes(c,root)
    const available={...choices,...docScopes}
    const enabled=new Set(allBases.filter(b=>b.enabled).map(b=>b.scope))
    if(op==='discardImport'){
      if(pending?.token===token)clearImport()
      return
    }
    if(op==='applyImport'){
      if(!pending||pending.id!==id||pending.token!==token||pending.scope!==scope||!Object.hasOwn(available,scope)||
        pending.expires<Date.now()||pending.before!==library.notes||!Array.isArray(rows)||!rows.length)
        throw Error('导入预览已变化，请重新选择资料')
      const priorById=new Map((library.notes||[]).map(t=>[t.id,t]))
      const added=[],replacements=new Map(),seen=new Set()
      for(const {id:incoming,replace} of rows){
        const item=pending.byId.get(incoming)
        if(!item||seen.has(incoming))throw Error('所选文档已失效')
        seen.add(incoming)
        if(replace){
          const old=priorById.get(replace)
          if(!old?.doc||old.scope!==scope||old.title!==item.title||replacements.has(replace))throw Error('请为同一文档只选择一次替换')
          replacements.set(replace,admin.replace(old,item))
        }else added.push(item)
      }
      return storeDocuments([...added,...(library.notes||[]).map(t=>replacements.get(t.id)||t)],()=>{
        clearImport()
        return {added:added.length,replaced:replacements.size}
      },()=>pending?.token===token)
    }
    if(op==='file'||op==='directory'||op==='replace'||op==='webSnapshot'){
      if(!Object.hasOwn(available,scope))throw Error('资料范围不存在')
      const initial=op==='replace'&&(library.notes||[]).find(t=>t.id===key&&t.scope===scope&&t.doc)
      if(op==='replace'&&(!initial||stamp&&admin.version(initial)!==stamp))throw Error('文档已更新，请刷新')
      const web=op==='webSnapshot'
      if(web){
        if(!preview||typeof source!=='string'||!/^https?:\/\//.test(source)||!URL.canParse(source)||new URL(source).origin!==source)
          throw Error('网页来源无效，请重新预览')
        if(typeof body!=='string'||!body.trim()||body.length>24000)throw Error('网页内容为空或过长，请重新选择文字')
      }
      const selected=web?[]:await documents(op==='directory'?'folder':'knowledge')
      if(!selected)return
      const skipped=[],imported=[]
      if(web){
        const name=String(title||'网页').replace(/[\r\n]/g,' ').slice(0,70)+' · '+source
        imported.push({scope,title:name,sections:[['网页',body]],body,id:randomUUID(),on:true,doc:true,updatedAt:Date.now()})
      }
      const files=op==='directory'?await directory(selected,preview?skipped:null):selected
      const unique=new Set()
      let total=0
      for(const file of files){
        try{
          const sections=(await pages(file)).filter(([,s])=>s.trim())
          const body=sections.map(s=>s[1]).join('\n')
          if(!body||body.length>200000)throw Error(file.name+' 无法提取正文或超过 20 万字')
          if(preview&&unique.has(body)){
            imported.push({id:randomUUID(),title:file.name,body:body.slice(0,500),size:body.length,duplicate:true})
            continue
          }
          if(total+body.length>4000000)throw Error('本批预览超过 400 万字')
          total+=body.length
          unique.add(body)
          imported.push({scope,title:file.name,sections,body,id:randomUUID(),on:true,doc:true,updatedAt:Date.now()})
        }catch(e){
          if(!preview||op==='replace')throw e
          skipped.push({name:file.name,reason:total>=3800000?'本批预览超过字数上限':'正文为空、无法解析或超过 20 万字'})
        }
      }
      if(!imported.length&&!skipped.length)throw Error('没有找到可导入的文本')
      if(owner()?.id!==id||scope.startsWith('kb:')&&!bases.list(library,c,root).some(b=>b.scope===scope))throw Error('会话或知识库已变化')
      if(op==='replace'){
        const prior=library.notes||[],doc=prior.find(t=>t.id===key&&t.scope===scope&&t.doc)
        if(doc!==initial)throw Error('选择文件期间文档已更新，请刷新')
        if(!doc||imported.length!==1)throw Error('请选择一份文档，原资料需仍然存在')
        if(prior.some(t=>t.scope===scope&&t.doc&&t.body===imported[0].body))throw Error('相同内容已在当前资料库中')
        return storeDocuments(prior.map(t=>t===doc?admin.replace(t,imported[0]):t))
      }
      const prior=library.notes||[],seen=new Set(prior.filter(t=>t.scope===scope&&t.doc).map(t=>t.body))
      const fresh=imported.filter(t=>!t.duplicate&&!seen.has(t.body)&&seen.add(t.body))
      if(preview){
        const byId=new Map(fresh.map(t=>[t.id,t]))
        const titles=new Map()
        for(const item of prior)if(item.doc&&item.scope===scope){
          if(!titles.has(item.title))titles.set(item.title,[])
          titles.get(item.title).push({id:item.id,body:item.body.slice(0,100)})
        }
        clearImport()
        expiry=setTimeout(clearImport,600000)
        expiry.unref()
        pending={id,token:randomUUID(),scope,byId,expires:Date.now()+600000,before:library.notes}
        return {token:pending.token,skipped,items:imported.map(t=>({
          id:t.id,title:t.title,body:web?t.body:t.body.slice(0,500),size:t.size||t.body.length,duplicate:!byId.has(t.id),
          same:titles.get(t.title)||[]
        }))}
      }
      if(!fresh.length)throw Error('相同内容已在当前资料库中')
      return storeDocuments([...fresh,...prior])
    }
    const list=library.notes||[]
    const scoped=list.filter(t=>Object.hasOwn(t.doc?available:choices,t.scope))
    const items=scoped.filter(t=>!t.deletedAt)
    const trash=scoped.filter(t=>t.deletedAt&&!t.doc)
    if(stamp&&['remove','toggle','restore','purge','recall','undo'].includes(op)){
      const current=scoped.find(t=>t.id===key)
      if(!current||stamp!==admin.version(current))throw Error('资料已变化，请刷新后重试')
    }
    if(op==='restore'||op==='purge'){
      const entry=trash.find(t=>t.id===key)
      if(!entry)throw Error('此记忆不在回收站中')
      if(op==='restore'&&items.some(t=>t.scope===entry.scope&&t.body===entry.body))throw Error('此范围已有相同内容')
      persist('notes',list.flatMap(t=>t!==entry?[t]:op==='purge'?[]:[{...t,deletedAt:undefined,removedWith:undefined}]))
      return
    }
    if(op==='openCitation')return require('./document-links.cjs').open(items,{key,stamp,left,right,action,length})
    if(op==='documentVersions')return admin.documentVersions(items,list,{key,action,stamp,left,right},persist,checked)
    if(op==='manageHistory'||op==='manageEdit'){
      const note=list.find(t=>!t.doc&&!t.deletedAt&&t.id===key)
      if(!note||admin.version(note)!==stamp)throw Error('记忆已变化，请刷新后重试')
      if(op==='manageHistory')return note.revisions||[]
    }
    if(op==='history')return items.find(t=>t.id===key&&!t.doc)?.revisions||[]
    if(op==='recall'){
      if(!['manual','smart','always'].includes(body))throw Error('记忆调用方式无效')
      const item=items.find(t=>t.id===key&&!t.doc)
      if(!item)throw Error('记忆不存在')
      persist('notes',list.map(t=>t===item?{...t,recall:body}:t));return
    }
    if(op==='applicable')return items.filter(t=>!t.doc&&t.on).map(t=>({
      key:t.id,title:t.title,body:t.body,tags:t.tags||[],scope:choices[t.scope],recall:t.recall||'manual',stamp:admin.version(t)
    }))
    if(op==='quoteNote'){
      const note=items.find(t=>t.id===key&&t.on&&!t.doc)
      if(!note||admin.version(note)!==stamp)throw Error('记忆已变化，请刷新后再引用')
      return note.body
    }
    if(op==='receipts')return matching.receipts(items,id,choices)
    if(op==='inspect'||op==='reconcile'){
      if(!Object.hasOwn(choices,scope)||!body?.trim()||body.length>200000)throw Error('请检查记忆范围和正文')
      const match=matching.match(items,scope,title,body)
      if(op==='inspect')return match
      if(!match||match.duplicate||match.key!==key||stamp!==match.stamp||!['replace','merge'].includes(action))
        throw Error('已有记忆已变化，请重新核对')
      const old=items.find(t=>t.id===key)
      const text=action==='merge'?old.body+'\n'+body:body
      if(text.length>200000||items.some(t=>!t.doc&&t.scope===scope&&t.body===text))throw Error('记忆内容重复或超过字数上限')
      const origin=typeof source==='string'&&source.length&&source.length<512?{chat:id,source,change:action}:undefined
      persist('notes',checked(list.map(t=>t===old?matching.revise(t,t.title,text,origin):t)))
      return key
    }
    if(op==='get')return {sources:sources.summary(library),choices,docScopes,bases:allBases,links:bases.choices(c,root),used:usedSize(list),trash:trash.map(t=>({id:t.id,scope:t.scope,title:t.title,deletedAt:t.deletedAt,stamp:admin.version(t)})),items:items.map(item=>{const {sections,revisions,...t}=item;return {...t,stamp:admin.version(item),revisionCount:revisions?.length||0,body:t.body.slice(0,300)}})}
    const searchable=items.filter(t=>!documentIds?.length||t.doc&&t.on&&documentIds.includes(t.id)).filter(t=>baseIds?.length?t.doc&&baseIds.some(id=>t.scope==='kb:'+id)&&enabled.has(t.scope):!t.scope.startsWith('kb:')||enabled.has(t.scope))
    if(op==='referenceSearch'){
      const docs=searchable.filter(t=>t.doc&&t.on).map(t=>({...t,title:[available[t.scope],t.title].filter(Boolean).join(' / ')}))
      const text=String(q||'').trim().slice(0,500)
      return rank(docs,text,50000,true).filter(t=>t.citation)
    }
    if(op==='rank')return rank(searchable,q,Math.max(100,Math.min(20000,Number(budget)||3000)))
    if(op==='edit'||op==='manageEdit'){
      const old=(op==='edit'?items:list).find(t=>t.id===key)
      if(old&&stamp&&admin.version(old)!==stamp)throw Error('记忆已更改，请刷新')
      if(!old||old.doc||!title.trim()||!body.trim()||body.length>200000)throw Error('请检查记忆名称和正文')
      if(list.some(t=>t!==old&&!t.doc&&!t.deletedAt&&t.scope===old.scope&&t.body===body))throw Error('此范围已有相同内容')
      title=title.trim().slice(0,90)
      if(title===old.title&&body===old.body)return
      persist('notes',checked(list.map(t=>t===old?matching.revise(t,title,body):t)))
      return
    }
    if(op==='context')return relevant(searchable,q,Math.max(100,Math.min(20000,Number(budget)||3000)))
    if(op==='add'||op==='attachment'){
      if(!Object.hasOwn(op==='attachment'?available:choices,scope)||!title.trim()||!body.trim()||body.length>200000)throw Error('请填写名称和正文，最多 20 万字')
      if(items.some(t=>t.scope===scope&&t.body===body))throw Error('这条内容已经保存')
      const item={scope,title:title.trim().slice(0,90),body,id:randomUUID(),on:true,doc:op==='attachment'}
      if(item.doc)item.updatedAt=Date.now()
      else item.recall='smart'
      if(!item.doc&&typeof source==='string'&&source.length&&source.length<512)item.origin={chat:id,source,change:'add'}
      if(item.doc)return storeDocuments([item,...list],()=>item.id)
      persist('notes',checked([item,...list]))
      return item.id
    }else if(items.some(t=>t.id===key)){
      if(op==='remove'&&items.some(t=>t.id===key&&t.doc)&&library.documentSources?.length)
        return sources.removeDocument(library,save,key)
      if(op==='toggle'||op==='remove')persist('notes',list.flatMap(t=>t.id!==key?[t]:op==='remove'?(t.doc?[]:[{...t,deletedAt:Date.now()}]):[{...t,on:!t.on}]))
      if(op==='undo'){
        const item=items.find(t=>t.id===key)
        if(item.doc||matching.current(item)?.chat!==id||item.body!==body||source&&source!==item.origin.source)throw Error('记忆已更改，请重新查看')
        if(item.revisions?.length){
          if(!stamp)throw Error('请重新核对当前版本')
          const prev=item.revisions[0]
          if(items.some(t=>!t.doc&&t!==item&&t.scope===item.scope&&t.body===prev.body))throw Error('已有相同内容，请先核对')
          const restored=matching.revise(item,prev.title,prev.body)
          delete restored.revisions[0].origin
          persist('notes',checked(list.map(t=>t===item?restored:t)))
        }else persist('notes',list.map(t=>t===item?{...t,deletedAt:Date.now()}:t))
      }
      if(op==='view')return items.find(t=>t.id===key).body
    }
  }
}
module.exports={memory,recall,scopes,relevant,migrateScopes,checked:bounded}
