const {createHash}=require('node:crypto')
const digest=value=>createHash('sha256').update(value).digest('hex')
const volatile=new Set(['ref','sourceRef','baseRef','elapsedMs','attempts','timestamp','hint','delta','durationMs'])
function fingerprint(data){
  return digest(JSON.stringify(data,(key,value)=>volatile.has(key)?undefined:value))
}
// Keep a bounded record of observed outcomes, not screenshots, field values or handles.
const writes=new Set(['click','fill','click_at','double_click_at','right_click_at','drag','drop_file','save_file','save_as','open_file',
  'hotkey','type_text','cut','paste','paste_plain','hold_keys','hold_pointer','web_upload','web_download','web_click','web_fill','web_select'])
function tracker(previous){
  const completed=Array.isArray(previous?.completed)?previous.completed.slice(-8):[]
  let pending=previous?.pending
  function start(action){
    if(writes.has(action))pending=action
  }
  let steps=previous?.steps||0,failures=0,repeats=0,picture='',history=[],last,alerts=0,alertKey
  function reset(){failures=repeats=0;history=[];picture=''}
  function record(step,result,app){
    steps++
    let out
    try{out=JSON.parse(typeof result==='string'?result:result.text)}catch{out={error:'无效观察'}}
    if(!out||typeof out!=='object')out={}
    if(result.image)picture=digest(result.image)
    const failed=!!(out.error||out.uncertain||out.matched===false)
    failures=failed?failures+1:0
    const key=fingerprint([app,step,out,(out.delta||result.image)?picture:''])
    history.push(key)
    if(history.length>16)history.shift()
    const size=history.length
    const cycle=[1,2,3,4].some(n=>size>=n*3&&history.slice(-n).every((v,i)=>
      v===history[size-2*n+i]&&v===history[size-3*n+i]))
    repeats=cycle?repeats+1:0
    if(writes.has(step.action)&&!out.uncertain&&(!out.error||out.dispatched===false)){
      pending=undefined
      if(!failed&&out.dispatched!==false)completed.push(step.action)
      if(completed.length>8)completed.shift()
    }
    last={action:step.action,app,failed,uncertain:!!out.uncertain,dispatched:out.dispatched}
    if(!failed&&!cycle&&key!==alertKey&&history.length>=5)alerts=0
    if(failures>=5||repeats>=3){
      alertKey=key
      alerts++
      reset()
      return alerts>1?'stop':'pause'
    }
    if(failures>=3||cycle)return 'adjust'
  }
  return {record,reset,start,checkpoint:()=>({steps,pending,completed:[...completed]}),
    summary:()=>({steps,last,failures,repeats,pending,completed:[...completed]})}
}
// Keep complete recent frames and their deltas. Older calls retain their text and audit history.
function compactFrames(messages){
  let bases=0,images=0
  const next=messages.slice()
  for(let i=messages.length-1;i>=0;i--){
    const m=messages[i]
    if(m.role!=='toolResult'||m.toolName!=='computer_use'||!Array.isArray(m.content)||!m.content.some(p=>p.type==='image'))continue
    if(bases>=2||images>=12){
      next[i]={...m,content:m.content.map(p=>p.type==='image'?{type:'text',text:'早期截图已省略，请勿使用旧坐标。'}:p)}
      continue
    }
    images++
    try{if(!JSON.parse(m.content.find(p=>p.type==='text')?.text).delta)bases++}catch{}
  }
  return next
}
module.exports={tracker,compactFrames,writes}
