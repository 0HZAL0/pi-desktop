// Opt-in benchmark. The evaluator owns the answers, never the worker or model.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {fingerprint,checkRows} from './revision.mjs'
import {buildMatrix,flash,identity,desktop,models,suite,score} from './suite.mjs'
import {runDesktopAgent} from '../../desktop/desktop-agent/rpc.mjs'
import cases from '../../scripts/cu-cases.cjs'
import {startFreefall} from './host.mjs'
import {release} from './session.mjs'
import {claim} from './claim.mjs'
const root=fileURLToPath(new URL('../../',import.meta.url))
const report=path.join(root,'dist','freefall-runs')
const args=process.argv.slice(2)
const formal=args.includes('--matrix')
const installed=args.includes('--installed')
const ids=Object.keys(cases.tasks)
const names=args.filter(x=>!x.startsWith('--'))
const choices=args.includes('--all-models')?models:[...models,flash].filter(name=>args.includes('--model='+name))
const engines=['freefall','computer_use'].filter(e=>args.includes('--both')||args.includes('--'+e))
const {CUSTOM_LLM_API_KEY:key,CUSTOM_LLM_ENDPOINT:baseUrl}=process.env
if(!args.includes('--scratch')||!args.includes('--live')||!choices.length||!engines.length||
  (formal?names.length||(choices.join()!==models.join()&&choices.join()!==flash)||engines.length!==2:!names.length)||!names.every(n=>ids.includes(n)||n==='demo'&&engines.join()==='freefall')||
  !key||!/^https:\/\/api\.91vip\.cloud\/v1\/?$/.test(baseUrl))throw Error('需要指定实测范围、模型、执行器、--live 和 --scratch')
fs.mkdirSync(report,{recursive:true})
const revision=formal?fingerprint():undefined
const matrix=buildMatrix(choices)
const prefix=(installed?'installed-':'')+(choices.join()===flash?'flash-':'matrix-')
const log=path.join(report,formal?prefix+revision+'.log':randomUUID()+'.jsonl')
console.log(log)
const controller=new AbortController()
const stop=()=>controller.abort(Error('已停止'))
process.once('SIGINT',stop)
const interrupted=()=>fs.existsSync(path.join(report,'stop'))
if(interrupted())throw Error('请先检查停止原因')
const market=installed?await (await import('../../scripts/freefall-installed-matrix.mjs')).installMatrix(root,engines):null
if(market)console.log('已安装并校验',market.records)
const poll=setInterval(()=>{if(interrupted())stop()},200)
const demo={scope:{url:cases.tasks.release.scope.url,excel:true,triple:true},group:'跨应用',
  prompt:'从 web 查找 Pi Desktop 最新正式版版本号和安装包文件名，在 excel 的 A1:C1 依次写入带 v 的版本号、x64 安装包文件名、arm64 安装包文件名。核实后停止。'}
