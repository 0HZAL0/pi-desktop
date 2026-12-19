const fs=require('node:fs'),path=require('node:path')
const bundled=require('./catalog.json')
const url='https://raw.githubusercontent.com/0HZAL0/pi-desktop/refs/heads/codex%2Fmodel-catalog/catalog.json'
const levels=['off','low','medium','high','xhigh','max']
const validId=id=>typeof id==='string'&&/^[a-z0-9][\w./:-]{0,255}$/i.test(id)
// Model identity determines the publisher, regardless of the gateway or wire protocol.
const publishers=[
  [/^(gpt-|chat-latest$|o[1-9](?:-|$))/i,'OpenAI',['https://developers.openai.com/api/docs/','https://platform.openai.com/docs/']],
  [/^claude-/i,'Anthropic',['https://platform.claude.com/docs/','https://docs.anthropic.com/']],
  [/^gemini-/i,'Google',['https://ai.google.dev/gemini-api/docs/','https://aistudio.google.com/docs/','https://docs.cloud.google.com/gemini/']],
  [/^deepseek-/i,'DeepSeek',['https://api-docs.deepseek.com/']],
  [/^glm-/i,'智谱',['https://docs.z.ai/','https://docs.bigmodel.cn/']],
  [/^minimax-/i,'MiniMax',['https://platform.minimax.io/docs/']],
  [/^kimi-/i,'Moonshot AI',['https://platform.kimi.ai/docs/']],
  [/^qwen/i,'阿里云',['https://www.alibabacloud.com/help/en/model-studio/']],
  [/^ernie-/i,'百度',['https://cloud.baidu.com/product/qianfan_home/','https://cloud.baidu.com/doc/qianfan-api/']],
  [/^command-/i,'Cohere',['https://docs.cohere.com/']],
  [/^grok-/i,'xAI',['https://docs.x.ai/']]
]
function provenance(id,source,effortSource,verifiedOn){
  const publisher=publishers.find(([pattern])=>pattern.test(id))
  const trusted=value=>{
    if(typeof value!=='string'||value.length>512||!URL.canParse(value))return false
    const url=new URL(value)
    return !url.username&&!url.password&&publisher[2].some(base=>url.href.startsWith(base))
  }
  if(!publisher||!trusted(source)||!trusted(effortSource)||
    typeof verifiedOn!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(verifiedOn)||
    !Number.isFinite(Date.parse(verifiedOn))||new Date(verifiedOn).toISOString().slice(0,10)!==verifiedOn)
    throw Error('模型官方来源或核对日期无效：'+id)
  return {publisher:publisher[1],source,effortSource,verifiedOn}
}
function validate(data){
  const seen=new Set()
  if(!Number.isSafeInteger(data.version)||!Array.isArray(data.models)||!data.models.length||data.models.length>5000)
    throw Error('模型库版本或条目无效')
  function readModel({id,name,contextWindow,maxTokens,images,supportedLevels,api='',source,effortSource,verifiedOn,reference,estimated,officialUrl,officialFields,defaults},official){
    if(!validId(id)||seen.has(id.toLowerCase())||typeof name!=='string'||!name.trim()||name.length>128||
      !Number.isSafeInteger(contextWindow)||!Number.isSafeInteger(maxTokens)||contextWindow>100000000||
      maxTokens<1||maxTokens>contextWindow||typeof images!=='boolean'||!['','chat','responses'].includes(api)||
      !Array.isArray(supportedLevels)||!supportedLevels.length||supportedLevels.length>6||!supportedLevels.every(l=>levels.includes(l)))
      throw Error('模型库参数无效')
    seen.add(id.toLowerCase())
    const model={id,name,contextWindow,maxTokens,images,supportedLevels,api}
    if(official){
      if(defaults!==undefined){
        if(!Array.isArray(defaults)||defaults.length>3||!defaults.every(k=>['supportedLevels','contextWindow','maxTokens'].includes(k)))
          throw Error('默认字段无效')
        model.defaults=defaults
      }
      return {...model,...provenance(id,source,effortSource,verifiedOn)}
    }
    if(source!=='https://models.dev/api.json'||typeof reference!=='string'||!/^[-a-z0-9]{1,48}$/.test(reference))
      throw Error('模型补充来源无效')
    if(officialUrl!==undefined||officialFields!==undefined){
      provenance(id,officialUrl,officialUrl,verifiedOn)
      if(!Array.isArray(officialFields)||!officialFields.length||officialFields.length>6||
        !officialFields.every(k=>['name','contextWindow','maxTokens','images','supportedLevels','api'].includes(k)))
        throw Error('官方字段无效')
      Object.assign(model,{officialUrl,officialFields,verifiedOn})
    }
    return {...model,source,reference,estimated:estimated===true}
  }
  const models=data.models.map(m=>readModel(m,true))
  const extra=data.supplements??[]
  if(!Array.isArray(extra)||models.length+extra.length>5000)throw Error('补充模型库无效')
  const rates={}
  const domains={OpenAI:'developers.openai.com',Anthropic:'platform.claude.com',Google:'ai.google.dev'}
  for(const [id,r] of Object.entries(data.rates||{})){
    const valid=a=>Array.isArray(a)&&a.length===4&&a.every(n=>n===null||Number.isFinite(n)&&n>=0&&n<1e9)
    if(!seen.has(id)||!valid(r.base)||r.high&&!valid(r.high)||r.limit!=null&&!(Number.isSafeInteger(r.limit)&&r.limit>0)||
      !Object.hasOwn(domains,r.maker)||!r.source.startsWith('https://'+domains[r.maker]+'/'))throw Error('模型价格规则无效')
    rates[id]={maker:r.maker,source:r.source,base:r.base,high:r.high,limit:r.limit}
  }
  return {version:data.version,models,...(data.rates?{rates}:{}),supplements:extra.map(m=>readModel(m,false))}
}
let pi
function builtins(){
  if(pi)return pi
  const {MODELS}=require('../node_modules/@earendil-works/pi-ai/dist/models.generated.js')
  const {getSupportedThinkingLevels}=require('../node_modules/@earendil-works/pi-ai/dist/models.js')
  pi=['openai','anthropic','google','deepseek','mistral','moonshotai','minimax','xai','zai','xiaomi','meta']
    .flatMap(p=>Object.values(MODELS[p]||{})).filter(m=>m.type==='chat'&&m.contextWindow>=m.maxTokens)
    // OpenAI shut these IDs down on 2026-12-11. Older Pi versions still list them.
    .filter(m=>m.provider!=='openai'||!/^(gpt-5(-mini|-nano|-pro)?|o3(-pro)?)$/.test(m.id))
    .map(m=>({id:m.id,name:m.name,contextWindow:m.contextWindow,maxTokens:m.maxTokens,images:m.input.includes('image'),
      supportedLevels:getSupportedThinkingLevels(m).filter(l=>levels.includes(l)),api:m.api==='openai-responses'?'responses':''}))
    .filter(m=>m.supportedLevels.length)
  return pi
}
function createCatalog(dir,fetch){
  const cache=path.join(dir,'model-catalog.json'),prefs=path.join(dir,'catalog-settings.json')
  function write(file,value){
    fs.writeFileSync(file+'.tmp',JSON.stringify(value))
    fs.renameSync(file+'.tmp',file)
  }
  let current=validate(bundled),settings={auto:true,aliases:[]},pending
  try{
    const saved=validate(JSON.parse(fs.readFileSync(cache,'utf8')))
    if(saved.version>current.version)current=saved
  }catch{}
  try{
    const saved=JSON.parse(fs.readFileSync(prefs,'utf8'))
    if(Array.isArray(saved.aliases))settings={...settings,...saved}
  }catch{}
  function status(){
    return {...settings,version:current.version,count:current.models.length+current.supplements.length,
      official:current.models.length,extra:current.supplements.length}
  }
  function configure({auto,alias,target}){
    let aliases=settings.aliases
    if(alias!==undefined){
      if(!validId(alias)||target!==null&&(!validId(target)||![...current.models,...current.supplements,...builtins()].some(m=>m.id.toLowerCase()===target.toLowerCase())))
        throw Error('请填写有效别名和库中已有的模型 ID')
      aliases=aliases.filter(a=>a.alias.toLowerCase()!==alias.toLowerCase())
      if(target)aliases.push({alias,target})
    }
    const next={...settings,aliases,auto:typeof auto==='boolean'?auto:settings.auto}
    write(prefs,next)
    settings=next
    return status()
  }
  async function download(){
    const response=await fetch(url,{credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)})
    if(!response.ok)throw Error('模型库下载失败')
    let size=0
    const chunks=[]
    for await(const chunk of response.body){
      size+=chunk.length
      if(size>2097152)throw Error('模型库文件过大')
      chunks.push(chunk)
    }
    const next=validate(JSON.parse(Buffer.concat(chunks).toString()))
    if(next.version<current.version)throw Error('远端模型库版本过旧')
    if(next.version>current.version){
      write(cache,next)
      current=next
    }
    settings.checked=Date.now()
    return configure({})
  }
  function update(){
    return pending??=download().finally(()=>{pending=null})
  }
  function importSettings({auto,aliases}){
    if(typeof auto!=='boolean'||!Array.isArray(aliases)||aliases.some(a=>!validId(a.alias)||!validId(a.target)))throw Error('模型匹配规则无效')
    const next={...settings,auto,aliases:aliases.map(({alias,target})=>({alias,target}))}
    write(prefs,next)
    settings=next
  }
  const rates=()=>({...require('./official-prices.json').items,...current.rates})
  return {rates,status,configure,update,importSettings,
    automatic:()=>{if(settings.auto&&Date.now()-(settings.checked||0)>=86400000)return update()},
    records:()=>({...status(),github:current.models,supplements:current.supplements,pi:builtins()})}
}
module.exports={createCatalog,validate}
