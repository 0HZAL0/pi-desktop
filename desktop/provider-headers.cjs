const {version}=require('../package.json')

// Pi's header hook mutates a plain object. HTTP field names are case-insensitive.
function applySessionHeaders(headers,model,sessionId){
  if(!URL.canParse(model?.baseUrl)||new URL(model.baseUrl).origin!=='https://api.91vip.cloud')return headers
  for(const key of Object.keys(headers)){
    if(/^(user-agent|x-opencode-session)$/i.test(key))delete headers[key]
  }
  if(typeof sessionId==='string'&&/^[\x21-\x7e]+$/.test(sessionId))headers['x-opencode-session']=sessionId
  headers['user-agent']='Pi-Desktop/'+version
  return headers
}
module.exports={applySessionHeaders}
