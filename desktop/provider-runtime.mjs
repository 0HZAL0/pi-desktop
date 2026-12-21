export async function providerConfig({config,manualAnthropic}){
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
  return config
}
