const {randomUUID}=require('node:crypto')
const {sleep,clean}=require('./page.cjs')
const {address,safe}=require('./actions.cjs')
const allowed=['observe','screenshot','click','hover','scroll','reveal','fill','select','wait','highlight','inspect','check']
function jobs({execute,create,emit,policy,api,tabs,enabled}){
  const all=new Map()
  const checkpoints=policy.data.jobs??=[]
  function persist(j,action){
    const url=safe(j.t.view.webContents.getURL())||safe(j.url)
    if(!url)return
    const i=checkpoints.findIndex(x=>x.id===j.id)
    if(i>=0)checkpoints.splice(i,1)
    checkpoints.unshift({id:j.id,owner:j.owner,origin:url,steps:j.steps,action,status:j.status,time:Date.now(),review:!!(j.t.uncertain||j.t.checkpoint?.changed||action==='dispatch')})
    checkpoints.splice(30)
    policy.save()
  }
  const describe=j=>({id:j.id,tab:j.t.id,status:j.status,steps:j.steps,summary:j.summary,evidence:j.evidence})
  const list=owner=>[...all.values()].filter(j=>j.owner===owner).map(describe)
  function start(owner,url,task){
    if(!task?.trim()||task.length>1500)throw Error('请提供独立任务')
    if([...all.values()].filter(j=>j.running).length>=policy.data.limit)throw Error('已达到并行任务上限')
    url=address(url)
    const plan=api.planner(owner,policy.data)
    const t=create(owner),id=randomUUID()
    const j={t,id,owner,plan,task,url:address(url),steps:0,evidence:[],status:'正在启动'}
    t.job=j
    all.set(id,j)
    for(const [key,item] of all)if(all.size>30&&!item.running)all.delete(key)
    void work(j,true)
    return describe(j)
  }
  function stop(t){
    if(!t?.job)return
    t.job.controller?.abort()
    t.job.status='已停止'
    t.job=null
  }
  async function work(j,first){
    const {t,id,owner}=j
    j.running=true
    const controller=j.controller=new AbortController()
    const valid=()=>enabled()&&tabs.has(t.id)&&!controller.signal.aborted&&t.job===j&&!t.manual&&t.owner===owner
    const step=a=>execute(t,a,{owner,run:id,valid})
    let next=first?{action:'open',url:j.url}:{action:'observe'}
    try{
      while(valid()&&j.steps<20){
        if(t.paused){j.status='已暂停';emit();while(t.paused&&valid())await sleep(300);next={action:'observe'}}
        if(!valid())break
        j.status='执行中'
        j.steps++
        if(['click','fill','check','select'].includes(next.action))persist(j,'dispatch')
        const {image,...state}=await step(next)
        persist(j,next.action)
        const version=t.version,epoch=t.epoch
        if(!valid())break
        j.evidence.push({action:next.action,site:safe(t.view.webContents.getURL()),title:clean(state.title).slice(0,100),excerpt:clean(state.text).slice(0,160)})
        j.status='思考中';emit()
        const message=JSON.stringify({task:j.task,allowed,steps:j.evidence,untrusted:JSON.stringify(state).slice(0,13000)})
        let answer
        for(let attempt=0;attempt<2;attempt++){
          try{
            answer=await j.plan(message,image,AbortSignal.any([controller.signal,AbortSignal.timeout(60000)]))
            break
          }catch(e){if(attempt||!valid())throw e;await sleep(600)}
        }
        if(!valid())break
        if(t.paused||epoch!==t.epoch||version!==t.version){next={action:'observe'};continue}
        const result=JSON.parse(answer.trim().replace(/^```(?:json)?\s*|\s*```$/g,''))
        if(result.summary){j.summary=clean(result.summary).slice(0,3000);j.status='已完成';return}
        if(!allowed.includes(result.action))throw Error('请手动处理此步骤')
        const {action,ref,text,x,y,checked}=result
        if(text!=null&&(typeof text!=='string'||text.length>1000))throw Error('输入内容超限')
        next={action,ref,text,x,y,checked}
      }
      if(valid())j.status='已达步数上限'
    }catch(e){
      if(!controller.signal.aborted){
        j.status=t.manual?'等待交还':t.paused?'已暂停':'待复核'
        j.summary=clean(e.message).slice(0,150)
      }
    }finally{
      j.running=false
      if(!controller.signal.aborted&&tabs.has(t.id)){
        try{persist(j,'stopped')}catch{j.status='检查点写入失败'}
      }
      if(!t.manual&&!controller.signal.aborted)t.status=j.status
      emit()
    }
  }
  function resume(t){
    const j=t.job
    if(j&&!j.running&&!t.manual&&!t.paused&&j.steps<20&&!t.uncertain&&j.status!=='已完成')void work(j,false)
  }
  function restore(owner,id,task){
    const item=checkpoints.find(x=>x.id===id&&x.owner===owner)
    if(!item||item.review)throw Error('仅支持从只读检查点重新打开站点')
    return start(owner,item.origin,task)
  }
  return {list,start,resume,stop,restore}
}
module.exports={jobs}
