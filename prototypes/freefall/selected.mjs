import {randomUUID} from 'node:crypto'
import {actions,perform,validate} from './control.mjs'

// One permit per selected window. Only the approved text goes to Pi.
// Neither the real title nor pre-existing contents enter the RPC tool state.
export function selectedTask(choice,action,value,external,progress,execute=perform){
  validate(action,value)
  const control=new AbortController()
  const signal=AbortSignal.any([external,control.signal])
  let spent=false,ref,receipt,running=false
  const fill=['background','type'].includes(action)
  const kind=fill?'fill':'click'
  const observe=async()=>{
    const state=await execute(choice,'inspect','',signal)
    signal.throwIfAborted()
    if(state.error)throw Error(state.error)
    if(fill&&!spent&&!state.empty)throw Error('所选文档已有内容，拒绝覆盖')
    ref=randomUUID()
    return {text:receipt?'本次授权已使用':state.empty?'正文为空':'正文已有内容，共 '+state.length+' 字',
      items:spent||action==='inspect'?[]:[{ref,label:actions[action],kind}]}
  }
  return {signal,targets:new Map([['editor',{}]]),get receipt(){return receipt},async run(input){
    signal.throwIfAborted()
    if(running||input.target!=='editor')throw Error('未授权目标或并发调用')
    running=true
    try{
      if(input.action==='observe')return await observe()
      if(!ref||input.ref!==ref||spent||action==='inspect'||input.action!==kind||
        (fill?input.text!==value:!!input.text))throw Error('与本次授权不符')
      spent=true
      ref=null
      if(action!=='background')progress('请在 15 秒内切换到选定窗口正文，保持鼠标键盘静止')
      receipt=await execute(choice,action,value,signal)
      signal.throwIfAborted()
      if(receipt.takeover||receipt.error||!receipt.released||fill&&!receipt.verified)
        throw Error(receipt.error||'操作结果待核对')
      return {text:fill?'已回读核实输入':'输入已派发，正文内容保持不变',items:[]}
    }catch(e){
      control.abort(e)
      throw e
    }finally{running=false}
  }}
}
