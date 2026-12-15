const fs=require('node:fs'),path=require('node:path')
const bundled=require('./catalog.json')
const url='https://raw.githubusercontent.com/0HZAL0/pi-desktop/refs/heads/codex%2Fmodel-catalog/catalog.json'
const levels=['off','low','medium','high','xhigh','max']
const validId=id=>typeof id==='string'&&/^[a-z0-9][\w./:-]{0,255}$/i.test(id)
function validate(data){
  const seen=new Set()
  if(!Number.isSafeInteger(data.version)||!Array.isArray(data.models)||!data.models.length||data.models.length>5000)
    throw Error('模型库版本或条目无效')
  const models=data.models.map(({id,name,contextWindow,maxTokens,images,supportedLevels,api=''})=>{
    if(!validId(id)||seen.has(id.toLowerCase())||typeof name!=='string'||!name.trim()||name.length>128||
      !Number.isSafeInteger(contextWindow)||!Number.isSafeInteger(maxTokens)||contextWindow>100000000||
      maxTokens<1||maxTokens>contextWindow||typeof images!=='boolean'||!['','chat','responses'].includes(api)||
      !Array.isArray(supportedLevels)||!supportedLevels.length||supportedLevels.length>6||!supportedLevels.every(l=>levels.includes(l)))
      throw Error('模型库参数无效')
    seen.add(id.toLowerCase())
    return {id,name,contextWindow,maxTokens,images,supportedLevels,api}
  })
  return {version:data.version,models}
}
let pi
function builtins(){
  if(pi)return pi
  const {MODELS}=require('../node_modules/@earendil-works/pi-ai/dist/models.generated.js')
  const {getSupportedThinkingLevels}=require('../node_modules/@earendil-works/pi-ai/dist/models.js')
  pi=['openai','anthropic','google','deepseek','mistral','moonshotai','minimax','xai','zai','xiaomi','meta']
    .flatMap(p=>Object.values(MODELS[p]||{})).filter(m=>m.type==='chat'&&m.contextWindow>=m.maxTokens)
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
    return {...settings,version:current.version,count:current.models.length}
  }
  function configure({auto,alias,target}){
    let aliases=settings.aliases
    if(alias!==undefined){
      if(!validId(alias)||target!==null&&(!validId(target)||![...current.models,...builtins()].some(m=>m.id.toLowerCase()===target.toLowerCase())))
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
  return {status,configure,update,
    automatic:()=>{if(settings.auto&&Date.now()-(settings.checked||0)>=86400000)return update()},
    records:()=>({...status(),github:current.models,pi:builtins()})}
}
module.exports={createCatalog,validate}
