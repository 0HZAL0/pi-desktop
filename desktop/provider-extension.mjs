// Receive credentials once over the private IPC pipe, outside CLI args and tool environments.
export default async function(pi){
  const providers=await new Promise((resolve,reject)=>{
    process.once('message',resolve)
    process.once('disconnect',()=>reject(Error('模型配置连接已断开')))
    process.send('providers')
  })
  process.disconnect()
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
  pi.on('before_agent_start',(_,ctx)=>{
    const entry=providers.find(p=>p.provider===ctx.model?.provider)
    if(!entry)return
    const index=entry.config.models.findIndex(m=>m.id===ctx.model.id)
    if(index>=0)pi.setThinkingLevel(entry.levels[index])
  })
}
