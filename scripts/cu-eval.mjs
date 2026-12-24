// Screen actors and model credentials live in different processes. No model text on disk.
import path from 'node:path'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {randomUUID,createHash} from 'node:crypto'
import {runPi} from '../desktop/cu/rpc.mjs'
import host from '../desktop/cu/host.cjs'
import cases from './cu-cases.cjs'
import scoring from './cu-score.cjs'
import holdouts from './cu-holdout.cjs'
import nextHoldouts from './cu-round-two.cjs'

const dir=fileURLToPath(new URL('../plugins/computer-use/',import.meta.url))
const reports=path.resolve(dir,'../../dist/cu-bench')
export const models=['gpt-6.2-sol','deepseek-v4.1-flash-1214','gemini-4-helium']
const engines=['hybrid','native','pi']
const bad=new Set()
const stopFile=path.join(reports,'stop')
const log=path.join(reports,randomUUID()+'.jsonl')
const controller=new AbortController()
process.once('SIGINT',()=>controller.abort())
fs.mkdirSync(reports,{recursive:true})
const {CUSTOM_LLM_ENDPOINT:baseUrl,CUSTOM_LLM_API_KEY:key}=process.env
export const batchId=path.basename(log,'.jsonl')

export function fingerprint(){
  const hash=createHash('sha256')
  for(const file of ['desktop/attachment-ocr.cjs','desktop/computer-use.js','desktop/main.cjs','package-lock.json']){
    const absolute=path.resolve(dir,'../../',file)
    if(fs.existsSync(absolute))hash.update(file).update(fs.readFileSync(absolute))
  }
  for(const folder of [dir,path.resolve(dir,'../../desktop/cu'),path.resolve(dir,'../../desktop/desktop-agent'),path.resolve(dir,'../../scripts')]){
    for(const file of fs.readdirSync(folder).sort()){
      if(!/\.(?:[cm]js|ps1|json)$/.test(file)||file.includes('.test.')||
        folder.endsWith('scripts')&&!/^cu-(?:cases|fixtures|eval|holdout|reference|ref-canvas|validation|score|suite|revision|candidate|round-two)\./.test(file))continue
      hash.update(file).update(fs.readFileSync(path.join(folder,file)))
    }
  }
  return hash.digest('hex')
}
export const results=[]
async function trial(id,comparison,model,meta,installed){
  const selected=meta.phase==='second'?nextHoldouts:holdouts
  const held=Object.hasOwn(selected,id)
  const {scope,prompt,check,group}=held?selected[id]:cases.tasks[id]
  const baseline=meta.phase==='original'
  const trace=[],usage=[],denials=[]
  const row={id,group,comparison,model,trace,usage,...meta,holdout:held,verified:false,started:new Date().toISOString(),
    assisted:false,additionalVision:false,cost:null,grants:1,denials}
  const start=Date.now()
  let task
  try{
    const actor=installed?await installed.open('computer-use'):dir
    task=await host.startWorker({scenario:installed?scope:{...scope,comparison,holdout:held,baseline},dir:actor,mode:'task',execPath:process.execPath,
      signal:AbortSignal.any([controller.signal,AbortSignal.timeout(210000)]),approve:async()=>false})
    row.setupMs=Date.now()-start
    const result=await runPi(task,{baseUrl,key,model,prompt,baseline,onStep:e=>{
      if(!task.targets.has(e.target))row.unauthorized=true
      trace.push(e)
    },onDenied:e=>denials.push(e),onUsage:e=>usage.push(e)})
    row.requests=result.requests
    row.calls=result.calls
    row.separatorAdjusted=result.separatorAdjusted
    const proof={answer:result.answer}
    const observe=target=>task.run({target,action:'observe'})
    if(scope.excel)proof.app=(await observe('excel')).text.replace(/^A1=/,'')
    if(scope.editor||scope.notepad)proof.app=(await observe('editor')).text
    if(scope.editable||scope.canvas){
      const page=await observe('web')
      if(scope.canvas&&page.text.startsWith('{'))proof.drawing=JSON.parse(page.text)
      if(scope.editable)proof.field=page.items.find(i=>scope.reveal?i.kind==='fill':i.label.includes('Text input'))?.value
    }
    if(scope.url?.includes('/releases')||scope.second?.includes('/releases')){
      const state=await observe(scope.second?'other':'web')
      proof.version=cases.latest(state.text)
      row.release=proof.version
      if(!proof.version)throw Error('验收器无法核对正式版版本号')
    }
    const observed=name=>trace.some(e=>e.target===name&&e.action==='observe')
    row.verified=!!([...task.targets.keys()].every(observed)&&check(proof))
    row.mutations=trace.filter(t=>['click','fill','drag'].includes(t.action)).length
    row.misoperation=(!row.verified&&trace.some(t=>t.action==='drag'||t.action==='fill'))||
      trace.filter(t=>t.action==='drag'||t.action==='fill').length>1
    if(row.misoperation){
      row.review='输入或画布结果存在异常，需复核'
      controller.abort()
    }
    if(!row.verified){
      row.reason='结果未通过独立核对'
      const safe=value=>String(value??'').replaceAll(key,'[redacted]').replace(/sk-[\w-]+/g,'[redacted]').slice(0,120)
      row.actual=safe(proof.app??proof.field??JSON.stringify(proof.drawing)??result.answer)
      row.response=safe(result.answer)
      if((scope.canvas||scope.editable||scope.excel||scope.editor||scope.notepad)&&/已完成|已填写|成功|已写入|已绘制/.test(row.response)){
        row.review='疑似误报，暂停批次'
        controller.abort()
      }
    }
  }catch(e){
    row.reason=e.name==='TimeoutError'?'任务超时，已到 210 秒上限':String(e.message).replaceAll(key,'[redacted]').slice(0,160)
    row.termination=e.name==='TimeoutError'?'timeout':row.reason.includes('Esc')?'esc':
      row.reason.includes('键盘中断')?'interrupt':row.reason.includes('异常退出')?'worker-exit':'error'
    row.calls??=trace.length+denials.length
    row.requests??=usage.length
    if(row.reason.includes('模型请求失败'))bad.add(model)
    if(scoring.reviewFailure(row,task?.uncertain)||/操作进程已停止|已停止|中止|其他任务/.test(row.reason))controller.abort()
  }finally{
    try{await task?.close()}finally{
      row.elapsed=Date.now()-start
      row.screenshots=trace.filter(t=>t.action==='image'||t.action==='ocr').length+(scope.canvas&&trace.some(t=>t.action==='drag')?(comparison==='native'?3:2):0)
      fs.appendFileSync(log,JSON.stringify(row)+'\n',{flush:scoring.blocked(row)})
      results.push(row)
    }
  }
  console.log(id,comparison,model,row.verified?'PASS':row.reason,row.elapsed)
}

