// Receive credentials once over the private IPC pipe, outside CLI args and tool environments.
export default async function(pi){
  const providers=await new Promise((resolve,reject)=>{
    process.once('message',resolve)
    process.once('disconnect',()=>reject(Error('模型配置连接已断开')))
    process.send('providers')
  })
  let prompt='',session
  pi.on('session_start',(_event,ctx)=>{session=ctx})
  pi.on('before_agent_start',()=>prompt===null?undefined:{systemPrompt:prompt})
  // Pi's Anthropic OAuth adapter prepends its own identity after before_agent_start.
  // Keep the native path intact and preserve identical text explicitly set by the user.
  pi.on('before_provider_request',({payload})=>{
    const identity="You are Claude Code, Anthropic's official CLI for Claude."
    if(prompt===null||payload?.system?.[0]?.text!==identity)return
    const {system,...request}=payload
    if(system.length>1)request.system=system.slice(1)
    else if(prompt===identity)return
    return request
  })
  process.on('message',({id,type,prompt:next})=>{
    if(type==='set')prompt=next
    else if(type!=='preview')return
    const value=type==='preview'?session?.getSystemPrompt():undefined
    if(process.connected)process.send({type:'prompt-response',id,value})
  })
  for(const {provider,config,manualAnthropic} of providers){
    if(manualAnthropic){
      // Anthropic's SDK adds /v1 even when the gateway uses an unversioned path.
      const {streamSimple}=await import('@earendil-works/pi-ai/api/anthropic-messages')
      config.streamSimple=(model,context,options)=>streamSimple(model,context,{
        ...options,fetch:(url,init)=>{
          const endpoint=String(url).replace(/\/v1\/messages(?=\?|$)/,'/messages')
          return (options.fetch??fetch)(endpoint,init)
        }
      })
    }
    pi.registerProvider(provider,config)
  }
  // Pi requires a non-empty credential for registration. Remove the placeholder on the wire.
  pi.on('before_provider_headers',({headers},ctx)=>{
    if(!providers.some(p=>p.anonymous&&p.provider===ctx.model?.provider))return
    for(const name of ['authorization','x-api-key','x-goog-api-key'])headers[name]=null
  })
}
