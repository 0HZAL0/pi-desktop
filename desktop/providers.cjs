const fs=require('node:fs')
const path=require('node:path')
const {isDeepStrictEqual}=require('node:util')
const {applySessionHeaders}=require('./provider-headers.cjs')
const protocols={
  gpt:{name:'GPT',api:'openai-completions',url:'https://api.openai.com/v1'},
  claude:{name:'Claude',api:'anthropic-messages',url:'https://api.anthropic.com'},
  gemini:{name:'Gemini',api:'google-generative-ai',url:'https://generativelanguage.googleapis.com/v1beta'}
}
function normalize(id,value,autoSuffix=true){
  if(!Object.hasOwn(protocols,id))throw Error('未知协议')
  let url
  try{url=new URL(value.trim())}catch{throw Error('请输入有效的接口地址')}
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if(url.protocol!=='https:'&&!(local&&url.protocol==='http:'))throw Error('请使用 HTTPS 或本机 HTTP 地址')
  if(url.username||url.password||/[?#$]/.test(url.href))throw Error('地址不能包含凭据、查询参数、变量或片段')
  let base=url.href.replace(/\/+$/,'')
  if(id==='claude')base=base.replace(/\/messages$/,'')
  if(id==='gpt')base=base.replace(/\/(?:chat\/completions|responses)$/,'')
  if(autoSuffix&&!/\/v\d+(?:\.\d+)?(?:alpha|beta|preview)?\d*$/i.test(new URL(base).pathname))
    base+=id==='gemini'?'/v1beta':'/v1'
  return base
}
function modelId(value){
  if(typeof value!=='string'||!value.trim()||value.length>256||/[\s?#\\$\x00-\x1f]/.test(value.trim()))throw Error('模型 ID 无效')
  return value.trim()
}
function auth(id,key){
  const headers=id==='gpt'?{Authorization:'Bearer '+key}:id==='claude'
    ?{'x-api-key':key,'anthropic-version':'2023-06-01'}:{'x-goog-api-key':key}
  if(!key)delete headers[Object.keys(headers)[0]]
  return headers
}
async function discover({id,baseUrl,key},fetch,details=false){
  const headers=applySessionHeaders(auth(id,key),{baseUrl},randomUUID())
  const url=new URL(baseUrl+'/models')
  const signal=AbortSignal.timeout(20000),models=new Set(),seen=new Set(),noTools=new Set(),hasTools=new Set()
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
      if(raw){
        const name=modelId(raw)
        models.add(name)
        if(id==='gpt'&&(row.capabilities?.tool_calling===true||row.supports_tools===true||
          Array.isArray(row.supported_parameters)&&row.supported_parameters.includes('tools')))hasTools.add(name)
        if(id==='gpt'&&(row.capabilities?.tool_calling===false||row.supports_tools===false||
          Array.isArray(row.supported_parameters)&&row.supported_parameters.length&&
          row.supported_parameters.every(p=>typeof p==='string')&&!row.supported_parameters.includes('tools')))noTools.add(name)
      }
    }
    const cursor=id==='gemini'?page.nextPageToken:id==='claude'&&page.has_more&&page.last_id
    if(!cursor)break
    if(seen.has(cursor)||seen.size>=99)throw Error('上游分页异常')
    seen.add(cursor)
    url.searchParams.set(id==='gemini'?'pageToken':'after_id',cursor)
  }
  return details?{ids:[...models],noTools:[...noTools],hasTools:[...hasTools]}:[...models]
}
const {randomUUID}=require('node:crypto')
const levels=['off','minimal','low','medium','high','xhigh','max']
function supportedLevels(m,protocol){
  const allowed=levels.filter(l=>l!=='minimal'&&!(protocol==='gemini'&&l==='max'))
  if(m.supportedLevels===undefined)return protocol==='gemini'?allowed.filter(l=>l!=='xhigh'):allowed
  if(!Array.isArray(m.supportedLevels))throw Error('思考强度列表无效')
  const selected=allowed.filter(l=>m.supportedLevels.includes(l)||l==='low'&&m.supportedLevels.includes('minimal'))
  if(!selected.length)throw Error('请为 '+m.id+' 至少选择一个支持的思考档位')
  // Older editor versions could add "off" to a fixed-reasoning model.
  return m.thinkingControl==='fixed'&&selected.length>1?selected.filter(l=>l!=='off'):selected
}
function cleanModel(m,rules){
  if(typeof m==='string')m={id:m}
  const id=modelId(m.id),name=m.name?.trim()||id
  const control=m.thinkingControl??m.review?.mode
  const contextWindow=m.contextWindow??128000,maxTokens=m.maxTokens??8192
  const effective=resolveCapabilities({...m,contextWindow,maxTokens},rules)
  if(!Number.isSafeInteger(contextWindow)||!Number.isSafeInteger(maxTokens)||contextWindow<1||maxTokens<1||effective.contextWindow<effective.maxTokens)
    throw Error('上下文和最大输出须为正整数，输出不能超过上下文')
  return {id,name,contextWindow,maxTokens,...(m.tools===false&&{tools:false}),images:m.images!==false,price:require('./prices.js').clean(m.price),
    supportedLevels:m.supportedLevels,
    thinkingControl:['fixed','toggle','template'].includes(control)?control:undefined,
    manual:Array.isArray(m.manual)?m.manual.filter(k=>['name','contextWindow','maxTokens','api','images','supportedLevels'].includes(k)):undefined,
    match:typeof m.match==='string'?m.match.slice(0,320):undefined,
    rule:['alias','confirmed','exact','prefix','pending','fallback'].includes(m.rule)?m.rule:undefined,
    matchedId:m.matchedId?modelId(m.matchedId):undefined,
    level:m.level==='minimal'?'low':levels.includes(m.level)?m.level:'off',api:['chat','responses'].includes(m.api)?m.api:''}
}
function apiFor(item,m){
  if(item.protocol!=='gpt')return protocols[item.protocol].api
  return (m.api||item.api)==='responses'?'openai-responses':'openai-completions'
}
async function probe({id,baseUrl,key},api,model,fetch){
  const headers=applySessionHeaders({...auth(id,key),'Content-Type':'application/json'},{baseUrl},randomUUID())
  const messages=[{role:'user',content:'Reply OK'}]
  const [suffix,body]=api==='openai-responses'?['/responses',{model,input:'Reply OK',max_output_tokens:128,store:false}]
    :id==='gemini'?['/models/'+encodeURIComponent(model)+':generateContent',{contents:[{parts:[{text:'Reply OK'}]}],generationConfig:{maxOutputTokens:128}}]
    :id==='claude'?['/messages',{model,messages,max_tokens:128}]
    :['/chat/completions',{model,messages,max_completion_tokens:128}]
  let response
  try{response=await fetch(baseUrl+suffix,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(25000),redirect:'error'})}
  catch{throw Error('连接失败，请检查网络和接口地址')}
  if(!response.ok)throw Error('测试失败（HTTP '+response.status+'），请检查地址、协议、模型和密钥')
  const result=await response.json().catch(()=>null)
  const output=api==='openai-responses'?result?.output:id==='gemini'?result?.candidates:id==='claude'?result?.content:result?.choices
  const text=v=>typeof v==='string'&&!!v.trim()
  const parts=v=>Array.isArray(v)&&v.some(p=>!p?.thought&&(!p?.type||['text','output_text'].includes(p.type))&&text(p?.text))
  const blocked=value=>/^(failed|error|cancelled|canceled|content_filter|safety|blocked|blocklist|prohibited_content|recitation|refusal|spii)$/i.test(value)
  const valid=!blocked(result?.status)&&!result?.promptFeedback?.blockReason&&Array.isArray(output)&&output.some(item=>{
    if(item?.error||[item?.status,item?.finish_reason,item?.finishReason,item?.stop_reason,result?.stop_reason].some(blocked))return false
    if(api==='openai-responses')return item?.type==='message'&&parts(item.content)
    if(id==='gemini')return parts(item?.content?.parts)
    if(id==='claude')return item?.type==='text'&&text(item.text)
    return text(item?.message?.content)||parts(item?.message?.content)
  })
  if(result?.error||!valid)throw Error('服务已响应，但没有收到有效的模型文本回复')
}
function cleanCapabilities(values,protocol,models){
  if(values==null)return
  if(typeof values!=='object'||Array.isArray(values))throw Error('提供商能力设置无效')
  const rules={}
  for(const k of ['contextWindow','maxTokens'])if(values[k]!=null){
    if(!Number.isSafeInteger(values[k])||values[k]<1||values[k]>100000000)throw Error('提供商窗口和输出上限须为正整数')
    rules[k]=values[k]
  }
  if(values.images!=null){
    if(typeof values.images!=='boolean')throw Error('图片能力无效')
    rules.images=values.images
  }
  if(values.supportedLevels!=null)rules.supportedLevels=supportedLevels({id:'所有模型',supportedLevels:values.supportedLevels},protocol)
  if(!Object.keys(rules).length)return
  for(const m of models){
    const effective=resolveCapabilities(m,rules)
    if(effective.maxTokens>effective.contextWindow)throw Error(m.id+' 的最大输出超过提供商合并后的上下文')
    if(effective.thinkingControl==='fixed'&&effective.supportedLevels?.every(l=>l==='off'))throw Error(m.id+' 不能关闭思考')
  }
  return rules
}
function resolveCapabilities(model,rules){
  // Legacy models without provenance are manual, matching the model editor.
  if(!rules||!Array.isArray(model.manual))return model
  const m={...model}
  for(const key of ['contextWindow','maxTokens','images','supportedLevels'])if(rules[key]!=null&&!model.manual.includes(key))m[key]=rules[key]
  return m
}
function stampRates(item,previous){
  const rules=p=>JSON.stringify([p?.billing,...(p?.models||[]).filter(m=>m.price).map(m=>[m.id,m.price]).sort(([a],[b])=>a.localeCompare(b))])
  if(rules(item)!==rules(previous))item.ratesFrom=Date.now()
  else if(previous?.ratesFrom)item.ratesFrom=previous.ratesFrom
}
function createProviders(dir,storage,fetch,catalog){
  const file=path.join(dir,'providers.json')
  // The editor only receives an opaque revision, never the encrypted key.
  const revisionKey=randomUUID()
  const revision=({secret,baseUrl,...item})=>require('node:crypto').createHmac('sha256',revisionKey)
    .update(JSON.stringify([secret,baseUrl,item])).digest('hex')
  function read(){
    if(!fs.existsSync(file))return []
    const data=JSON.parse(fs.readFileSync(file,'utf8'))
    // Keep legacy provider identifiers so existing session preferences remain valid.
    const items=Array.isArray(data)?data:Object.entries(data).map(([id,p])=>({id,protocol:id,name:protocols[id].name,enabled:true,
      api:'chat',baseUrl:p.baseUrl,secret:p.secret,models:p.models.map(m=>cleanModel(m))}))
    let match
    return items.map(p=>{
      // Older configurations stored drag order directly in the model array.
      p.manualOrder??=p.models.length>1
      for(const m of p.models){
        if(m.level==='minimal')m.level='low'
        if(m.supportedLevels!==undefined)continue
        // Before per-model controls, level was a preference, not a capability list.
        // Resolve missing capabilities before list() or runtime() can synthesize all levels.
        match??=require('./matcher.js')((catalog??require('./catalog.cjs').createCatalog(dir)).records())
        const record=match(m.id,p.protocol)
        m.supportedLevels=record.supportedLevels
        m.thinkingControl=record.review?.mode
        // Preserve legacy values which differ from the old add-model defaults on rematch.
        const defaults={name:m.id,contextWindow:128000,maxTokens:8192,images:true,api:''}
        m.manual??=Object.keys(defaults).filter(k=>m[k]!=null&&m[k]!==defaults[k])
      }
      // Older Anthropic entries stored the SDK root, other entries the effective base.
      if(typeof p.autoSuffix==='boolean')return p
      const url=p.baseUrl,baseUrl=p.protocol==='claude'?url+'/v1':url
      return {...p,url,baseUrl,autoSuffix:normalize(p.protocol,url)===baseUrl}
    })
  }
  function write(items){
    fs.writeFileSync(file+'.tmp',JSON.stringify(items),{mode:0o600})
    fs.renameSync(file+'.tmp',file)
  }
  async function resolve(arg,saved){
    const id=arg.protocol,baseUrl=normalize(id,arg.url,arg.autoSuffix??saved?.autoSuffix)
    let key=arg.key?.trim()||''
    if(!key&&saved?.secret&&!arg.clearKey){
      const sameInput=normalize(id,arg.url,false)===normalize(id,saved.url,false)
      if((saved.baseUrl!==baseUrl&&!sameInput)||saved.protocol!==id)throw Error('地址或协议已变更，请重新填写密钥或选择清除密钥')
      key=(await storage.decryptStringAsync(Buffer.from(saved.secret,'base64'))).result
    }
    if(key&&(!/^[!-~]+$/.test(key)||key.includes('$')||key.startsWith('!')))throw Error('密钥格式无效')
    return {id,baseUrl,key}
  }
  const find=id=>read().find(p=>p.id===id)
  return {
    async backup(includeKeys){
      const providers=[],keys=[]
      for(const {secret,baseUrl,...p} of read()){
        providers.push(p)
        if(includeKeys&&secret)keys.push({id:p.id,key:(await storage.decryptStringAsync(Buffer.from(secret,'base64'))).result})
      }
      return includeKeys?{providers,keys}:{providers}
    },
    async prepareImport(data,{includeProviders,includeKeys,overwrite,restore}){
      const baseline=read()
      const items=restore?[]:structuredClone(baseline),ids=new Map(),names=new Set()
      let imported=0,secrets=0,skipped=0
      for(const p of data.providers){
        if(!/^(gpt|claude|gemini|[0-9a-f-]{36})$/.test(p.id)||ids.has(p.id)||!p.name?.trim()||names.has(p.name.trim()))
          throw Error('提供商名称或标识无效')
        names.add(p.name.trim())
        const autoSuffix=p.autoSuffix!==false
        const baseUrl=normalize(p.protocol,p.url,autoSuffix)
        const prev=items.find(i=>i.id===p.id)||items.find(i=>i.name===p.name.trim())
        const id=prev?.id||p.id
        if([...ids.values()].includes(id))throw Error('提供商匹配冲突')
        ids.set(p.id,id)
        const same=prev&&prev.protocol===p.protocol&&prev.baseUrl===baseUrl
        const key=includeKeys&&data.keys?.find(k=>k.id===p.id)?.key
        const apply=includeProviders&&(!prev||overwrite)
        if(!apply&&!same){skipped++;continue}
        if(apply&&prev?.secret&&!same&&!key)throw Error('提供商「'+p.name+'」的接口发生变化，无法安全保留原密钥')
        let item=prev
        if(apply){
          const models=p.models.map(m=>cleanModel(m,p.capabilities))
          for(const m of models)m.supportedLevels=supportedLevels(m,p.protocol)
          if(new Set(models.map(m=>m.id)).size!==models.length||items.some(i=>i.id!==id&&i.name===p.name.trim()))throw Error('提供商名称或模型 ID 冲突')
          item={id,billing:require('./prices.js').billing(p.billing),name:p.name.trim(),protocol:p.protocol,url:p.url.trim(),baseUrl,autoSuffix,enabled:p.enabled!==false,manualOrder:p.manualOrder===undefined?models.length>1:p.manualOrder===true,
            api:p.api==='responses'?'responses':'chat',models,secret:same?prev.secret:''}
          item.capabilities=cleanCapabilities(p.capabilities,p.protocol,models)
          stampRates(item,prev)
          if(prev)items[items.indexOf(prev)]=item
          else items.push(item)
          imported++
        }
        if(key&&(overwrite||!item.secret)){
          await resolve({...item,key})
          if(!await storage.isAsyncEncryptionAvailable())throw Error('系统加密服务不可用')
          item.secret=(await storage.encryptStringAsync(key)).toString('base64')
          secrets++
        }else if(!apply)skipped++
      }
      if(includeProviders&&overwrite){
        const order=[...ids.values()]
        items.sort((a,b)=>(order.indexOf(a.id)+1||Infinity)-(order.indexOf(b.id)+1||Infinity))
      }
      return {ids,imported,secrets,skipped,commit:()=>{
        if(!isDeepStrictEqual(read(),baseline))throw Error('提供商配置已变化，请重新预览导入')
        return write(items)
      }}
    },
    visionModels:()=>read().filter(p=>p.enabled&&p.protocol==='gpt').flatMap(p=>{
      const provider='desktop-'+p.id
      return p.models.map(m=>resolveCapabilities(m,p.capabilities)).filter(m=>m.images&&apiFor(p,m)==='openai-completions').map(m=>({
        provider,model:m.id,key:require('./cu/perception.cjs').key(provider,m.id,p.baseUrl),
        label:p.name+' · '+m.id+' · '+new URL(p.baseUrl).origin
      }))
    }),
    list:()=>read().map(({secret,baseUrl,...item})=>({...item,revision:revision({secret,baseUrl,...item}),hasKey:!!secret,
      models:item.models.map(m=>({...m,supportedLevels:supportedLevels(m,item.protocol)}))})),
    discover:async arg=>discover(await resolve(arg,find(arg.id)),fetch,arg.details===true),
    async test(arg){
      const m=cleanModel(arg.model,arg.capabilities)
      await probe(await resolve(arg,find(arg.id)),apiFor(arg,m),m.id,fetch)
    },
    async save(arg){
      if(arg.order){
        const all=read()
        if(new Set(arg.order).size!==all.length||arg.order.length!==all.length||all.some(p=>!arg.order.includes(p.id)))throw Error('列表已变化，请刷新')
        return write(arg.order.map(id=>all.find(p=>p.id===id)))
      }
      const prev=find(arg.id)
      if(arg.id&&!prev)throw Error('提供商已移除')
      if(prev&&arg.revision!=null&&arg.revision!==revision(prev))throw Error('提供商已变化，请刷新后重试')
      if(arg.remove)return write(read().filter(p=>p.id!==arg.id))
      if(arg.toggle&&prev)return write(read().map(p=>p.id===arg.id?{...p,enabled:!p.enabled}:p))
      const rules=Object.hasOwn(arg,'capabilities')?arg.capabilities:prev?.capabilities
      const name=arg.name.trim(),models=arg.models.map(m=>cleanModel(m,rules))
      for(const m of models)m.supportedLevels=supportedLevels(m,arg.protocol)
      if(!name)throw Error('请输入提供商名称')
      if(new Set(models.map(m=>m.id)).size!==models.length)throw Error('模型 ID 不能重复')
      const {baseUrl,key}=await resolve(arg,prev)
      let secret=''
      if(key){
        if(!await storage.isAsyncEncryptionAvailable())throw Error('系统加密服务不可用')
        secret=(await storage.encryptStringAsync(key)).toString('base64')
      }
      const all=read()
      if(prev&&!isDeepStrictEqual(prev,all.find(p=>p.id===prev.id)))throw Error('提供商已变化，请刷新后重试')
      if(all.some(p=>p.name===name&&p.id!==arg.id))throw Error('提供商名称已存在')
      const item={id:prev?.id||randomUUID(),name,protocol:arg.protocol,enabled:arg.enabled!==false,manualOrder:arg.manualOrder===undefined?!!prev?.manualOrder:arg.manualOrder===true,
        url:arg.url.trim(),autoSuffix:arg.autoSuffix??prev?.autoSuffix??true,
        billing:require('./prices.js').billing(Object.hasOwn(arg,'billing')?arg.billing:prev?.billing),
        api:arg.api==='responses'?'responses':'chat',baseUrl,secret,models}
      item.capabilities=cleanCapabilities(rules,arg.protocol,models)
      stampRates(item,prev)
      if(prev)write(all.map(p=>p.id===prev.id?item:p))
      else write([...all,item])
      return item.id
    },
    runtime(only){
      return Promise.all(read().filter(p=>p.enabled&&p.models.length&&(!only||only==='desktop-'+p.id)).map(async p=>{
        const {baseUrl,key}=await resolve(p,p)
        const anthropic=p.protocol==='claude'
        const sdkBase=anthropic?baseUrl.replace(/\/v1$/,''):baseUrl
        const effective=p.models.map(m=>resolveCapabilities(m,p.capabilities))
        const models=effective.map(m=>{
          const supported=supportedLevels(m,p.protocol)
          const thinkingLevelMap={}
          for(const level of levels){
            if(!supported.includes(level))thinkingLevelMap[level]=null
            else if(level==='xhigh'||level==='max')thinkingLevelMap[level]=level
          }
          const api=apiFor(p,m)
          let compat
          // A single "high" entry represents enabled thinking, not an effort accepted by the server.
          if(api==='openai-completions'&&!m.manual?.includes('supportedLevels')&&new URL(baseUrl).hostname!=='openrouter.ai'){
            if(m.thinkingControl==='fixed')compat={thinkingFormat:'openai',supportsReasoningEffort:false}
            if(m.thinkingControl==='toggle')compat={thinkingFormat:'deepseek',supportsReasoningEffort:false}
            if(m.thinkingControl==='template')compat={thinkingFormat:'chat-template',supportsReasoningEffort:false,
              chatTemplateKwargs:{enable_thinking:{$var:'thinking.enabled'}}}
          }
          return {
            id:m.id,name:m.name,api,...(compat&&{compat}),reasoning:supported.some(l=>l!=='off'),input:m.images?['text','image']:['text'],
            thinkingLevelMap,
            contextWindow:m.contextWindow,maxTokens:m.maxTokens,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}
          }
        })
        return {provider:'desktop-'+p.id,noTools:effective.filter(m=>m.tools===false).map(m=>m.id),levels:effective.map(m=>{const list=supportedLevels(m,p.protocol);return list.includes(m.level)?m.level:list[0]}),anonymous:!key,manualOrder:p.manualOrder===true,
          manualAnthropic:anthropic&&sdkBase===baseUrl,
          config:{name:p.name,api:apiFor(p,{}),baseUrl:sdkBase,apiKey:key||'local',models}}
      }))
    }
  }
}
module.exports={createProviders,normalize,discover}