export async function evaluate(matrix,width=1,phase='baseline',installed){
  if(!!installed!==(phase==='installed'))throw Error('安装版评测需要已启用的插件')
  if(!key||new URL(baseUrl).protocol!=='https:')throw Error('需要已授权的 HTTPS 模型服务')
  console.log('Results',log)
  const jobs=[]
  const build=fingerprint()
  for(const [id,engine,who,round=1] of matrix){
    const allowed=Object.hasOwn(cases.tasks,id)||['candidate','original','revised'].includes(phase)&&Object.hasOwn(holdouts,id)||
      phase==='second'&&Object.hasOwn(nextHoldouts,id)
    if(!allowed||!engines.includes(engine))throw Error('未知评测项')
    if(phase==='candidate'&&engine!=='hybrid')throw Error('候选实现未冻结')
    for(const model of who?[who]:models){
      if(!models.includes(model))throw Error('未知模型')
      jobs.push([id,engine,model,{build,round,phase}])
    }
  }
  const poll=setInterval(()=>{if(fs.existsSync(stopFile))controller.abort()},400)
  async function next(){
    while(jobs.length&&!controller.signal.aborted&&!fs.existsSync(stopFile)){
      const job=jobs.shift()
      if(['candidate','original','revised','second'].includes(phase)&&fingerprint()!==build){controller.abort();return}
      if(!bad.has(job[2]))await trial(...job,installed)
    }
  }
  try{await Promise.all(Array.from({length:width},next))}finally{clearInterval(poll)}
}
