// Keep the original request ID even when a prefix or alias resolves to another record.
function createMatcher({github,supplements=[],pi,aliases}){
  const pricing=typeof module!=='undefined'?require('./prices.js'):tokenPricing
  const index=new Map(),links=new Map(aliases.map(a=>[a.alias.toLowerCase(),a.target.toLowerCase()]))
  for(const [models,source] of [[pi,'Pi 内置库'],[supplements,'models.dev 参考'],[github,'GitHub 模型库']]){
    for(const m of models){
      const origin=m.officialUrl?'官方 + models.dev':source
      const match=m.publisher?m.publisher+' 官方'+(m.defaults?.length?' · '+m.defaults.map(k=>
        ({contextWindow:'上下文',maxTokens:'输出',supportedLevels:'档位'})[k]).join('、')+'待核对':' · GitHub'):origin+(m.estimated?' · 档位待核对':'')
      const effort=m.review?(' · 思考设置来自'+(m.review.source.startsWith('https://github.com/')?' models.dev':'官方')+' · '+m.review.note):''
      index.set(m.id.toLowerCase(),{...m,match:match+effort})
    }
  }
  return (id,protocol,confirm=false)=>{
    const raw=id.toLowerCase(),key=raw.replace(/^(openai|anthropic|google|models|deepseek|xai|x-ai|z-ai|zai|moonshotai|minimax|qwen|mistralai|cohere|stepfun|xiaomi|meta)\//,'')
    const alias=links.get(raw)||links.get(key)
    const linked=index.get(alias)
    const exact=linked||index.get(pricing.resolveId(raw,index,true))
    const candidate=key.replace(/^(?:[^/]+\/)+/,'').replace(/(?:[-_:](?:\d{4}-?\d{2}-?\d{2}|latest|free|online|channel\d*|fast|vip|provisioned))$/,'')
    const suggestion=!exact&&index.get(candidate)
    const found=exact||confirm&&suggestion
    if(found){
      const supportedLevels=found.supportedLevels.filter(l=>protocol!=='gemini'||l!=='max')
      return {...found,id,api:protocol==='gpt'?found.api:'',supportedLevels:supportedLevels.length?supportedLevels:['off'],
        manual:[],match:found.match+(linked?' · 本地别名':suggestion?' · 已确认':raw!==found.id.toLowerCase()?' · 参考 '+found.id:''),
        rule:linked?'alias':suggestion?'confirmed':raw===found.id.toLowerCase()?'exact':'prefix',matchedId:found.id}
    }
    const name=key.split('/').pop().replace(/^gpt-(\d+(?:\.\d+)?)/,'GPT_$1').replace(/[-_]+/g,' ')
      .replace(/^GPT /,'GPT-').replace(/\b[a-z]/g,c=>c.toUpperCase())
    return {id,name:name||id,images:true,contextWindow:128000,maxTokens:8192,api:'',manual:[],
      supportedLevels:protocol==='gemini'?['off','low','medium','high']:['off','low','medium','high','xhigh','max'],
      rule:suggestion?'pending':'fallback',matchedId:suggestion?.id,
      match:suggestion?'待确认 · '+suggestion.name:'本地规则 · 默认参数',suggestion:suggestion?.name}
  }
}
if(typeof module!=='undefined')module.exports=createMatcher
