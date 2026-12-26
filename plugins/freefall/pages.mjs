import {randomUUID} from 'node:crypto'
import {openEdge} from './edge.mjs'

// Optional isolated Edge workspace. Only the host chooses the allowlisted
// URLs. There is no renderer API for CDP, navigation or arbitrary JavaScript.
export async function openPages({url,second,frameUrl},signal,stop){
  const pages=await openEdge({url,second,frameUrl},signal,stop)
  const targets=new Map([['web',pages.web]])
  if(pages.other)targets.set('other',pages.other)
  let current,uncertain=false,steps=0
  async function observe(target){
    current=null
    const state=await targets.get(target).observe()
    signal.throwIfAborted()
    const token=randomUUID().slice(0,10)
    const items=state.items.map((item,i)=>({...item,ref:token+'-'+i}))
    current={target,items,version:state.version}
    return {items,text:state.text}
  }
  return {close:pages.close,names:[...targets.keys()],async step({target,action,text,ref}){
    signal.throwIfAborted()
    if(!targets.has(target)||uncertain||++steps>25)throw Error('网页未授权或任务已停止')
    if(action==='observe')return observe(target)
    const old=current
    current=null
    const item=old?.items.find(i=>i.ref===ref)
    if(!item||target!==old.target||action!==item.kind||!['fill','click','drag'].includes(action)||
      (action!=='click'&&typeof text!=='string'))throw Error('控件不符，请重新观察')
    const adapter=targets.get(target)
    const now=await adapter.observe()
    if(now.version!==old.version)throw Error('网页变化，请重新观察')
    adapter.preflight?.(item,text)
    signal.throwIfAborted()
    try{
      await adapter.act(item,text)
      const after=await observe(target)
      if(action==='fill'&&!after.items.some(i=>i.label===item.label&&i.value===text))throw Error('输入回读不符')
      return after
    }catch{
      uncertain=true
      throw Error('网页操作结果待核对，禁止重放')
    }
  }}
}
