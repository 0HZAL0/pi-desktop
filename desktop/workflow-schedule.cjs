const names={directory:'目录新增文件',download:'下载完成',manual:'仅手动',once:'一次性',daily:'每日',weekdays:'工作日',weekly:'每周',interval:'每隔',after:'工作流完成后'}
function normalize(entry){
  const type=entry.schedule||(entry.time?'daily':'manual')
  if(!Object.hasOwn(names,type))throw Error('运行计划无效')
  const result={schedule:type}
  if(type==='directory'||type==='download'){
    if(typeof entry.trigger!=='string'||!entry.trigger||entry.trigger.length>4096)throw Error('请选择触发来源')
    return {...result,trigger:entry.trigger,time:''}
  }
  if(type==='manual')return {...result,time:''}
  if(type==='after'){
    if(!/^[a-f0-9-]{36}$/i.test(entry.after))throw Error('请指定上游工作流')
    return {...result,after:entry.after,time:''}
  }
  if(type==='interval'){
    if(!Number.isInteger(entry.minutes)||entry.minutes<1||entry.minutes>525600)throw Error('请填写 1 至 525600 分钟')
    return {...result,minutes:entry.minutes,time:''}
  }
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.time))throw Error('请填写运行时间')
  if(type==='once'){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(entry.date)||!Number.isFinite(Date.parse(entry.date))||
       new Date(entry.date).toISOString().slice(0,10)!==entry.date)throw Error('请选择有效日期')
    result.date=entry.date
  }
  if(type==='weekly'){
    if(!Number.isInteger(entry.weekday)||entry.weekday<0||entry.weekday>6)throw Error('请选择星期')
    result.weekday=entry.weekday
  }
  return {...result,time:entry.time}
}
function due(t,now,runs){
  if(!t.enabled)return
  const schedule=t.schedule||(t.time?'daily':'manual')
  if(['manual','download','directory'].includes(schedule))return
  if(schedule==='after'){
    const last=runs.find(r=>r.taskId===t.after)
    if(!last||!last.status.startsWith('已完成')||last.at<=Math.max(t.armedAt||0,t.lastSource||0))return
    return {lastSource:last.at}
  }
  if(schedule==='interval'){
    if(!t.armedAt||now.getTime()-(t.lastTick||t.armedAt)<t.minutes*60000)return
    return {lastTick:now.getTime()}
  }
  const day=now.toDateString()
  if(t.time!==now.toTimeString().slice(0,5)||t.day===day)return
  if(schedule==='once'){
    const local=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10)
    return t.date===local?{day,enabled:false}:undefined
  }
  if(schedule==='weekdays'&&[0,6].includes(now.getDay()))return
  if(schedule==='weekly'&&now.getDay()!==t.weekday)return
  return {day}
}
function verifyLink(tasks,entry,key){
  if(entry.schedule!=='after')return
  const seen=new Set([key])
  let id=entry.after
  while(id){
    if(seen.has(id))throw Error('工作流不能循环触发')
    seen.add(id)
    const t=tasks.find(v=>v.id===id)
    if(!t)throw Error('上游工作流不存在')
    id=t.schedule==='after'?t.after:null
  }
}
module.exports={normalize,due,verifyLink}
