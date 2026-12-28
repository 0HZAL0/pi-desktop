import {randomUUID} from 'node:crypto'

// One Task per grant. Only host-created targets and single-use references cross the RPC boundary.
export class Task{
  #refs=new Map()
  #busy=false
  #controller=new AbortController()
  #budget
  constructor({targets,mode='observe',approve,steps=25}){
    this.targets=new Map(Object.entries(targets))
    this.mode=mode
    this.approve=approve
    this.#budget=steps
  }
  get signal(){return this.#controller.signal}
  stop(){
    this.#refs.clear()
    this.#controller.abort(Error('操作已停止'))
  }
  async run(input){
    this.signal.throwIfAborted()
    if(this.#busy)throw Error('请等待上一操作结束')
    const {target,action,ref,text}=input
    const adapter=this.targets.get(target)
    if(!adapter)throw Error('未授权的目标')
    if(!['observe','image','ocr','fill','click','drag'].includes(action))throw Error('未知操作')
    if(--this.#budget<0){this.stop();throw Error('超过操作步数')}
    this.#busy=true
    try{
      if(action==='observe'){
        if(!adapter.observe)throw Error('未授权读取控件')
        return await this.#read(adapter,target)
      }
      if(action==='ocr'||action==='image'){
        if(!adapter[action])throw Error('本任务未授权该观察方式')
        this.#refs.clear()
        const result=await adapter[action](this.signal,text)
        this.signal.throwIfAborted()
        return {items:[],...result}
      }
      const item=this.#refs.get(ref)
      this.#refs.clear()
      if(!item||item.target!==target||item.adapter!==adapter||item.kind!==action)throw Error('请重新观察并选择对应控件')
      if(!['confirm','task'].includes(this.mode))throw Error('本次仅允许观察')
      if(action==='fill'&&(typeof text!=='string'||!text.trim()||text.length>1000||/[\x00-\x09\x0b-\x1f]/.test(text)))
        throw Error('输入需要 1–1000 个可打印字符或换行')
      if(this.mode==='confirm'||!item.lowRisk){
        if(!await this.approve?.({target,action,label:item.label,text},this.signal)){
          this.stop()
          throw Error('用户未批准')
        }
      }
      this.signal.throwIfAborted()
      const state=await adapter.observe(this.signal)
      this.signal.throwIfAborted()
      const current=state.items[item.index]
      if(state.version!==item.version||current?.kind!==action||current.label!==item.label||
         current.lowRisk!==item.lowRisk||item.matches&&!await item.matches(current))
        throw Error('界面已变化，请重新观察')
      this.signal.throwIfAborted()
      adapter.preflight?.(current,text)
      try{
        await adapter.act(current,text,this.signal)
        this.signal.throwIfAborted()
        return {...await this.#read(adapter,target),status:'已派发，请对照回读核实结果'}
      }catch(e){
        this.stop()
        if(e.code==='BACKGROUND_UNAVAILABLE')throw e
        throw Error('操作结果待核对，任务已停止，禁止重放',{cause:e})
      }
    }finally{this.#busy=false}
  }
  async #read(adapter,target){
    this.#refs.clear()
    const {version,text,items}=await adapter.observe(this.signal)
    this.signal.throwIfAborted()
    const id=randomUUID().slice(0,8)
    return {text,items:items.map((item,index)=>{
      const ref=id+'-'+(index+1)
      this.#refs.set(ref,{adapter,target,version,index,kind:item.kind,label:item.label,lowRisk:item.lowRisk,matches:item.matches})
      return {ref,kind:item.kind,label:item.label,...(item.value?{value:item.value}:{})}
    })}
  }
}
