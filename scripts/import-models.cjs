// Offline maintenance tool. Read a reviewed models.dev snapshot, never a gateway's /models.
const fs=require('node:fs'),path=require('node:path')
const {validate,createCatalog}=require('../desktop/catalog.cjs')
const catalog=structuredClone(require('../desktop/catalog.json'))
const providers={
  openai:/^gpt-.*-healthcare$/i,google:/^(gemma-4-|gemini-(2\.5-flash-lite$|(?:flash(-lite)?|pro)-latest$))/i,
  xai:/^grok-4\.(?:[34567]$|20-0309-)/i,moonshotai:/^kimi-k/i,zai:/^glm-/i,minimax:/^minimax-m/i,
  xiaomi:/^mimo-/i,meta:/^muse-/i,mistral:/^(ministral|mistral|magistral|codestral|voxtral-small)-/i,
  cohere:/^(command-|c4ai-|tiny-aya-|north-mini-code)/i,alibaba:/^qwen(?!-mt|-vl-ocr)/i,
  'alibaba-cn':/^qwen(?!-mt|-vl-ocr|.*-omni|-deep-research)/i,stepfun:/^step-/i,bailing:/^ling-/i,
  volcengine:/^doubao-seed-(?!translation)/i,byteplus:/^(dola-)?seed-/i,
  'tencent-tokenhub':/^hy\d/i,'tencent-token-plan':/^hy\d/i,inception:/^mercury-(?!edit)/i,
  longcat:/^longcat-/i,upstage:/^solar-/i,sarvam:/^sarvam-/i,sensenova:/^sensenova-/i,
  'huawei-maas':/^openpangu-/i,nvidia:/^nvidia\/nemotron-(?!.*safety)/i,nova:/^nova-/i,
  'amazon-bedrock':/^amazon\.nova-/i,arcee:/^trinity-/i,reflection:/^beam-/i,
  poolside:/^poolside\/laguna-/i,sakana:/^(fugu|sakana-)/i,humain:/^humain-/i,
  watsonx:/^ibm\/granite-/i,agnes:/^agnes-/i,'kimi-code-plan-global':/^kimi-for-coding/i,
  'zhipuai':/^glm-/i,'stepfun-ai':/^step-/i,'moonshotai-cn':/^kimi-k/i
}
// Where a first-party page documents only part of a model, pin those fields here.
// An unavailable max output is not inferred from the vendor's context length.
function override(reference,id){
  if(reference==='alibaba'&&/^qwen(4-max|3\.8-max|3\.6-(27b|35b-a3b)|3\.5-omni-(plus|flash))$/.test(id))return {
    url:'https://www.alibabacloud.com/help/en/model-studio/'+id.replace('.','-'),
    values:/^qwen3\.[56]/.test(id)?{contextWindow:262144,maxTokens:65536}:
      {contextWindow:1000000,maxTokens:id==='qwen4-max'?262144:131072}
  }
  if(reference==='xai'&&!id.startsWith('grok-4.20'))return {
    url:'https://docs.x.ai/developers/models/'+id,
    values:{contextWindow:id==='grok-4.3'?1000000:500000,images:true,
      supportedLevels:id==='grok-4.3'?['off','low','medium','high','xhigh']:['low','medium','high','xhigh']}
  }
  if(reference==='minimax'&&/^MiniMax-M(4|3\.1-Flash)/i.test(id))return {
    url:'https://platform.minimax.io/docs/api-reference/text-openai-api',
    values:{supportedLevels:['low','medium','high','xhigh','max']}
  }
  if(reference.startsWith('moonshotai')&&/^kimi-k[23]/i.test(id))return {
    url:'https://platform.kimi.ai/docs/pricing/chat',values:{contextWindow:/^kimi-k3/i.test(id)?1048576:262144}
  }
}
function supplement(db,pi,asOf){
  const known=new Set(catalog.models.map(m=>m.id.toLowerCase()))
  const out=[]
  for(const [reference,pattern] of Object.entries(providers)){
    for(const m of Object.values(db[reference].models)){
      const id=m.id,key=id.toLowerCase()
      const legacyKimi=reference.startsWith('moonshotai')&&/^kimi-k2\.(6|7-code(-highspeed)?)$/.test(key)&&asOf<'2027-01-01'
      if(known.has(key)||!pattern.test(id)||/embed|rerank|audio|tts|transcri|image-gen/i.test(id)||
        (m.status==='deprecated'&&!legacyKimi)||m.release_date>asOf||
        !m.modalities?.input.includes('text')||!m.modalities.output.includes('text')||
        !m.limit?.context||!m.limit.output||m.limit.context<m.limit.output)continue
      const builtin=pi.find(row=>row.id.toLowerCase()===key)
      const effort=m.reasoning_options?.find(o=>o.type==='effort')?.values||[]
      const mapped=effort.map(l=>l==='none'?'off':l)
      const toggle=m.reasoning_options?.some(o=>o.type==='toggle')
      if(toggle&&mapped.length)mapped.push('off')
      const levels=['off','low','medium','high','xhigh','max'].filter(l=>mapped.includes(l))
      const estimated=m.reasoning&&!levels.length
      const supportedLevels=!m.reasoning?['off']:levels.length?levels:toggle?['off','high']:builtin?.supportedLevels||['off']
      const primary=override(reference,id)
      out.push({id,name:m.name,contextWindow:m.limit.context,maxTokens:m.limit.output,
        images:m.modalities.input.includes('image'),supportedLevels,api:reference==='openai'?'responses':'',
        source:'https://models.dev/api.json',reference,estimated:!!estimated,
        ...(primary&&{...primary.values,officialUrl:primary.url,officialFields:Object.keys(primary.values),verifiedOn:'2026-12-16'})})
      known.add(key)
    }
  }
  // Retain field-level reviews across refreshes of the secondary index.
  const reviewed=new Map(catalog.supplements.filter(m=>m.officialFields||m.review).map(m=>[m.id,m]))
  for(const m of out){
    const old=reviewed.get(m.id)
    if(old?.review&&old.reference===m.reference){
      m.review=old.review
      m.supportedLevels=old.supportedLevels
      m.estimated=false
    }
    if(!old?.officialFields||old.verifiedOn<(m.verifiedOn||''))continue
    for(const key of old.officialFields)m[key]=old[key]
    if(old.officialFields.includes('supportedLevels'))m.estimated=false
    for(const key of ['officialUrl','officialFields','effortSource','verifiedOn'])m[key]=old[key]
  }
  return out.sort((a,b)=>a.id<b.id?-1:1)
}
const [file,version]=process.argv.slice(2)
if(!file||!/^\d{10}$/.test(version)||Number(version)<=catalog.version)
  throw Error('用法：node scripts/import-models.cjs 本地快照.json 新版本YYYYMMDDNN')
const asOf=version.replace(/^(\d{4})(\d\d)(\d\d)\d\d$/,'$1-$2-$3')
const db=JSON.parse(fs.readFileSync(file,'utf8'))
const pi=createCatalog(__dirname).records().pi
catalog.supplements=supplement(db,pi,asOf)
catalog.version=Number(version)
validate(catalog)
if(!catalog.supplements.length)throw Error('未找到可导入模型')
fs.writeFileSync(path.join(__dirname,'../desktop/catalog.json'),JSON.stringify(catalog,null,2)+'\n')
console.log(catalog.models.length,'官方条目',catalog.supplements.length,'补充条目')
