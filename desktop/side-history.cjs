const {randomUUID}=require('node:crypto')
const {text}=require('./attachment-record.cjs')
const {split}=require('./ux-rules.js')
const {visible}=require('./context-state.cjs')

// Resolve against the current branch on every request. Never include historical attachment bodies.
function through(messages,anchor){
  const at=messages.findIndex(m=>m.entryId===anchor?.entryId&&m.role===anchor.role&&m.timestamp===anchor.timestamp)
  if(at<0)throw Error('来源消息已变化，请重新选择')
  const rows=[]
  for(const m of messages.slice(0,at+1)){
    if(!['assistant','user'].includes(m.role)||!visible(m))continue
    const raw=text(m)
    const body=m.role==='user'?split(raw,m.attachmentLayout).question:raw
    if(m===messages[at]&&body!==anchor.text)throw Error('来源版本已变化，请重新选择')
    if(body.trim())rows.push({role:m.role,content:body})
  }
  if(!visible(messages[at]))throw Error('来源消息不可用')
  return rows
}

// Only replies produced by this window may be materialized as model messages.
function ledger(){
  const turns=new Map()
  const origin=anchor=>anchor?require('node:crypto').createHash('sha256').update(JSON.stringify([anchor.entryId,anchor.role,anchor.timestamp,anchor.text])).digest('hex'):null
  function remember(owner,question,reply,model,anchor){
    if(typeof question!=='string'||!question.trim()||typeof reply!=='string'||!reply.trim())throw Error('旁问记录为空')
    const token=randomUUID()
    turns.set(token,{owner,source:origin(anchor),question,reply,provider:model.provider,api:model.api,model:model.id,at:Date.now()})
    while(turns.size>256)turns.delete(turns.keys().next().value)
    return {token,reply}
  }
  function branch(owner,tokens,anchor){
    const source=origin(anchor)
    if(!Array.isArray(tokens)||!tokens.length||tokens.length>256||new Set(tokens).size!==tokens.length)throw Error('旁问记录无效')
    const entries=[{type:'session',version:3,timestamp:new Date().toISOString()}]
    let parentId=null,time=0
    function add(message){
      const id=randomUUID()
      entries.push({type:'message',message,id,parentId,timestamp:new Date(message.timestamp).toISOString()})
      parentId=id
    }
    for(const token of tokens){
      const row=turns.get(token)
      if(!row||row.owner!==owner||row.source!==source)throw Error('旁问记录已失效，请重新提问')
      time=Math.max(time+1,row.at)
      add({role:'user',timestamp:time,content:[{type:'text',text:row.question}]})
      const {provider,model,api}=row
      const usage={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0}
      add({role:'assistant',desktopSideCopy:true,provider,model,api,stopReason:'stop',timestamp:++time,
        content:[{type:'text',text:row.reply}],usage:{...usage,cost:{...usage,total:0}}})
    }
    return {entries}
  }
  return {remember,branch}
}
module.exports={through,ledger}
