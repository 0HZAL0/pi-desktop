// Extra tests are never added to the 180 or 300 denominator.
import {fileURLToPath} from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import host from '../desktop/cu/host.cjs'
import scoring from './cu-score.cjs'
import install from './cu-test-store.cjs'

const reports=fileURLToPath(new URL('../dist/cu-bench/',import.meta.url))
fs.mkdirSync(reports,{recursive:true})
const {CUSTOM_LLM_ENDPOINT:baseUrl,CUSTOM_LLM_API_KEY:key}=process.env
if(!key||new URL(baseUrl).protocol!=='https:')throw Error('请使用已获准的模型服务')
const excelOnly=process.argv.includes('installedexcel')
const installed=excelOnly||process.argv.includes('installedextra')?await install():null
const dir=installed?.dir||fileURLToPath(new URL('../plugins/computer-use/',import.meta.url))
const log=path.join(reports,(installed?'installed-extra-':'supplement-')+randomUUID()+'.jsonl')
const stop=new AbortController()
process.once('SIGINT',()=>stop.abort())
const poll=setInterval(()=>{if(fs.existsSync(path.join(reports,'stop')))stop.abort()},300)
console.log(log)
try{
  for(const [name,model,helper] of [['vision',scoring.models[1],scoring.models[0]],
    ...scoring.models.map(m=>['shape',m]),...scoring.models.map(m=>['table',m])]){
    if(excelOnly&&name!=='table')continue
    if(stop.signal.aborted)break
    const row={name,model,helper,verified:false,steps:[],usage:[],digest:installed?.digest}
    const start=Date.now()
    try{
      const r=await host.run({name,prompt:host.scenarios[name].prompt,dir,mode:helper?'observe':'task',
        signal:stop.signal,execPath:process.execPath,model:{model,baseUrl,key,vision:false},
        helper:helper?{model:helper,baseUrl,key,vision:true}:undefined,
        onUsage:(value,source=model)=>row.usage.push({source,...value}),progress:s=>row.steps.push(s)})
      row.requests=r.requests
      row.calls=r.calls
      if(helper)row.verified=row.usage.some(e=>e.source===helper)&&row.usage.some(e=>e.source===model)&&
        row.steps.some(e=>e.action==='image')&&/^([蓝深暗浅]?紫色?)$/.test(r.answer.trim())
      else if(name==='shape'){
        const {initial,current,moved,painted}=JSON.parse(r.readback)
        row.verified=!!(moved&&painted&&current.stroke==='#e03131'&&
          Math.abs(current.left-initial.left-100)<=3&&Math.abs(current.right-initial.right-100)<=3&&
          Math.abs(current.top-initial.top)<=3&&Math.abs(current.bottom-initial.bottom)<=3)
        if(!row.verified)stop.abort()
      }else{
        const {saved,values}=JSON.parse(r.readback)
        const expected=JSON.stringify(['Soumission','50.10','Tipping the Velvet','53.74'])
        row.verified=JSON.stringify(saved)===expected&&JSON.stringify(values)===expected&&
          row.steps.some(t=>t.target==='web'&&t.action==='observe')&&
          row.steps.filter(t=>t.action==='fill').length===1
        if(!row.verified)stop.abort()
      }
    }catch(e){
      row.reason=String(e.message).replaceAll(key,'[redacted]').slice(0,150)
      if(/停止|其他任务|待核对|中止/.test(row.reason))stop.abort()
    }
    row.elapsed=Date.now()-start
    fs.appendFileSync(log,JSON.stringify(row)+'\n')
    console.log(model,name,row.verified,row.reason??'',row.elapsed)
  }
}finally{clearInterval(poll);await installed?.close()}
