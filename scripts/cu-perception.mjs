// Isolated screenshot input, separate from the structured browser trials.
import host from '../desktop/cu/host.cjs'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID,randomInt} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {runPi} from '../desktop/cu/rpc.mjs'

export async function probes(){
  const dir=fileURLToPath(new URL('../plugins/computer-use/',import.meta.url))
  const out=path.resolve(dir,'../../dist/cu-bench')
  const log=path.join(out,'vision-'+randomUUID()+'.jsonl')
  const stop=new AbortController()
  const {CUSTOM_LLM_ENDPOINT:baseUrl,CUSTOM_LLM_API_KEY:key}=process.env
  if(!key||new URL(baseUrl).protocol!=='https:')throw Error('需要已授权的模型服务')
  const scenario={...host.scenarios.vision,comparison:'hybrid'}
  const poll=setInterval(()=>{if(fs.existsSync(path.join(out,'stop')))stop.abort()},300)
  process.once('SIGINT',()=>stop.abort())
  console.log(log)
  try{
    for(const model of ['gpt-6.2-sol','deepseek-v4.1-flash-1214','gemini-4-helium']){
      if(stop.signal.aborted)break
      const challenge=String(randomInt(100000,1000000))
      const row={model,started:new Date(),trace:[],usage:[],probe:'random-digits'}
      let task
      try{
        task=await host.startWorker({dir,execPath:process.execPath,scenario:{...scenario,challenge},mode:'observe',
          signal:AbortSignal.any([stop.signal,AbortSignal.timeout(150000)])})
        const r=await runPi(task,{model,baseUrl,key,prompt:'使用 web 的 image 工具观察表单截图，读取 Text input 中的六个数字。只回答数字。',limit:4,
          onUsage:u=>row.usage.push(u),onStep:e=>row.trace.push(e)})
        row.verified=row.trace.some(t=>t.action==='image')&&r.answer.trim()===challenge
      }catch(e){
        row.error=e.message.replaceAll(key,'[redacted]').slice(0,120)
        if(/停止|中止|其他任务/.test(row.error))stop.abort()
      }finally{
        await task?.close()
        row.elapsed=Date.now()-row.started
        fs.appendFileSync(log,JSON.stringify(row)+'\n')
        console.log(model,row.verified,row.error??'',row.elapsed)
      }
    }
  }finally{clearInterval(poll)}
}
