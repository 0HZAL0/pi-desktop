const fs=require('node:fs')
const path=require('node:path')
const protocols={
  gpt:{name:'GPT',api:'openai-completions',url:'https://api.openai.com/v1'},
  claude:{name:'Claude',api:'anthropic-messages',url:'https://api.anthropic.com'},
  gemini:{name:'Gemini',api:'google-generative-ai',url:'https://generativelanguage.googleapis.com/v1beta'}
}
function normalize(id,value){
  if(!Object.hasOwn(protocols,id))throw Error('未知协议')
  let url
  try{url=new URL(value.trim())}catch{throw Error('请输入有效的接口地址')}
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if(url.protocol!=='https:'&&!(local&&url.protocol==='http:'))throw Error('请使用 HTTPS 或本机 HTTP 地址')
  if(url.username||url.password||/[?#$]/.test(url.href))throw Error('地址不能包含凭据、查询参数、变量或片段')
  let base=url.href.replace(/\/+$/,'')
  if(id==='claude')base=base.replace(/\/v1(?:\/messages)?$/,'')
  if(id==='gpt')base=base.replace(/\/chat\/completions$/,'')
  if(base===url.origin&&id!=='claude')base+=id==='gpt'?'/v1':'/v1beta'
  return base
}
function modelId(value){
  if(typeof value!=='string'||!value.trim()||value.length>256||/[\s?#\\$\x00-\x1f]/.test(value.trim()))throw Error('模型 ID 无效')
  return value.trim()
}
async function discover({id,baseUrl,key},fetch){
  const headers=id==='gpt'?{Authorization:'Bearer '+key}:id==='claude'
    ?{'x-api-key':key,'anthropic-version':'2023-06-01'}:{'x-goog-api-key':key}
  const url=new URL(baseUrl+(id==='claude'?'/v1/models':'/models'))
  const signal=AbortSignal.timeout(20000),models=new Set(),seen=new Set()
  for(;;){
    let response
    try{response=await fetch(url.href,{headers,signal,redirect:'error'})}
    catch{throw Error('获取失败，请检查网络和接口地址')}
    if(!response.ok)throw Error('获取模型失败（HTTP '+response.status+'），请检查地址、权限和密钥')
    const page=await response.json().catch(()=>null)
    const rows=id==='gemini'?page?.models:page?.data
    if(!Array.isArray(rows))throw Error('上游未返回有效的模型列表')
    for(const row of rows){
      if(id==='gemini'&&row?.supportedGenerationMethods&&!row.supportedGenerationMethods.includes('generateContent'))continue
      const raw=id==='gemini'?row?.name?.replace(/^models\//,''):row?.id
      if(raw)models.add(modelId(raw))
    }
    const cursor=id==='gemini'?page.nextPageToken:id==='claude'&&page.has_more&&page.last_id
    if(!cursor)break
    if(seen.has(cursor)||seen.size>=99)throw Error('上游分页异常')
    seen.add(cursor)
    url.searchParams.set(id==='gemini'?'pageToken':'after_id',cursor)
  }
  return [...models]
}
function createProviders(dir,storage,fetch){
  const file=path.join(dir,'providers.json')
  function read(){return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{}}
  async function resolve({id,url,key},saved){
    const baseUrl=normalize(id,url)
    key=key?.trim()
    if(!key&&saved?.baseUrl===baseUrl)key=(await storage.decryptStringAsync(Buffer.from(saved.secret,'base64'))).result
    if(!key||!/^[!-~]+$/.test(key)||key.includes('$')||key.startsWith('!'))throw Error('请为该地址填写有效的 API 密钥')
    return {id,baseUrl,key}
  }
  return {
    list(){
      const saved=read()
      return Object.entries(protocols).map(([id,{name,url}])=>({
        id,name,url:saved[id]?.baseUrl||url,models:saved[id]?.models||[],configured:!!saved[id]
      }))
    },
    discover:async arg=>discover(await resolve(arg,read()[arg.id]),fetch),
    async save(arg){
      const {id}=arg
      if(!Object.hasOwn(protocols,id))throw Error('未知协议')
      let entry
      if(!arg.remove){
        const {baseUrl,key}=await resolve(arg,read()[id])
        const models=[...new Set(arg.models.map(modelId))]
        if(!models.length)throw Error('请至少添加一个模型')
        if(!await storage.isAsyncEncryptionAvailable())throw Error('系统加密服务不可用')
        entry={baseUrl,models,secret:(await storage.encryptStringAsync(key)).toString('base64')}
      }
      const saved=read()
      if(entry)saved[id]=entry
      else delete saved[id]
      fs.writeFileSync(file+'.tmp',JSON.stringify(saved),{mode:0o600})
      fs.renameSync(file+'.tmp',file)
    },
    runtime(){
      return Promise.all(Object.entries(read()).map(async([id,saved])=>{
        const {baseUrl,key}=await resolve({id,url:saved.baseUrl},saved)
        const {name,api}=protocols[id]
        return {provider:'desktop-'+id,config:{name,api,baseUrl,apiKey:key,models:saved.models.map(id=>({
          id,name:id,reasoning:false,input:['text','image'],contextWindow:128000,maxTokens:8192,
          cost:{input:0,output:0,cacheRead:0,cacheWrite:0}
        }))}}
      }))
    }
  }
}
module.exports={createProviders,normalize,discover}
