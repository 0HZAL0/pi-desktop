// A summary has its own transport and limits, but must fit back into the conversation.
function select(ctx,budget){
  const ref=budget?.summaryModel
  if(!ref)return ctx.model
  if(ref.unavailable)throw Error('压缩模型已停用或连接地址已更改，请在本模式重新选择压缩模型')
  const target=ctx.modelRegistry.find(ref.provider,ref.id)
  if(!target||target.api!==ref.api||target.baseUrl!==ref.baseUrl)
    throw Error('压缩模型不可用或连接地址已更改，请重新选择')
  return target
}
function constrain(plan,budget){
  const ref=budget.summaryModel
  if(!plan||!ref)return plan
  const limit=ref.limit,max=Math.min(plan.max,ref.max,Math.floor(limit/4))
  if(!Number.isSafeInteger(max)||max<1)throw Error('压缩模型容量无效')
  return {...plan,max,reserve:max,limit,modelKey:ref.modelKey}
}
module.exports={select,constrain}

// Only retry a transport refusal with no partial output or metered usage.
// Timeouts and broken streams are ambiguous even if the SDK labels them retryable.
function refused(error){
  if(!error||error.stopReason&&error.stopReason!=='error'||error.content?.length||
    Object.values(error.usage||{}).some(n=>typeof n==='number'&&n>0))return false
  const message=String(error.errorMessage||error.message||'')
  if(/abort|cancel|timeout|quota|billing|credit|context|auth|token limit|余额|配额|取消|超时/i.test(message))return false
  return ['ECONNREFUSED','EAI_AGAIN'].includes(error.code||error.cause?.code)||
    [429,503].includes(error.status??error.statusCode)||/^(?:HTTP(?:\/\d(?:\.\d)?)? )?(?:429|503)\b/i.test(message)
}
async function attempt({target,primary,signal,send,delay=500}){
  const fallback=primary&&(target.provider!==primary.provider||target.id!==primary.id)
  for(let index=0;index<(fallback?3:2);index++){
    signal?.throwIfAborted()
    if(index===1)await require('node:timers/promises').setTimeout(delay,undefined,{signal})
    signal?.throwIfAborted()
    const model=index===2?primary:target
    let response
    try{response=await send(model,index)}
    catch(error){
      if(index===(fallback?2:1)||!refused(error))throw error
      continue
    }
    signal?.throwIfAborted()
    if(index===(fallback?2:1)||!refused(response))return {model,response,
      routeReason:index===2?'压缩服务暂时不可用，已使用会话模型':index?'压缩服务重试一次':''}
  }
}
module.exports.attempt=attempt
