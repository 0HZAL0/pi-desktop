// Shared by renderer, main process, and the Pi RPC extension. A missing rule inherits.
const contextWindows=(()=>{
  const min=4096
  const key=m=>JSON.stringify([m.provider,m.id])
  const same=(a,b)=>a?.kind===b?.kind&&a?.value===b?.value
  function preference(w,scope,i,m){
    if(scope==='global')return w?.global??{kind:'full'}
    return scope==='mode'?w?.modes?.[i]:m&&w?.models?.[key(m)]
  }
  function convert(v,kind,upper){
    if(v.kind===kind)return v
    if(!(upper>0))return
    const value=kind==='percent'?Math.max(1,Math.min(100,Math.round(100*v.value/upper))):
      Math.max(min,Math.floor(upper*v.value/100))
    return {kind,value}
  }
  function ticks(kind,high,width){
    if(kind==='percent')return [1,25,50,75,100]
    const marks=[4096,8192,16384,32768,65536,131072,262144,524288,1048576].filter(n=>n<high).concat(high)
    const slots=Math.max(2,Math.min(6,Math.floor(width/60)))
    return marks.length<=slots?marks:Array.from({length:slots},(_,i)=>marks[Math.round(i*(marks.length-1)/(slots-1))])
  }
  function rule(v){
    if(v?.kind==='full')return {kind:'full'}
    if(Number.isSafeInteger(v?.value)&&(
      v.kind==='tokens'&&v.value>=min||v.kind==='percent'&&v.value>=1&&v.value<=100))
      return {kind:v.kind,value:v.value}
  }
  function modelRules(input,provider,allowInherit){
    const models={}
    for(const [k,v] of Object.entries(input||{})){
      let pair
      try{pair=JSON.parse(k)}catch{continue}
      if(!Array.isArray(pair)||pair.length!==2||pair.some(x=>typeof x!=='string'||!x||x.length>512))continue
      const value=rule(v)
      if(value||allowInherit&&v===null)models[key({provider:provider(pair[0]),id:pair[1]})]=value??null
    }
    return models
  }
  const cleanQuick=(input,provider=p=>p)=>modelRules(input,provider,true)
  function clean(input,provider=p=>p){
    const modes={},models=modelRules(input?.models,provider,false)
    for(const i of [0,1,2]){
      const value=rule(input?.modes?.[i])
      if(value)modes[i]=value
    }
    return {global:rule(input?.global)??{kind:'full'},modes,models}
  }
  function update(input,scope,mode,model,value){
    const out=clean(input),v=rule(value)
    if(value!=null&&!v)throw Error('请输入至少 4096 个 Token 或 1–100 的整数百分比')
    if(scope==='global')out.global=v??{kind:'full'}
    else {
      const local=scope==='mode'
      if(local?![0,1,2].includes(mode):scope!=='model'||!model?.id||!model.provider)throw Error('请先选择模式和模型')
      const group=local?out.modes:out.models,k=local?mode:key(model)
      if(v)group[k]=v
      else delete group[k]
    }
    return out
  }
  // Quick adjustments are a separate per-chat layer. Null explicitly restores
  // mode/global inheritance, even when the settings page has a model rule.
  function forChat(input,chat){
    if(!chat?.quickWindows)return input
    return {...input,models:{...input?.models,...chat.quickWindows}}
  }
  function adjust(library,chat,model,value,save){
    const k=key(model),v=rule(value)??null
    if(value!=null&&!v)throw Error('请输入至少 4096 个 Token 或 1–100 的整数百分比')
    const before=chat.quickWindows,defaults=library.quickWindows
    // Never replace other models' defaults with the values from an older chat.
    chat.quickWindows={...before,[k]:v}
    library.quickWindows={...defaults,[k]:v}
    try{save()}catch(e){
      chat.quickWindows=before
      library.quickWindows=defaults
      throw e
    }
  }
  function resolve(input,mode,m){
    const upper=Number.isSafeInteger(m?.contextWindow)&&m.contextWindow>0?m.contextWindow:null
    const own=m&&rule(input?.models?.[key(m)]),local=rule(input?.modes?.[mode])
    const requested=own||local||rule(input?.global)||{kind:'full'}
    const n=requested.kind==='tokens'?requested.value:requested.kind==='percent'?Math.floor(upper*requested.value/100):upper
    const limit=upper&&Math.min(upper,Math.max(min,n))
    return {source:own?'model':local?'mode':'global',requested,upper,limit,reduced:!!upper&&limit<upper}
  }
  function usage(stats,window){
    const n=stats?.tokens,max=window.limit
    return {...stats,contextWindow:max,modelLimit:window.upper,reduced:window.reduced,
      percent:max&&Number.isFinite(n)?n/max*100:null}
  }
  function due(u,p){
    if(!p?.enabled||!Number.isFinite(u?.tokens)||!(u.contextWindow>0))return false
    if(p.policy==='native')return u.reduced&&u.tokens>u.contextWindow-Math.min(16384,Math.floor(u.contextWindow/4))
    return u.tokens*100>=p.threshold*u.contextWindow
  }
  const short=n=>n>=1048576&&n%1048576===0?n/1048576+'M':n>=1024&&n%1024===0?n/1024+'K':String(n)
  // The summary uses decimal thousands. Keep exact counts in the detailed card.
  function usageTip(tokens,limit){
    const count=n=>n<1000?String(n):+(n/1000).toFixed(1)+'k'
    const lines=['上下文窗口']
    if(!Number.isFinite(tokens)||!(limit>0)){
      lines.push(tokens===null?'等待更新':'用量未知')
      if(limit>0)lines.push('共 '+count(limit)+' 标记')
    }else{
      const percent=tokens/limit*100,rounded=Math.round(percent)
      let used=rounded+'%',left=Math.max(0,100-rounded)+'%'
      if(tokens>limit)used=percent<100.05?'>100%':+percent.toFixed(1)+'%'
      else if(tokens>0&&rounded===0){used='<1%';left='>99%'}
      else if(tokens<limit&&rounded===100){used='>99%';left='<1%'}
      lines.push(used+' 已用（剩余 '+left+'）','已用 '+count(tokens)+' 标记，共 '+count(limit))
    }
    return lines.join('\n')
  }
  return {min,key,rule,clean,cleanQuick,update,forChat,adjust,resolve,usage,usageTip,due,short,preference,same,convert,ticks}
})()
if(typeof module!=='undefined')module.exports=contextWindows
