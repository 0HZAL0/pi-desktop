const defaults={
  desktop:true,sound:true,game:true,foreground:'quiet',content:'title',duringGame:'mute',
  tone:'soft',volume:60
}
const choices={
  foreground:['quiet','sound'],content:['title','preview','minimal'],duringGame:['mute','sound','summary'],
  tone:['soft','bell','drop','duo','system','custom']
}
function valid(key,value){
  if(!Object.hasOwn(defaults,key))return false
  if(key==='volume')return Number.isInteger(value)&&value>=0&&value<=100
  return choices[key]?choices[key].includes(value):typeof value==='boolean'
}
function preferences(saved){
  const prefs=Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,valid(k,saved?.[k])?saved[k]:v]))
  // Older settings can have sound disabled while still storing a nonzero volume.
  const previous=valid('volume',saved?.lastVolume)&&saved.lastVolume>0?saved.lastVolume:defaults.volume
  prefs.lastVolume=prefs.volume||previous
  if(!prefs.sound)prefs.volume=0
  prefs.sound=prefs.volume>0
  return prefs
}
function change(settings,key,value){
  if(!valid(key,value))throw Error('提醒设置无效')
  if(key==='sound'||key==='volume'){
    const volume=key==='volume'?value:(value?settings.lastVolume:0)
    return {...settings,volume,sound:volume>0,lastVolume:volume||settings.lastVolume}
  }
  return {...settings,[key]:value}
}
function payload(item,content){
  const title=item.failed?'对话失败':'对话已完成'
  const brief=s=>String(s||'').replace(/\s+/g,' ').trim()
  const body=[brief(item.project),brief(item.title)].filter(Boolean).join(' · ')
  const preview=item.failed?'未能完成回复，请打开会话查看详情':brief(item.preview).slice(0,100)
  return {id:item.id,title,body:content==='minimal'?'':[body,content==='preview'&&preview].filter(Boolean).join('\n')}
}
// Keep only a count and a navigation target while a game is active.
function reminders({settings,gaming,notify,play}){
  let timer,count=0,lastId
  function clear(){
    clearInterval(timer)
    timer=null
    count=0
    lastId=null
  }
  function deliver(message,desktop,sound,prefs){
    if(desktop)notify(message)
    if(sound&&prefs.volume)play(prefs)
  }
  function check(){
    if(!count)return
    const p=settings()
    if(p.duringGame!=='summary')return clear()
    if(p.game&&gaming())return
    const summary={id:lastId,title:'对话提醒',body:'游戏期间有 '+count+' 轮对话结束，点击查看最近一轮'}
    clear()
    deliver(summary,p.desktop,p.sound,p)
  }
  function finish(item,foreground){
    const p=settings()
    const desktop=p.desktop&&!foreground
    const sound=p.sound&&p.volume>0&&(!foreground||p.foreground==='sound')
    if(!desktop&&!sound)return
    if(p.game&&gaming()){
      if(p.duringGame==='summary'){
        count++
        lastId=item.id
        timer??=setInterval(check,1500).unref()
      }else if(p.duringGame==='sound'&&sound)play(p)
      return
    }
    deliver(payload(item,p.content),desktop,sound,p)
  }
  return {finish,check,clear}
}
module.exports={preferences,change,payload,reminders}
