// Sequential real desktop benchmark. Only the fixed test cases may be run unattended here.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
const root=fileURLToPath(new URL('../',import.meta.url))
const dir=path.join(root,'dist','cu-bench')
fs.mkdirSync(dir,{recursive:true})
const output=path.join(dir,randomUUID()+'.jsonl')
console.log('Results',output)
const models=['gpt-6.2-sol','deepseek-v4.1-flash-1214','gemini-4-helium']
const scenarios=['release','native','frame','form','dynamic','editor','transfer','excel','ocr']
let stopped=false
async function trial(model,scenario){
  const start=Date.now()
  const child=spawn(process.execPath,[path.join(root,'plugins/computer-use/pilot.mjs'),'--scenario',scenario,'--live','--allow'],{
    cwd:root,stdio:['ignore','pipe','pipe'],windowsHide:true,
    env:{...process.env,CUSTOM_LLM_MODEL_NAME:model}})
  let out='',err=''
  child.stdout.setEncoding('utf8').on('data',s=>out+=s)
  child.stderr.setEncoding('utf8').on('data',s=>err+=s)
  const code=await new Promise(resolve=>child.once('close',resolve))
  let r
  try{r=JSON.parse(out.trim().split('\n').at(-1))}catch{}
  const reason=err.match(/^Error: (.+)$/m)?.[1]?.slice(0,160)
  if(/已停止|中止|其他任务/.test(err))stopped=true
  const row={model,scenario,code,verified:r?.verified===true,elapsed:Date.now()-start,
    actions:r?.actions,requests:r?.requests,calls:r?.calls,usage:r?.usage,
    reason:reason?.replaceAll(process.env.CUSTOM_LLM_API_KEY,'[redacted]')||(!r?'未返回结果':undefined)}
  fs.appendFileSync(output,JSON.stringify(row)+'\n')
  console.log(model,scenario,row.verified,row.elapsed)
  return row
}
const failed=new Set()
for(const name of scenarios){
  for(const model of models){
    if(stopped||failed.has(model)||fs.existsSync(path.join(dir,'stop')))continue
    const r=await trial(model,name)
    if(r.reason?.includes('模型请求失败'))failed.add(model)
  }
}
