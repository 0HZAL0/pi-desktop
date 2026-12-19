// Standard text rates (USD per million). Match exact IDs only.
// Source: https://developers.openai.com/api/docs/models/<model-id>
const tokenPricing=(()=>{
  const keys=['input','output','cacheRead','cacheWrite']
  let rates=typeof module!=='undefined'?require('./official-prices.json').items:{}
  const set=items=>{rates=items}
  function automatic(id,usage={},options={}){
    if(!Object.hasOwn(rates,id))return null
    const rule=rates[id]
    if(options.tier&&!['auto','standard','default'].includes(options.tier))return null
    const input=['input','cacheRead','cacheWrite'].reduce((total,k)=>total+(usage[k]??0),0)
    const values=rule.limit&&input>rule.limit?rule.high:rule.base
    if(!values)return null
    const price={...rule,currency:'USD',...Object.fromEntries(keys.map((k,i)=>[k,values[i]]))}
    if(options.cacheTTL==='1h'&&rule.maker==='Anthropic')price.cacheWrite=2*price.input
    if(options.cacheTTL==='30m'&&rule.maker==='OpenAI'&&id.startsWith('gpt-6'))price.cacheWrite=1.25*price.input
    return price
  }
  function clean(price){
    if(!price)return
    const result={currency:price.currency==='CNY'?'CNY':'USD'}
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
  return {set,automatic,clean,estimate,keys}
})()
if(typeof module!=='undefined')module.exports=tokenPricing

