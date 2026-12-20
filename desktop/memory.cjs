const {randomUUID}=require('node:crypto')
function scopes(c,root){
  return {global:'全局',...(c.mode===0?{['assistant:'+(c.assistantId||'')]:'当前助手'}:
    c.folder!==root?{['project:'+c.mode+':'+c.folder]:'当前项目'}:{})}
}
const {pages,directory,rank}=require('./knowledge.cjs')
function migrateScopes(library,mode,from,to){
  const before='project:'+mode+':'+from
  if(library.notes)library.notes=library.notes.map(t=>t.scope===before?{...t,scope:'project:'+mode+':'+to}:t)
}
function checked(items){
  if(items.reduce((n,t)=>n+t.body.length,0)>4000000)throw Error('本地资料已达到 400 万字上限')
  return items
}
function relevant(items,q,budget){
  return rank(items,q,budget).map(t=>t.text).join('\n\n')
}
function memory({library,owner,persist,pick,root,documents}){
  return async({id,op,scope,title,body,key,q='',budget=3000})=>{
    const c=owner()
    if(id!==c?.id)throw Error('会话已切换')
    const choices=scopes(c,root)
    if(op==='file'||op==='directory'||op==='replace'){
      if(!Object.hasOwn(choices,scope))throw Error('资料范围不存在')
      const selected=await documents(op==='directory'?'folder':'knowledge')
      if(!selected)return
      const files=op==='directory'?await directory(selected):selected
      const imported=[]
      for(const file of files){
        const sections=(await pages(file)).filter(([,s])=>s.trim())
        const body=sections.map(s=>s[1]).join('\n')
        if(!body||body.length>200000)throw Error(file.name+' 无法提取正文或超过 20 万字')
        imported.push({scope,title:file.name,sections,body,id:randomUUID(),on:true,doc:true})
      }
      if(!imported.length)throw Error('没有找到可导入的文本')
      if(owner()?.id!==id)throw Error('会话已切换')
      if(op==='replace'){
        const prior=library.notes||[],doc=prior.find(t=>t.id===key&&t.scope===scope&&t.doc)
        if(!doc||imported.length!==1)throw Error('请选择一份文档，原资料需仍然存在')
        if(prior.some(t=>t.scope===scope&&t.doc&&t.body===imported[0].body))throw Error('相同内容已在当前资料库中')
        persist('notes',checked(prior.map(t=>t===doc?{...imported[0],id:key,on:t.on}:t)))
        return
      }
      const prior=library.notes||[],seen=new Set(prior.filter(t=>t.scope===scope&&t.doc).map(t=>t.body))
      const fresh=imported.filter(t=>!seen.has(t.body)&&seen.add(t.body))
      if(!fresh.length)throw Error('相同内容已在当前资料库中')
      persist('notes',checked([...fresh,...prior]))
      return
    }
    const list=library.notes||[]
    const items=list.filter(t=>Object.hasOwn(choices,t.scope))
    if(op==='get')return {choices,used:list.reduce((n,t)=>n+t.body.length,0),items:items.map(({sections,...t})=>({...t,body:t.body.slice(0,300)}))}
    if(op==='rank')return rank(items,q,Math.max(100,Math.min(20000,Number(budget)||3000)))
    if(op==='edit'){
      const old=items.find(t=>t.id===key)
      if(!old||old.doc||!title.trim()||!body.trim()||body.length>200000)throw Error('请检查记忆名称和正文')
      persist('notes',checked(list.map(t=>t!==old?t:{...t,title:title.trim().slice(0,90),body})))
      return
    }
    if(op==='context')return relevant(items,q,Math.max(100,Math.min(20000,Number(budget)||3000)))
    if(op==='add'||op==='attachment'){
      if(!Object.hasOwn(choices,scope)||!title.trim()||!body.trim()||body.length>200000)throw Error('请填写名称和正文，最多 20 万字')
      if(items.some(t=>t.scope===scope&&t.body===body))throw Error('这条内容已经保存')
      persist('notes',checked([{scope,title:title.trim().slice(0,90),body,id:randomUUID(),on:true,doc:op==='attachment'},...list]))
    }else if(items.some(t=>t.id===key)){
      if(op==='toggle'||op==='remove')persist('notes',list.flatMap(t=>t.id!==key?[t]:op==='remove'?[]:[{...t,on:!t.on}]))
      if(op==='view')return items.find(t=>t.id===key).body
    }
  }
}
module.exports={memory,scopes,relevant,migrateScopes,checked}
