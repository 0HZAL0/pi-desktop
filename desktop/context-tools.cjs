// Only the active JSONL branch is a source. No file paths are resolved or commands replayed.
const {createHash}=require('node:crypto')
const {estimatePayload}=require('./context-budget.cjs')
const policy=require('./context-policy.cjs')
const name='desktop_context_read'
const supported=new Set(['read','grep','find','ls','bash'])
const pattern=/^\[Pi tool result (ctx1_[a-f0-9]{32})\]/
const referenceIn=text=>typeof text==='string'?text.match(pattern)?.[1]:undefined
const contentText=content=>typeof content==='string'?content:
  Array.isArray(content)&&content.length&&content.every(p=>p?.type==='text'&&typeof p.text==='string')
    ?content.map(p=>p.text).join('\n'):undefined
const allowed=(a,tool)=>!!a.sessionId&&!a.automated&&[1,2].includes(a.mode)&&supported.has(tool)&&
  a.active.includes(name)&&a.active.includes(tool)&&(tool!=='bash'||a.mode===2&&a.allowBash===true)
const enabled=b=>!!b?.clean&&b.enabled&&!b.automated&&[1,2].includes(b.mode)&&
  (b.policy==='custom'||b.policy==='native'&&(b.reduced||b.trialNative))

// Keep tool text in its original role and order. A status match only selects
// an excerpt, never establishes completion, permission or a user decision.
const progressMarkers=[
  /凭据|校验码|\b(?:receipt|proof)\b/gi,
  /阻塞|受阻|尚未解决|\b(?:blocked|blocker|unresolved)\b/gi,
  /重新打开|重开|\bre-?opened\b/gi,
  /已关闭|已解决|解除阻塞|\b(?:resolved|closed|unblocked)\b/gi
]
function mergeSpans(spans){
  const merged=[]
  for(const [start,end] of spans.sort((a,b)=>a[0]-b[0])){
    const prev=merged.at(-1)
    if(prev&&prev[1]>=start)prev[1]=Math.max(prev[1],end)
    else merged.push([start,end])
  }
  return merged
}
// Leave room for reference, location and omission notice below the SDK's
// 2,000-character cutoff. Never split a short progress line if it fits.
function evidence(text,small=false){
  if(text.length<=(small?420:1250))return text
  let spans=small?[[0,64],[text.length-72,text.length]]:[[0,220],[text.length-250,text.length]]
  const separator='\n[…]\n'
  const add=(start,end,reserve=0)=>{
    const next=mergeSpans([...spans,[Math.max(0,start),Math.min(text.length,end)]])
    const length=next.reduce((n,[a,b])=>n+b-a,separator.length*(next.length-1))
    if(length+reserve>1300)return false
    spans=next
    return true
  }
  const mark=(index,left,right)=>{
    if(index>=0)add(index-left,index+right)
  }
  const latest=new Set()
  for(const pattern of progressMarkers){
    let index=-1
    for(const match of text.matchAll(pattern))index=match.index
    if(index>=0)latest.add(index)
  }
  // Look up line boundaries only for the last occurrence of each class,
  // even when a single long line contains thousands of matches.
  const priority=[...latest].sort((a,b)=>b-a)
  for(const [i,index] of priority.entries()){
    const start=text.lastIndexOf('\n',index)+1
    const newline=text.indexOf('\n',index)
    const end=newline<0?text.length:newline
    // Reserve a smaller window for each remaining class so three long
    // status changes cannot evict the only receipt in a busy log.
    const reserve=(priority.length-i-1)*(150+separator.length)
    if(end-start<=320&&add(start,end,reserve))continue
    add(Math.max(start,index-40),Math.min(end,index+110),reserve)
  }
  let acceptance=-1
  for(const match of text.matchAll(/验收|\bacceptance\b/gi))acceptance=match.index
  if(acceptance>=0&&!spans.some(([a,b])=>a<=acceptance&&b>=acceptance+30))mark(acceptance,60,130)
  mark(text.search(/\b(?:error|exception|failed|fatal|panic|assertionerror)\b|错误|失败|异常/i),50,180)
  mark(text.search(/exit[_ ]?(?:code|status)|\d+\s+(?:passed|failed)|退出码|测试结果/i),36,110)
  const receipt=/验收|凭据|校验码|receipt|ticket|proof|check(?:sum)?[-:= ]|(?:[A-Z]{2,12}-\d{2,})/gi
  let first=-1,last=-1
  for(const m of text.matchAll(receipt)){
    if(first<0)first=m.index
    last=m.index
  }
  mark(first,40,small?72:130)
  mark(last,50,small?72:130)
  return spans.map(([start,end])=>text.slice(start,end)).join(separator)
}
// A tool result can fit a normal request yet lose its tail when the SDK
// serializes a summary. Transform only the summary copy, never the raw entry.
function summaryMessages(messages){
  return messages.map(m=>{
    if(m.role!=='toolResult'||!supported.has(m.toolName)||m.nestedCalls)return m
    const text=contentText(m.content)
    if(!text||text.length<=2000)return m
    const status=m.isError?'失败':'已完成'
    return {...m,content:[{type:'text',text:'[工具结果节选，'+status+'，原文 '+text.length+' 字符]\n'+evidence(text)}]}
  })
}
function reference(sessionId,{entry,call,text}){
  const hash=createHash('sha256').update(JSON.stringify([sessionId,entry.id,call.id,call.name,call.arguments]))
    .update('\0').update(text).digest('hex')
  return 'ctx1_'+hash.slice(0,32)
}
function brief(item,ref,small){
  const {entry,call,text}=item,args=call.arguments||{}
  const location=JSON.stringify({path:typeof args.path==='string'?args.path.slice(0,160):undefined,
    offset:Number.isSafeInteger(args.offset)?args.offset:undefined,limit:Number.isSafeInteger(args.limit)?args.limit:undefined,
    pattern:typeof args.pattern==='string'?args.pattern.slice(0,70):undefined}).slice(0,320)
  const status=call.name==='bash'?' exit='+(entry.message.structuredContent?.exit_code??'success'):''
  const truncated=entry.message.details?.truncation?.truncated||entry.message.structuredContent?.truncated
  const source=truncated?' SDK truncated this result. Only captured text is available. Current files may differ.':''
  return '[Pi tool result '+ref+'] '+call.name+status+' '+location+'\n'+
    'Excerpt of '+text.length+' UTF-16 units. Only use '+name+' for missing details. Do not scan every page.'+source+'\n'+evidence(text,small)
}
// Match each result to the immediately preceding complete assistant group.
// Never pair by a globally unique toolCallId: providers can reuse IDs across turns.
function groups(branch){
  const rows=branch.filter(e=>e.type==='message'),out=[]
  for(let i=0;i<rows.length;i++){
    const entry=rows[i],m=entry.message
    if(m?.role!=='assistant'||!entry.id||!Array.isArray(m.content)||['error','aborted','length'].includes(m.stopReason))continue
    const calls=m.content.filter(p=>p?.type==='toolCall')
    if(!calls.length||calls.some(c=>!c.id||!c.name))continue
    const pending=new Map(calls.map(c=>[c.id,c]))
    if(pending.size!==calls.length)continue
    const items=[]
    for(let j=i+1;rows[j]?.message?.role==='toolResult';j++){
      const result=rows[j],tool=result.message,call=pending.get(tool.toolCallId)
      if(!call||call.name!==tool.toolName||!result.id){items.length=0;break}
      pending.delete(call.id)
      items.push({entry:result,call,text:contentText(tool.content)})
    }
    if(items.length===calls.length&&new Set(items.map(i=>i.entry.id)).size===items.length)out.push({entry,items})
  }
  return out
}
// A prefix alone cannot distinguish a generated excerpt from an SDK edit.
function excerptCheck(entries){
  const sessionId=entries[0]?.id,items=new Map()
  for(const group of groups(entries))for(const item of group.items)items.set(item.entry.id,item)
  return edit=>{
    const item=items.get(edit.targetId),body=contentText(edit.replacement?.content)
    if(!sessionId||!item?.text||!supported.has(item.call.name)||!referenceIn(body))return false
    const ref=reference(sessionId,item)
    return body===brief(item,ref,false)||body===brief(item,ref,true)
  }
}
function readable(item,access){
  const m=item.entry.message
  return !!item.text&&!m.isError&&!m.nestedCalls&&allowed(access,m.toolName)&&
    !(m.toolName==='bash'&&m.structuredContent?.exit_code!=null&&m.structuredContent.exit_code!==0)
}
function replacements(branch){
  const map=new Map()
  for(const e of branch)if(e.type==='context_edit')map.set(e.targetId,e.replacement)
  return map
}
function applyEdits(entries,edits){
  const changes=new Map(edits.map(e=>[e.targetId,e.replacement.content]))
  return entries.map(entry=>{
    const text=changes.get(entry.sourceEntry.id)
    return text?{...entry,messages:[{...entry.messages[0],content:[{type:'text',text}]}]}:entry
  })
}
function plan({branch,entries,budget,access,estimate}){
  const before=estimate(entries.flatMap(e=>e.messages))
  const skip={before,after:before,edits:[]}
  const fixed=budget.fixed??0
  const initial=policy.decide(budget,{input:before,fixed})
  if(!enabled(budget)||budget.mode!==access.mode||!access.active.includes(name)||
    before<Math.min(initial.trigger,initial.capacity*0.7))return skip
  const visible=new Map(entries.filter(e=>e.messages.length===1).map(e=>[e.sourceEntry.id,e.messages[0]]))
  const previous=replacements(branch),candidates=[]
  const threshold=Math.min(4096,Math.floor(initial.capacity*0.1))
  const complete=groups(branch)
  for(const group of complete){
    const assistant=visible.get(group.entry.id)
    if(assistant?.role!=='assistant'||previous.has(group.entry.id)||!Array.isArray(assistant.content)||
      !group.items.every(i=>visible.get(i.entry.id)?.toolCallId===i.call.id&&
        assistant.content.some(p=>p.type==='toolCall'&&p.id===i.call.id&&p.name===i.call.name)))continue
    // A large parallel read cannot be split at a summary cut. Its individual
    // results may all be smaller than the usual minimum for a reversible edit.
    const oversizedGroup=budget.continuity&&group.items.length>1&&group.items.reduce((size,i)=>
      size+(i.text&&!previous.has(i.entry.id)?estimatePayload(i.text):0),0)>initial.target
    for(const item of group.items){
      if(previous.has(item.entry.id)||!readable(item,access)||contentText(visible.get(item.entry.id).content)!==item.text)continue
      const cost=estimatePayload(item.text)
      // Give the agent one step to use a fresh file before excerpting it.
      // Large reads, parallel overflow and the hard budget still take priority.
      if(budget.continuity&&group===complete.at(-1)&&item.call.name==='read'&&
        cost<threshold&&!oversizedGroup&&before<=policy.bounds(budget).safe)continue
      if(!oversizedGroup&&cost<Math.min(threshold,500))continue
      const content=brief(item,reference(access.sessionId,item),oversizedGroup&&cost<500)
      const saved=cost-estimatePayload(content)
      if(saved>0&&content.length<=2000)candidates.push({id:item.entry.id,content,saved,large:cost>=threshold})
    }
  }
  const available=candidates.reduce((n,c)=>n+c.saved,0)
  const decision=policy.decide(budget,{input:before,fixed,reclaimable:available})
  if(decision.action!=='clean')return skip
  const edits=[]
  let total=0
  for(const c of candidates.sort((a,b)=>Number(b.large)-Number(a.large))){
    edits.push({type:'context_edit',targetId:c.id,replacement:{content:c.content}})
    total+=c.saved
    if(before-total<=decision.target)break
  }
  const after=estimate(applyEdits(entries,edits).flatMap(e=>e.messages))
  return after<before&&(budget.continuity||after<=initial.capacity)?{before,after,edits}:skip
}
function page(branch,access,args,room,temporary=[]){
  const {ref,offset=0,limit=1200}=args
  if(Object.keys(args).some(k=>!['ref','offset','limit'].includes(k))||typeof ref!=='string'||!/^ctx1_[a-f0-9]{32}$/.test(ref)||
    !Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>4096)
    throw Error('引用或分页参数无效')
  const edited=replacements([...branch,...temporary])
  for(const {items} of groups(branch))for(const item of items){
    if(referenceIn(contentText(edited.get(item.entry.id)?.content))!==ref||!readable(item,access)||
      reference(access.sessionId,item)!==ref)continue
    if(offset>=item.text.length)throw Error('偏移量超出已保存的原文')
    let end=Math.min(item.text.length,offset+limit)
    while(end>offset&&estimatePayload(item.text.slice(offset,end))+64>room)end=offset+Math.floor((end-offset)/2)
    if(end<=offset||!Number.isSafeInteger(room))throw Error('可用窗口不足，无法回读')
    return {text:item.text.slice(offset,end),next:end<item.text.length?end:null,total:item.text.length}
  }
  throw Error('原文不可用，引用已失效或当前会话没有读取权限')
}
module.exports={name,enabled,referenceIn,contentText,evidence,summaryMessages,groups,replacements,applyEdits,plan,page,excerptCheck}
