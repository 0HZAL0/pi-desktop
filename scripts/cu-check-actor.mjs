// Direct executor checks only. Run without model credentials.
import {prepare} from './cu-fixtures.mjs'
import cases from './cu-cases.cjs'
import guard from '../plugins/computer-use/guard.cjs'
import {Task} from '../plugins/computer-use/session.mjs'
if(process.env.CUSTOM_LLM_API_KEY)delete process.env.CUSTOM_LLM_API_KEY
const [comparison,...ids]=process.argv.slice(2)
const stop=new AbortController()
const unlock=guard(()=>stop.abort())
try{
  for(const id of ids){
    const targets={}
    const signal=AbortSignal.any([stop.signal,AbortSignal.timeout(45000)])
    const {scope}=cases.tasks[id]
    let task
    try{
      await prepare({...scope,comparison},targets,signal)
      task=new Task({targets,mode:'task'})
      signal.addEventListener('abort',()=>task.stop(),{once:true})
      signal.throwIfAborted()
      for(const target of task.targets.keys()){
        let r=await task.run({target,action:'observe'})
        if(scope.canvas||scope.reveal){
          const button=r.items.find(i=>i.kind==='click'&&(!scope.canvas||i.label==='Rectangle'))
          if(!button)throw Error('缺少授权工具')
          r=await task.run({target,action:'click',ref:button.ref})
        }
        if(scope.canvas){
          const ref=r.items.find(i=>i.kind==='drag')?.ref
          r=await task.run({target,action:'drag',ref,text:'580,320,820,480'})
          console.log(id,JSON.parse(r.text).pixels)
        }else if(scope.editable||scope.notepad||scope.editor||scope.excel){
          const item=r.items.find(i=>i.kind==='fill'&&(!scope.editable||scope.reveal||i.label.includes('Text input')))
          if(!item)throw Error('缺少授权输入框')
          const text='北京 测试'
          r=await task.run({target,action:'fill',ref:item.ref,text})
          if(!r.items.some(i=>i.value===text)&&r.text.replace(/^A1=/,'')!==text)throw Error('输入后回读不符')
          console.log(id,'OK')
        }else console.log(id,target,r.text.length,cases.latest(r.text)||r.text.match(/npm init|Ham|杭州|53\.74/)?.[0])
      }
    }catch(e){
      console.log(id,e.message,e.cause?.message?.slice(0,180))
      if(signal.aborted||task?.signal.aborted)break
    }finally{
      task?.stop()
      await Promise.allSettled(Object.values(targets).map(t=>t.close()))
    }
  }
}finally{unlock()}
