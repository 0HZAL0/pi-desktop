// Standard text rates per million tokens (USD unless specified). Exact IDs take precedence.
// Each entry in official-prices.json carries its own pricing source.
const tokenPricing=(()=>{
  const keys=['input','output','cacheRead','cacheWrite']
  function sourceLabel(source){
    if(source?.startsWith('https://github.com/anomalyco/models.dev/'))return 'models.dev'
    if(source?.startsWith('https://openrouter.ai/'))return 'OpenRouter'
    return '厂商资料'
  }
  // DeepSeek returns dated version IDs for its stable API names. Match only
  // known families and a real MMDD, never arbitrary provider or model suffixes.
  function deepSeekBase(id){
    if(typeof id!=='string')return
    const key=id.toLowerCase()
    if(key==='deepseek-v4.1-flash')return 'deepseek-flash'
    const match=/^(deepseek-flash|deepseek-v4-flash|deepseek-v4-pro|(?:deepseek-ai\/)?deepseek-v4\.1-flash)-(\d{2})(\d{2})$/.exec(key)
    if(!match)return
    const [,base,month,day]=match
    if(!(day>0&&day<=[31,29,31,30,31,30,31,31,30,31,30,31][month-1]))return
    return base==='deepseek-v4.1-flash'?'deepseek-flash':base
  }
  // A provider namespace can only qualify its own family. Channel names
  // describe routing and may reuse capabilities but never imply a price.
  const namespaces=/^(?:openai\/(?=gpt-|o\d|chat-latest$)|anthropic\/(?=claude-)|(?:google|models)\/(?=gemini-|gemma-)|deepseek(?:-ai)?\/(?=deepseek-)|(?:xai|x-ai)\/(?=grok-)|z-?ai\/(?=glm-)|moonshotai\/(?=kimi-)|minimax\/(?=minimax-)|qwen\/(?=qwen)|mistralai\/(?=mistral|magistral|codestral)|cohere\/(?=command-)|stepfun\/(?=step-)|xiaomi\/(?=mimo-)|meta\/(?=llama-))/
  function resolveId(id,index,parameters=false){
    if(typeof id!=='string')return
    const raw=id.trim().toLowerCase()
    if(index.has(raw))return raw
    const key=raw.replace(namespaces,'')
    if(index.has(key))return key
    const base=parameters?key.replace(/^(deepseek-v4\.1-flash(?:-\d{4})?)-(?:fast|free)$/,'$1'):key
    const target=deepSeekBase(raw)||deepSeekBase(base)||
      (base==='gemini-4-helium'?'gemini-helium':base==='deepseek-r1'?'deepseek-ai/deepseek-r1':null)
    if(target&&index.has(target))return target
  }
  function lookup(id){
    const key=resolveId(id,rates)
    const rule=rates.get(key)
    if(!rule||key===id.trim().toLowerCase())return rule
    return {...rule,referenceId:key}
  }
  let rates
  const set=items=>{rates=new Map(Object.entries(items).map(([id,r])=>[id.toLowerCase(),r]))}
  set(typeof module!=='undefined'?require('./official-prices.json').items:{})
  // State Council holiday schedules (国办发明电〔2025〕7号 and 〔2026〕10号).
  // DeepSeek excludes all weekends, including make-up working days.
  const holidays={
    2026:[[101,103],[215,223],[404,406],[501,505],[619,621],[925,927],[1001,1007]],
    2027:[[101,103],[205,213],[403,405],[501,505],[609,609],[915,915],[1001,1007]]
  }
  function deepSeekPeak(timestamp){
    const d=new Date(timestamp),h=d.getUTCHours()
    // Both UTC windows are on the same calendar date in Beijing.
    if(!((h>=1&&h<4)||(h>=6&&h<10))||[0,6].includes(d.getUTCDay()))return false
    const day=(d.getUTCMonth()+1)*100+d.getUTCDate()
    return !holidays[d.getUTCFullYear()]?.some(([start,end])=>day>=start&&day<=end)
  }
  function automatic(id,usage={},options={}){
    const rule=lookup(id)
    if(!rule)return null
    if(options.tier&&!['auto','standard','default'].includes(options.tier))return null
    const input=['input','cacheRead','cacheWrite'].reduce((total,k)=>total+(usage[k]??0),0)
    const at=options.timestamp??Date.now()
    if(rule.startsAt&&at<Date.parse(rule.startsAt))return null
    const peak=!!rule.peak&&deepSeekPeak(at)
    let values=rule.base
    if(rule.daytime){
      const hour=(new Date(at).getUTCHours()+8)%24
      if(hour<8||hour>=22)return null
    }
    if(rule.changeOn&&at>=Date.parse(rule.changeOn))values=rule.next
    if(rule.limit&&input>rule.limit)values=rule.high
    if(rule.upperLimit&&input>rule.upperLimit)values=rule.upper
    if(peak)values=rule.peak
    if(!values)return null
    const price={currency:'USD',...rule,...Object.fromEntries(keys.map((k,i)=>[k,values[i]]))}
    if(options.cacheTTL==='1h'&&['Anthropic','Moonshot AI'].includes(rule.maker)&&price.cacheWrite!=null)price.cacheWrite=2*price.input
    if(options.cacheTTL==='1h'&&rule.write1h!=null)price.cacheWrite=rule.write1h
    if(rule.peak)price.period=peak?'高峰':'空闲'
    if(options.cacheTTL==='12h'&&rule.maker==='OpenAI'&&price.cacheWrite!=null)price.cacheWrite=2.5*price.input
    return price
  }
  function clean(price){
    if(!price)return
    const result={currency:['CNY','INR'].includes(price.currency)?price.currency:'USD'}
    for(const k of keys){
      const n=price[k]
      if(n!=null&&(!Number.isFinite(n)||n<0||n>1e9))throw Error('无效的 Token 单价')
      result[k]=n??null
    }
    return result
  }
  function billing(rule){
    const mode=rule?.mode
    if(rule==null||mode==='reference')return
    if(mode==='free'||mode==='usage')return {mode}
    if(mode==='multiply'&&Number.isFinite(rule.multiplier)&&rule.multiplier>0&&rule.multiplier<=1e6)
      return {mode,multiplier:rule.multiplier}
    if(mode==='custom'){
      if(rule.price?.currency!==undefined&&!['USD','CNY','INR'].includes(rule.price.currency))throw Error('不支持该计费币种')
      const price=clean(rule.price)
      if(price&&keys.some(k=>price[k]!=null))return {mode,price}
    }
    if(mode==='monthly'&&Number.isFinite(rule.amount)&&rule.amount>0&&rule.amount<=1e9&&['USD','CNY','INR'].includes(rule.currency))
      return {mode,amount:rule.amount,currency:rule.currency}
    throw Error('请检查计费规则，倍率和月费必须为正数，自定义单价至少填写一项')
  }
  function quote(model,counts,options,rule,manual){
    if(manual)return {mode:'override',price:manual}
    if(rule?.mode==='custom')return {mode:rule.mode,price:rule.price}
    if(rule?.mode==='free')return {mode:rule.mode,price:{currency:'USD',input:0,output:0,cacheRead:0,cacheWrite:0}}
    if(rule?.mode==='usage'||rule?.mode==='monthly')return {mode:rule.mode,subscription:rule.mode==='monthly'?rule:undefined}
    const price=automatic(model,counts,options)
    if(price&&rule?.mode==='multiply'){
      for(const k of keys)if(price[k]!=null)price[k]*=rule.multiplier
    }
    return {mode:rule?.mode||'reference',price}
  }
  function estimate(counts,price){
    if(!price||!counts)return null
    let cost=0
    for(const k of keys){
      const n=counts[k]
      if(!Number.isFinite(n)||n<0||(n>0&&!Number.isFinite(price[k])))return null
      if(n)cost+=n*price[k]
    }
    return cost/1e6
  }
  return {set,automatic,clean,billing,quote,estimate,keys,sourceLabel,lookup,deepSeekBase,resolveId}
})()
if(typeof module!=='undefined')module.exports=tokenPricing

