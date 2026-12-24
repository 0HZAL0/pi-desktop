// Exactly one main-document GET per explicit navigation. Edge may otherwise
// reissue requests from its internal network error page during backoff.
export function documentGate(){
  const tickets=new Map()
  return {
    async load(tab,url){
      if(tickets.has(tab))throw Error('标签正在加载')
      tickets.set(tab,url)
      try{return await tab.goto(url,{waitUntil:'domcontentloaded',timeout:30000})}
      finally{tickets.delete(tab)}
    },
    allow(request){
      if(!request.isNavigationRequest())return true
      const frame=request.frame()
      if(frame.parentFrame())return true
      const tab=frame.page()
      if(request.method()!=='GET'||tickets.get(tab)!==request.url())return false
      tickets.delete(tab)
      return true
    }
  }
}
