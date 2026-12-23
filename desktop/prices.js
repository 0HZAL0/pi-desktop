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
  function lookup(id){
    if(typeof id!=='string')return
    return rates.get(id.toLowerCase())??rates.get(deepSeekBase(id))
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
  return {set,automatic,clean,estimate,keys,sourceLabel,lookup,deepSeekBase}
})()
if(typeof module!=='undefined')module.exports=tokenPricing

