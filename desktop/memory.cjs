const {randomUUID}=require('node:crypto')
function scopes(c,root){
  return {global:'全局',...(c.mode===0?{['assistant:'+c.assistantId]:'当前助手'}:
    c.folder!==root?{['project:'+c.mode+':'+c.folder]:'当前项目'}:{})}
}
const {pages,directory,rank}=require('./knowledge.cjs')
function relevant(items,q,budget){
  return rank(items,q,budget).map(t=>t.text).join('\n\n')
}
function memory({library,owner,persist,pick,root,documents}){
  return async({id,op,scope,title,body,key,q='',budget=3000})=>{
    const c=owner()
    if(id!==c?.id)throw Error('会话已切换')
    const choices=scopes(c,root)
    if(op==='file'||op==='directory'){
      if(!Object.hasOwn(choices,scope))throw Error('资料范围不存在')
      const selected=await documents(op==='file'?'knowledge':'folder')
      if(!selected)return
      const files=op==='file'?selected:await directory(selected)
      const imported=[]
      for(const file of files){
        const sections=(await pages(file)).filter(([,s])=>s.trim())
        const body=sections.map(s=>s[1]).join('\n')
        if(!body||body.length>200000)throw Error(file.name+' 无法提取正文或超过 20 万字')
        imported.push({scope,title:file.name,sections,body,id:randomUUID(),on:true,doc:true})
      }
      if(!imported.length)throw Error('没有找到可导入的文本')
      if(owner()?.id!==id)throw Error('会话已切换')
      const next=[...imported,...(library.notes||[])]
      if(next.reduce((sum,t)=>sum+t.body.length,0)>4000000)throw Error('本地资料已达到 400 万字上限')
      persist('notes',next)
      return
    }
    const list=library.notes||[]
    const items=list.filter(t=>Object.hasOwn(choices,t.scope))
    if(op==='get')return {choices,items:items.map(({sections,...t})=>({...t,body:t.body.slice(0,300)}))}
    if(op==='rank')return rank(items,q,Math.max(100,Math.min(20000,Number(budget)||3000)))
    if(op==='edit'){
      const old=items.find(t=>t.id===key)
      if(!old||old.doc||!title.trim()||!body.trim()||body.length>200000)throw Error('请检查记忆名称和正文')
      persist('notes',list.map(t=>t!==old?t:{...t,title:title.trim().slice(0,90),body}))
      return
    }
    if(op==='context')return relevant(items,q,Math.max(100,Math.min(20000,Number(budget)||3000)))
    if(op==='add'||op==='file'){
      if(!Object.hasOwn(choices,scope)||!title.trim()||!body.trim()||body.length>200000)throw Error('请填写名称和正文，最多 20 万字')
      if(list.reduce((s,t)=>s+t.body.length,0)+body.length>4000000)throw Error('本地资料已达到 400 万字上限')
      persist('notes',[{scope,title:title.trim().slice(0,90),body,id:randomUUID(),on:true,doc:op==='file'},...list])
    }else if(items.some(t=>t.id===key)){
      if(op==='toggle'||op==='remove')persist('notes',list.flatMap(t=>t.id!==key?[t]:op==='remove'?[]:[{...t,on:!t.on}]))
      if(op==='view')return items.find(t=>t.id===key).body
    }
  }
}
module.exports={memory,scopes,relevant}
