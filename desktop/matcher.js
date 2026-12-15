// Keep the original request ID even when a prefix or alias resolves to another record.
function createMatcher({github,pi,aliases}){
  const index=new Map(),links=new Map(aliases.map(a=>[a.alias.toLowerCase(),a.target.toLowerCase()]))
  for(const [models,source] of [[pi,'Pi 内置库'],[github,'GitHub 模型库']]){
    for(const m of models)index.set(m.id.toLowerCase(),{...m,match:m.publisher?source+' · '+m.publisher+' 官方':source})
  }
  return (id,protocol,confirm=false)=>{
    const raw=id.toLowerCase(),key=raw.replace(/^(openai|anthropic|google|models|deepseek|xai)\//,'')
    const alias=links.get(raw)||links.get(key)
    const exact=index.get(alias)||index.get(raw)||index.get(key)
    const candidate=key.replace(/^(?:[^/]+\/)+/,'').replace(/(?:[-_:](?:\d{4}-?\d{2}-?\d{2}|latest|free|online|channel\d*|fast|vip|provisioned))$/,'')
    const suggestion=!exact&&index.get(candidate)
    const found=exact||confirm&&suggestion
    if(found){
      const supportedLevels=found.supportedLevels.filter(l=>protocol!=='gemini'||l!=='max')
      return {...found,id,api:protocol==='gpt'?found.api:'',supportedLevels:supportedLevels.length?supportedLevels:['off'],
        manual:[],match:found.match+(alias?' · 本地别名':suggestion?' · 已确认':'')}
    }
    const name=key.split('/').pop().replace(/^gpt-(\d+(?:\.\d+)?)/,'GPT_$1').replace(/[-_]+/g,' ')
      .replace(/^GPT /,'GPT-').replace(/\b[a-z]/g,c=>c.toUpperCase())
    return {id,name:name||id,images:true,contextWindow:128000,maxTokens:8192,api:'',manual:[],
      supportedLevels:protocol==='gemini'?['off','low','medium','high']:['off','low','medium','high','xhigh','max'],
      match:suggestion?'待确认 · '+suggestion.name:'本地规则 · 默认参数',suggestion:suggestion?.name}
  }
}
if(typeof module!=='undefined')module.exports=createMatcher
