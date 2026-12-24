// Only synthetic fixtures. No provider, no autonomous success claims.
import host from '../desktop/cu/host.cjs'
import {fileURLToPath} from 'node:url'
import cases from './cu-cases.cjs'

const dir=fileURLToPath(new URL('../plugins/computer-use/',import.meta.url))
const [comparison,...ids]=process.argv.slice(2)
if(!['native','pi','hybrid'].includes(comparison))throw Error('指定对照组')
for(const id of ids){
  const {scope}=cases.tasks[id]
  let task
  try{
    task=await host.startWorker({scenario:{...scope,comparison},mode:'task',dir,
      signal:AbortSignal.timeout(55000),execPath:process.execPath})
    for(const target of task.targets.keys()){
      const state=await task.run({action:'observe',target})
      console.log(id,target,state.items.slice(0,8).map(i=>[i.label,i.value]),state.text.length,
        state.text.match(/.{0,15}(v\d+\.\d+\.\d+|Latest|Ham|53.74|npm init|50.10|杭州|Rectangle).{0,15}/g)?.slice(0,6))
      if(scope.canvas)console.log(state.text.slice(0,240))
    }
  }catch(e){
    console.log(id,e.message.slice(0,150))
    if(/停止|其他任务|超时|abort/i.test(e.message))break
  }finally{await task?.close()}
}
