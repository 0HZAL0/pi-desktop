const {randomUUID}=require('node:crypto')

// Start callbacks claim their runtime synchronously before their first await.
function createScheduler({full,occupied,changed,now=Date.now}){
  const pending=[]
  let timer
  const reason=item=>item.folder&&occupied(item.folder)?'等待同一目录写入完成':full()?'等待并发空位':'等待启动'
  function remove(item,error){
    pending.splice(pending.indexOf(item),1)
    if(error)item.reject(Object.assign(Error(error),{code:'TASK_CANCELLED'}))
    else{
      try{item.resolve(item.start())}catch(e){item.reject(e)}
    }
  }
  function pump(){
    let dirty=false
    for(const item of [...pending]){
      if(item.cancelled?.()){remove(item,'任务已暂停');dirty=true}
      else if(!full()){
        // Permissions and extensions may change while a task waits for a slot.
        if(item.resolveFolder){
          try{item.folder=item.resolveFolder()}
          catch(error){pending.splice(pending.indexOf(item),1);item.reject(error);dirty=true;continue}
        }
        if(!item.folder||!occupied(item.folder)){remove(item);dirty=true}
      }
    }
    if(!pending.length){clearInterval(timer);timer=null}
    else if(!timer){timer=setInterval(pump,250);timer.unref()}
    if(dirty)changed()
  }
  function schedule(meta,start){
    return new Promise((resolve,reject)=>{
      const item={...meta,start,resolve,reject,at:now(),queueId:randomUUID()}
      // A scheduled run waiting for a minute takes precedence over newer requests.
      const pos=item.scheduled?-1:pending.findIndex(t=>t.scheduled&&item.at-t.at<60000&&!t.moved)
      pending.splice(pos<0?pending.length:pos,0,item)
      pump()
      if(pending.includes(item))changed()
    })
  }
  function cancel(owner){
    for(const item of pending.filter(t=>t.pool===owner||t.owner===owner))remove(item,'已取消排队')
    pump();changed()
  }
  function adjust({queueId,op}){
    const i=pending.findIndex(t=>t.queueId===queueId)
    if(i<0)throw Error('任务已离开队列')
    if(op==='cancel')remove(pending[i],'已取消排队')
    else{
      const j=i+(op==='up'?-1:op==='down'?1:0)
      if(!pending[j]||i===j)return
      pending[i].moved=pending[j].moved=true
      const tmp=pending[i];pending[i]=pending[j];pending[j]=tmp
    }
    pump();changed()
  }
  return {schedule,pump,adjust,cancel,
    hasChat:id=>pending.some(t=>t.owner&&t.info.id===id),
    has:key=>pending.some(t=>t.pool===key||t.owner===key),
    list:pool=>pending.map(t=>({...t.info,owned:t.pool===pool,queueId:t.queueId,queued:reason(t),scheduled:!!t.scheduled}))}
}
module.exports={createScheduler}
