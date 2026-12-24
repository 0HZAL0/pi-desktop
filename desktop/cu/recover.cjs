const {setTimeout:delay}=require('node:timers/promises')
const retryable=new Set([408,502,503,504])
// Only transport retries. Pi never sees an incomplete tool call from a
// buffered continuation. Replay the same model payload, including tool results.
async function continuation(response,signal){
  if(!response.body||!response.headers.get('content-type')?.includes('text/event-stream'))return response
  const reader=response.body.getReader(),decoder=new TextDecoder()
  let size=0,buffer='',finished=false
  const cancel=()=>{void reader.cancel().catch(()=>{})}
  signal.addEventListener('abort',cancel,{once:true})
  try{
    while(true){
      const {done,value}=await reader.read()
      signal.throwIfAborted()
      if(done)break
      size+=value.length
      if(size>8*1024*1024)throw Error('模型响应过大')
      buffer+=decoder.decode(value,{stream:true})
      if(/(?:^|\n)data:\s*\[DONE\]\s*(?:\n|$)/.test(buffer.slice(-256))){
        finished=true
        break
      }
    }
    if(!finished&&!/"finish_reason"\s*:\s*"(stop|tool_calls|length|content_filter)"/.test(buffer))
      throw Object.assign(Error('模型响应中断'),{code:'CU_EOF'})
    return new Response(buffer,{status:response.status,headers:response.headers})
  }finally{
    signal.removeEventListener('abort',cancel)
    cancel()
  }
}
// Reserve more of the same 210 s budget for a slow first token. A transport
// error that arrives immediately leaves the full first-attempt allowance.
function withRecovery(send,getRun,notify,{timeout=135000,budget=210000,pause=900}={}){
  return async function request(url,init){
    const run=getRun()
    if(!run?.computer||run.automated||init?.method!=='POST'||typeof init.body!=='string'||
      !/\/chat\/completions(?:[?#]|$)/.test(String(url)))return send(url,init)
    let body
    try{body=JSON.parse(init.body)}catch{return send(url,init)}
    if(!body.tools?.some(t=>t.function?.name==='computer_use'))return send(url,init)
    // Pi's Chat Completions adapter follows a tool result with a synthetic
    // user message for images. Buffer its continuation just like text results.
    let last=body.messages?.at(-1)
    if(last?.role==='user'&&Array.isArray(last.content)&&
      last.content[0]?.text==='Attached image(s) from tool result:'&&
      last.content.some(p=>p.type==='image_url'))last=body.messages.at(-2)
    const resume=last?.role==='tool'&&body.messages.some(m=>m.tool_calls?.some(t=>
      t.id===last.tool_call_id&&t.function?.name==='computer_use'))
    const started=performance.now()
    for(let attempt=0;attempt<2;attempt++){
      init.signal?.throwIfAborted()
      if(run!==getRun()||run.cuStopped)throw Error('电脑操作已停止')
      const remaining=Math.ceil(budget-(performance.now()-started))
      if(remaining<=0)throw Error('模型请求等待超时')
      const deadline=AbortSignal.timeout(Math.min(timeout,remaining))
      const signal=init.signal?AbortSignal.any([deadline,init.signal]):deadline
      try{
        // Header-only deadline for the initial request. Once the ordinary
        // stream is handed off, do not cancel a long, healthy answer.
        const controller=new AbortController()
        const abort=()=>controller.abort(deadline.reason)
        deadline.addEventListener('abort',abort,{once:true})
        let response
        try{
          response=await send(url,{...init,signal:init.signal?AbortSignal.any([controller.signal,init.signal]):controller.signal})
          if(response.ok)return resume?await continuation(response,signal):response
          if(attempt||!retryable.has(response.status))return response
          void response.body?.cancel().catch(()=>{})
        }finally{deadline.removeEventListener('abort',abort)}
      }catch(e){
        if(attempt||init.signal?.aborted||!deadline.aborted&&!['CU_EOF','ECONNRESET','ETIMEDOUT','UND_ERR_SOCKET','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(e.cause?.code??e.code))throw e
      }
      if(run!==getRun()||run.cuStopped)throw Error('电脑操作已停止')
      notify(run.runId)
      await delay(pause,null,{signal:init.signal})
    }
  }
}
module.exports={withRecovery}
