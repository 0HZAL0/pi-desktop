const {createHash}=require('node:crypto')
const pin=model=>createHash('sha256').update(JSON.stringify([model.provider,model.id,model.api,model.baseUrl])).digest('hex')
function capabilities({api,id}){
  const google=api?.startsWith('google-'),claude=api==='anthropic-messages',chat=api==='openai-completions'
  const limited=/^(o[134]|gpt-[56]|claude-(opus|sonnet|haiku)-5|claude-opus-4-[78])/.test(id)
  return {topK:google||claude&&!limited,penalty:chat&&!limited||google,stop:google||claude||chat&&!limited,usage:chat,sampling:!limited}
}
function validateJSON(raw,header){
  if(typeof raw!=='string'||raw.length>12000)throw Error('自定义参数过长')
  let obj
  try{obj=JSON.parse(raw)}catch{throw Error('请输入有效的 JSON 对象')}
  if(!obj||Array.isArray(obj)||typeof obj!=='object')throw Error('请输入 JSON 对象')
  for(const [key,value] of Object.entries(obj)){
    if(!/^[a-z][a-z0-9_-]{0,90}$/i.test(key)||/^(constructor|prototype|host|cookie|authorization|proxy-.*|content-length|transfer-encoding|connection|model|tools|tool_choice|messages|input|instructions|system|stream|headers|api_key|base_url|url)$/i.test(key))throw Error('包含不可覆盖字段')
    if(header&&(typeof value!=='string'||/[\r\n\0]/.test(value)))throw Error('请求头取值无效')
  }
  return obj
}
function encode(values,model,old,storage){
  const cap=capabilities(model),out={}
  if(values.topK!=null&&cap.topK){
    if(!Number.isInteger(values.topK)||values.topK<1||values.topK>1000)throw Error('Top K 范围为 1–1000')
    out.topK=values.topK
  }
  if(cap.penalty)for(const key of ['frequency','presence']){
    const n=values[key]
    if(n!=null){
      if(!Number.isFinite(n)||n< -2||n>2)throw Error('惩罚范围为 -2 到 2')
      out[key]=n
    }
  }
  if(cap.stop&&values.stop){
    const stops=values.stop.split(/\r?\n/).filter(Boolean)
    if(stops.length>4||stops.some(s=>s.length>128))throw Error('最多 4 条停止序列，每条不超过 128 字')
    out.stop=stops
  }
  if(cap.usage&&values.usage)out.usage=true
  for(const key of ['headers','params']){
    if(values[key]){
      const data=validateJSON(values[key],key==='headers')
      if(!storage.isEncryptionAvailable())throw Error('本机加密不可用')
      out[key]=storage.encryptString(JSON.stringify(data)).toString('base64')
    }else if(values.save&&!values.clearCustom&&old?.pin===pin(model))out[key]=old[key]
  }
  out.pin=pin(model)
  return out
}
function decode(prefs,model,storage,publicOnly=false){
  const {headers,params,pin:signature,fallback:legacyFallback,...rest}=prefs
  if(publicOnly)return {...rest,cap:capabilities(model),hasCustom:!!(headers||params)}
  if((headers||params)&&signature!==pin(model))throw Error('模型地址或协议已变更，请重新配置自定义参数')
  for(const [k,v] of Object.entries({headers,params}))if(v)rest[k]=JSON.parse(storage.decryptString(Buffer.from(v,'base64')))
  return rest
}
module.exports={encode,decode,capabilities,validateJSON,pin}
