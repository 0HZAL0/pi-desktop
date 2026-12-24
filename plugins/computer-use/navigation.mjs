import {setTimeout as delay} from 'node:timers/promises'

// Only the first navigation to an approved, public, GET-only fixture can
// be retried. Never repeat clicks, typing, dialogue decisions or a submission.
export async function firstDocument({go,url,signal,canRetry,withinScope,sleep=delay}){
  for(let attempt=0;;attempt++){
    signal.throwIfAborted()
    try{
      const response=await go()
      signal.throwIfAborted()
      return response
    }catch(error){
      signal.throwIfAborted()
      if(!canRetry||attempt>=2||!withinScope()||
        !/^https:\/\//.test(url)||!/^page\.goto: net::ERR_CONNECTION_(?:CLOSED|RESET|TIMED_OUT)\b/.test(error.message))
        throw error
      await sleep([600,1800][attempt],null,{signal})
      signal.throwIfAborted()
      if(!withinScope())throw Error('重试前网页授权范围已改变')
    }
  }
}
