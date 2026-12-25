// Pi selects the ancestry of the last entry. Custom entries have no model payload.
const fs=require('node:fs')
const {randomUUID}=require('node:crypto')
const recovery=require('./context-recovery.cjs')
const records=require('./attachment-record.cjs')
const type='pi-desktop.message-version.v1'
const marker=e=>e?.type==='custom'&&e.customType===type
const edited=e=>e.type==='context_edit'&&e.desktopEdit===type&&Array.isArray(e.replacement?.content)
const row=(parentId,data)=>({type:'custom',customType:type,id:randomUUID(),parentId,timestamp:new Date().toISOString(),data})
function pathOf(entries){
  const map=new Map(entries.slice(1).map(e=>[e.id,e])),path=[]
  if(map.size!==entries.length-1)throw Error('会话分支结构无效')
  for(let e=entries.at(-1);e&&e.type!=='session';e=map.get(e.parentId)){
    if(!map.delete(e.id)||e.parentId&&!map.has(e.parentId))throw Error('会话分支结构无效')
    path.push(e)
  }
  return path.reverse()
}
// A question has one or more answers. Each answer remembers its own latest
// descendant, including the selected versions of all subsequent questions.
function index(entries,fallbacks={}){
  const states=new Map(),groups=new Map(),turns=[],byVersion=new Map()
  const abandoned=new Set(entries.filter(e=>marker(e)&&e.data?.kind==='recover').map(e=>e.data.token))
  for(const [pos,e] of entries.entries()){
    if(!pos)continue
    let s=states.get(e.parentId)||{}
    const d=marker(e)&&e.data
    if(d&&['retry','question'].includes(d.kind))s={turn:s.turn,pending:e}
    const user=e.message?.role==='user'&&!Object.hasOwn(fallbacks,records.text(e.message))
    const same=d&&['answer','continue'].includes(d.kind)&&s.turn&&!abandoned.has(e.id)
    if(abandoned.has(e.id))s={turn:s.turn,pending:e}
    if(user||same){
      const token=same?e:s.pending
      const source=token&&byVersion.get(token.data.source)
      const prev=same?s.turn.prev:s.turn
      const prior=source&&source.prev===prev?source:null
      const id=token?.id||e.id
      const group=prior?.group||id
      const question=token?.data.kind==='question'?id:prior?.question||id
      const turn={group,question,id,prev,user:user?e.id:s.turn.user,tip:e.id,pos}
      if(!groups.has(group))groups.set(group,new Map())
      const questions=groups.get(group)
      if(!questions.has(question))questions.set(question,[])
      questions.get(question).push(turn)
      turns.push(turn)
      byVersion.set(id,turn)
      s={turn}
    }
    states.set(e.id,s)
    if(s.turn&&!s.pending){s.turn.tip=e.id;s.turn.pos=pos}
  }
  for(let i=turns.length-1;i>=0;i--){
    const {prev,tip,pos}=turns[i]
    if(prev&&prev.pos<pos){prev.tip=tip;prev.pos=pos}
  }
  const active=new Map()
  for(let t=states.get(entries.at(-1)?.id)?.turn;t;t=t.prev)active.set(t.user,t)
  function choices(t,role){
    const questions=groups.get(t.group)
    if(role==='assistant')return questions.get(t.question)
    return Array.from(questions.values(),answers=>answers.reduce((a,b)=>a.pos>b.pos?a:b))
  }
  return {active,choices}
}
function decorate(entries,messages,fallbacks){
  if(!entries.some(marker))return
  const {active,choices}=index(entries,fallbacks)
  function attach(m,t,role){
    const list=choices(t,role)
    if(list.length<2)return
    const at=list.indexOf(t)
    if(at>=0)(m.versions??=[]).push({role,user:t.user,version:t.id,at,count:list.length})
  }
  let user,last
  function finish(){
    const t=active.get(user?.entryId)
    if(!t)return
    attach(user,t,'user')
    const toolbar=last&&(last.errorMessage||['error','aborted'].includes(last.stopReason)||
      last.stopReason!=='toolUse'&&records.text(last).trim())
    attach(toolbar?last:user,t,'assistant')
  }
  for(const m of messages){
    if(m.role==='user'&&active.has(m.entryId)){finish();user=m;last=null}
    if(m.role==='assistant')last=m
  }
  finish()
}
function risky(path){
  const safe=new Set(['read','grep','ls','find','read_attachment','read_tool_output'])
  const observe=new Set(['observe','screenshot','accessibility','tabs','wait','inspect','extract','diagnostics','history','status','displays','windows','find_apps','task_status','ocr'])
  return path.some(e=>e.message?.role==='assistant'&&Array.isArray(e.message.content)&&
    e.message.content.some(p=>p.type==='toolCall'&&!safe.has(p.name)&&
      !(['computer_use','browser_use'].includes(p.name)&&observe.has(p.arguments?.action))))
}
function plan(entries,operation,fallbacks={}){
  const {action,entryId,role}=operation
  const path=pathOf(entries),old=entries.at(-1).id
  const {active,choices}=index(entries,fallbacks)
  if(action==='switch'){
    const {user,version,step}=operation
    const t=active.get(user)
    if(t&&version===t.id&&['user','assistant'].includes(role)&&[1,-1].includes(step)){
      const list=choices(t,role),i=list.indexOf(t)
      if(i>=0&&list[i+step])return {rows:[row(list[i+step].tip,{kind:'select'})]}
    }
    throw Error('消息版本已变化，请重新打开会话')
  }
  const at=path.findIndex(e=>e.id===entryId)
  const user=at>=0&&path.slice(0,at+1).findLast(e=>active.has(e.id))
  const t=user&&active.get(user.id)
  if(!t||!['continue','retry','edit'].includes(action))throw Error('找不到当前版本的消息')
  const kind=action==='edit'?(role==='user'?'question':'answer'):action
  let op=operation
  // Fallback prompts are internal markers, never replay them as user prose.
  if(action==='retry'&&role==='assistant'){
    if(path[at].message?.role!==role||path[at].message.timestamp!==operation.timestamp)throw Error('回答已变化')
    op={action,entryId:user.id,role:'user',timestamp:user.message.timestamp}
  }
  const snapshot=require('./message-branch.cjs')(entries,op)
  const parent=snapshot.entries.length>1?snapshot.entries.at(-1).id:null
  const token=row(parent,{kind,source:t.id,old})
  const rows=[token]
  if(kind==='answer'){
    const content=snapshot.entries.find(e=>e.id===entryId).message.content
    rows.push({type:'context_edit',desktopEdit:type,id:randomUUID(),parentId:token.id,
      timestamp:token.timestamp,targetId:entryId,replacement:{content}})
  }
  const next=path.findIndex((e,i)=>i>at&&active.has(e.id))
  return {rows,replay:snapshot.replay,risk:kind!=='answer'&&risky(path.slice(path.indexOf(user),next<0?undefined:next))}
}
// An interrupted preflight must not leave the chat pointing at a truncated prefix.
function pending(entries){
  for(let i=entries.length-1;i>0;i--){
    const e=entries[i]
    if(e.type==='message'||e.type==='custom_message')return
    if(marker(e)){
      if(['retry','question','continue'].includes(e.data?.kind)&&entries.slice(1,i).some(x=>x.id===e.data.old))return e
      return
    }
  }
}
function append(file,entries,rows){
  recovery.validate([...entries,...rows])
  const temp=file+'.'+randomUUID()+'.tmp'
  try{
    fs.copyFileSync(file,temp,fs.constants.COPYFILE_EXCL)
    fs.appendFileSync(temp,'\n'+rows.map(e=>JSON.stringify(e)).join('\n')+'\n',{flush:true})
    fs.renameSync(temp,file)
  }finally{if(fs.existsSync(temp))fs.unlinkSync(temp)}
}
function recover(file,entries){
  const token=pending(entries)
  if(token)append(file,entries,[row(token.data.old,{kind:'recover',token:token.id})])
}
module.exports={marker,edited,decorate,plan,append,recover,pending,pathOf,risky}
