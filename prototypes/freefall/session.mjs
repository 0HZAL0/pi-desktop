import {randomUUID} from 'node:crypto'
import {release} from './release.mjs'
export {release}
export function sourceValues(source,scope){
  if(scope.url?.endsWith('/releases')){
    const version=release(source)
    if(!version)return
    if(!scope.triple)return [version]
    const latest=source.slice(source.search(/\bLatest\b|最新/i)).split(/\nPi Desktop v\d+\.\d+\.\d+/i)[0]
    const body=latest.split('\nAssets\n').at(1)
    if(!body)return
    const files=[...new Set(body.match(/[\w.-]+-Setup-(?:x64|arm64)\.exe\b/ig))]
    const x64=files.find(n=>/-Setup-x64\.exe$/i.test(n))
    const arm=files.find(n=>/-Setup-arm64\.exe$/i.test(n))
    if(files.length===2&&x64&&arm)return [version,x64,arm]
  }
  if(scope.url==='https://books.toscrape.com/'){
    const price=/Soumission\s+£(\d+\.\d\d)/.exec(source)?.[1]
    if(price)return [price]
  }
  if(scope.url==='https://playwright.dev/docs/intro'){
    const cmd=/\bnpm init playwright@latest/.exec(source)
    if(cmd)return [cmd[0].split(' ').slice(0,2).join(' ')]
  }
}

export function session(scope,targets,signal,stop){
  let busy=false,step=0,seen,source='',written,uncertain=false
  const reads=new Map()
  const observe=async target=>{
    seen=null
    if(target==='web')source=''
    const state=await targets.get(target).observe()
    signal.throwIfAborted()
    if(target==='web')source=state.text
    if((target==='editor'||target==='excel')&&!written&&!scope.electron){
      const blank=target==='editor'?'':scope.triple?'["","",""]':'A1='
      if(state.text!==blank){
        const error=Error('临时文档已由其他人改动，已停止')
        stop(error)
        throw error
      }
    }
    if(written?.target===target&&state.text!==written.value)
      throw Error('操作结果待核对，目标内容改变')
    const token=randomUUID().slice(0,10)
    const items=state.items.map((item,i)=>({...item,ref:token+'-'+i}))
    seen={target,items,version:state.version}
    reads.set(target,state.evidence)
    return {items,text:state.text}
  }
  return {signal,targets,reads,get uncertain(){return uncertain},async run(input){
    signal.throwIfAborted()
    if(busy)throw Error('操作未结束')
    if(++step>25){const e=Error('超出工具预算');stop(e);throw e}
    busy=true
    let dispatched=false
    try{
      const {target,action,ref,text}=input
      const adapter=targets.get(target)
      if(!adapter)throw Error('未授权目标')
      if(action==='observe')return await observe(target)
      const old=seen
      seen=null
      const item=old?.items.find(i=>i.ref===ref)
      if(!item||old.target!==target||item.kind!==action||!['fill','click','drag'].includes(action))
        throw Error('控件不符，请重新观察')
      if(typeof text!=='string'&&action!=='click')throw Error('需要文本')
      const dest=target==='editor'||target==='excel'
      if(scope.url&&dest){
        const values=sourceValues(source,scope)
        if(!values)throw Error('请先观察 web，核实来源再观察目标')
        if(scope.triple?JSON.stringify(JSON.parse(text))!==JSON.stringify(values):text!==values[0])
          throw Error('写入与网页来源不符，请重新核对')
        const fresh=await targets.get('web').observe()
        signal.throwIfAborted()
        if(JSON.stringify(sourceValues(fresh.text,scope))!==JSON.stringify(values)){
          source=''
          throw Error('网页来源已变化，请重新观察')
        }
      }
      const now=await adapter.observe()
      if(now.version!==old.version)throw Error('界面变化，请重新观察')
      signal.throwIfAborted()
      adapter.preflight?.(item,text)
      dispatched=true
      await adapter.act(item,text)
      signal.throwIfAborted()
      if(dest)written={target,value:target==='editor'?text:scope.triple?JSON.stringify(JSON.parse(text)):'A1='+text}
      const result=await observe(target)
      if(action==='fill'&&!dest&&!result.items.some(i=>i.label===item.label&&i.value===text))throw Error('输入不符')
      return result
    }catch(e){
      if(dispatched||e.message.includes('操作结果待核对')){
        uncertain=true
        const detail=scope.canvas&&/^(?:画布真实范围不符|画布有遮挡|画布非空|未选中工具|绘图工具不唯一|操作结果待核对，画布已变化)$/.test(e.message)?' · '+e.message:''
        const err=Error('操作结果待核对，已停止，禁止重放'+detail,{cause:e})
        stop(err)
        throw err
      }
      throw e
    }finally{busy=false}
  }}
}