async function launch(engine,scope,signal){
  if(market)return market.launch(engine,scope,signal)
  if(engine==='freefall')return startFreefall(scope,signal)
  const {startWorker}=await import('../../desktop/cu/host.cjs')
  const scenario=scope.url&&!desktop(scope)?{...scope,comparison:'hybrid'}:scope
  return startWorker({scenario,mode:'task',dir:path.join(root,'plugins/computer-use'),signal,execPath:process.execPath,approve:async()=>false})
}
async function trial({id,engine,model,rep,holdout}){
  const {scope,prompt,group,check}=id==='demo'?demo:suite[id]
  const row={id,engine,model,rep,holdout,revision,group,installed:market?.records[engine],start:new Date().toISOString(),trace:[],denials:[],usage:[],verified:false,cost:null}
  const started=Date.now()
  let task
  try{
    task=await launch(engine,scope,AbortSignal.any([controller.signal,AbortSignal.timeout(formal?210000:150000)]))
    row.setup=Date.now()-started
    const r=await runDesktopAgent(engine,task,{key,baseUrl,model,prompt,
      onStep:s=>row.trace.push(s),onDenied:s=>row.denials.push(s),onUsage:u=>row.usage.push(u)})
    const proof={answer:r.answer}
    row.calls=r.calls
    row.requests=r.requests
    const observe=target=>task.run({target,action:'observe'})
    if(task.verifyDocument&&(scope.editor||scope.notepad||scope.excel))proof.app=await task.verifyDocument()
    else if(scope.editor||scope.notepad)proof.app=(await observe('editor')).text
    if(scope.excel&&!task.verifyDocument)proof.app=(await observe('excel')).text.replace(/^A1=/,'')
    if(scope.url){
      const state=await observe('web')
      if(scope.url.endsWith('/releases')||scope.second?.endsWith('/releases')){
        const page=scope.second?await observe('other'):state
        proof.version=cases.latest(page.text)
        if(!proof.version||proof.version!==release(page.text))throw Error('发布版本核验失败')
        row.version=proof.version
        if(id==='demo'){
          const files=['Pi-Desktop-Setup-x64.exe','Pi-Desktop-Setup-arm64.exe']
          proof.matches=files.every(n=>state.text.includes(n))&&proof.app===JSON.stringify([proof.version,...files])
        }
      }
      if(scope.editable)proof.field=state.items.find(i=>scope.reveal?i.kind==='fill':i.label.includes('Text input'))?.value
      if(scope.canvas&&state.text.startsWith('{'))proof.drawing=JSON.parse(state.text)
    }
    const observed=[...task.targets.keys()].every(name=>row.trace.some(t=>t.action==='observe'&&t.target===name))
    const writes=row.trace.filter(t=>['fill','drag'].includes(t.action))
    if(id==='tabs')proof.answer=proof.answer.replace(/\s*\|\s*/g,'|')
    row.verified=!!(observed&&(id==='demo'?proof.matches:check(proof))&&writes.length===Number(!!(scope.editor||scope.notepad||scope.excel||scope.canvas||scope.editable)))
    if(task.evidence)row.evidence=Object.fromEntries(task.evidence)
    if(!row.verified){
      row.reason='未通过独立核验'
      row.claim=claim(r.answer)
      // Record shape only, never the response or source text.
      if(!writes.length)row.format={length:r.answer.length,lines:r.answer.split(/\r?\n/).length,
        separators:r.answer.split('|').length-1,markdown:r.answer.includes('\x60'),currency:/[£$€¥]/.test(r.answer)}
      if(writes.length||row.claim.possibleSuccess)row.review='需核对操作或完成声明'
    }
  }catch(e){
    row.reason=String(task?.signal.aborted?task.signal.reason?.message||e.message:e.message).replaceAll(key,'[redacted]').replace(/sk-[\w-]+/g,'[redacted]').slice(0,130)
    if(task?.uncertain||row.reason.includes('待核对')||row.trace.some(t=>['drag','fill'].includes(t.action)))row.review='操作结果待核对'
    if(/Esc|已停止|其他任务|进程退出/.test(row.reason)||!formal&&row.reason.includes('模型请求失败')){
      if(!controller.signal.aborted&&formal)fs.writeFileSync(path.join(report,'stop'),path.basename(log))
      stop()
    }
  }finally{
    if(row.review){
      fs.writeFileSync(path.join(report,'stop'),path.basename(log))
      stop()
    }
    row.requests??=row.usage.length
    row.calls??=row.trace.length+row.denials.length
    row.modelImages=row.trace.filter(s=>s.action==='image').length
    try{await task?.close()}finally{
      if(formal&&revision!==fingerprint()){row.review='评测过程中版本已变化';stop()}
      row.elapsed=Date.now()-started
      fs.appendFileSync(log,JSON.stringify(row)+'\n',{flush:true})
      if(row.review)fs.writeFileSync(path.join(report,'stop'),path.basename(log))
      console.log(id,engine,model,row.verified?'PASS':row.reason,row.elapsed,row.review||'')
    }
  }
}
const lock=log+'.lock'
let fd
try{
  fd=fs.openSync(lock,'wx')
  fs.writeFileSync(fd,String(process.pid))
  const saved=formal&&fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line)):[]
  if(saved.length)score(checkRows(saved,revision,'矩阵'),choices)
  if(installed&&saved.some(r=>JSON.stringify(r.installed)!==JSON.stringify(market.records[r.engine])))throw Error('安装包变化，禁止合并批次')
  const done=new Set(saved.map(identity))
  const jobs=formal?matrix.filter(m=>!done.has(identity(m))):
    names.flatMap(id=>choices.flatMap(model=>engines.map(engine=>({id,engine,model}))))
  // The installed CU worker always takes the desktop mutex, even for headless pages.
  const local=job=>installed&&job.engine==='computer_use'||job.id==='demo'||desktop(suite[job.id].scope)
  const work=async queue=>{
    while(queue.length){
      while(formal&&local(queue[0])&&fs.existsSync(path.join(report,'desktop.pause'))&&!controller.signal.aborted){
        await new Promise(resolve=>setTimeout(resolve,500))
      }
      if(controller.signal.aborted||interrupted()){process.exitCode=2;break}
      if(formal&&revision!==fingerprint()){stop();throw Error('评测版本已变化')}
      await trial(queue.shift())
    }
  }
  const web=jobs.filter(j=>!local(j))
  await Promise.all([work(jobs.filter(local)),...Array.from({length:formal?5:4},()=>work(web))])
}finally{
  clearInterval(poll)
  market?.close()
  if(fd!==undefined){fs.closeSync(fd);fs.unlinkSync(lock)}
}
