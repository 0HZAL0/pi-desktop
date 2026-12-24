import {Task} from './session.mjs'
import guard from './guard.cjs'
import {openPage} from './browser.mjs'
import {openNativeRelease} from './native-browser.mjs'
import {openWordPad} from './wordpad.mjs'
import {openExcel} from './excel.mjs'
import {runPi} from '../../desktop/cu/rpc.mjs'
import {createInterface} from 'node:readline/promises'
import {parseArgs} from 'node:util'
import {fileURLToPath} from 'node:url'
import host from '../../desktop/cu/host.cjs'

const {values:args}=parseArgs({options:{
  scenario:{type:'string',default:'release'},allow:{type:'boolean'},live:{type:'boolean'},
  confirm:{type:'boolean'},headed:{type:'boolean'},prompt:{type:'string'},url:{type:'string'}
}})
import scenarios from '../../desktop/cu/scenarios.cjs'
const release=scenarios.release.url
const isolated=args.scenario==='host'
if(args.scenario==='installedcheck'&&args.live&&args.allow){
  const {evaluate,models,results}=await import('../../scripts/cu-eval.mjs')
  const {default:install}=await import('../../scripts/cu-test-store.cjs')
  const sample=await install()
  try{
    console.log('Fresh document trials',sample.digest)
    await evaluate([1,2,3].map(i=>['doccell','hybrid',models[0],i]),1,'installed',sample.store)
  }finally{await sample.close()}
  process.exit(results.length===3&&results.every(r=>r.verified)?0:1)
}
if(args.scenario==='installed'&&args.live&&args.allow){
  await import('../../scripts/cu-installed.mjs')
  process.exit(0)
}
if(args.scenario==='candidate'&&args.live&&args.allow){
  await (await import('../../scripts/cu-candidate.mjs')).candidate()
  process.exit(0)
}
if(args.scenario==='revision'&&args.live&&args.allow){
  await (await import('../../scripts/cu-revision.mjs')).revision()
  process.exit(0)
}
if(['supplement','installedextra','installedexcel'].includes(args.scenario)&&args.live&&args.allow){
  await import('../../scripts/cu-supplement.mjs')
  process.exit(0)
}
if(['matrix','reference','suite','desktop','nativeweb','drawing','recheck','qualify','validation','remaining'].includes(args.scenario)&&args.live&&args.allow){
  const {batch}=await import('../../scripts/cu-suite.mjs')
  await batch(args.scenario)
  process.exit(0)
}
if(args.scenario==='benchmark'&&args.live&&args.allow){await import('../../scripts/cu-bench.mjs');process.exit(0)}
const native=args.scenario==='native'
const scenario=isolated?scenarios.excel:native?scenarios.release:host.resolveScenario(args.scenario,args.url)
if(scenario.persistent||scenario.table||scenario.paired||scenario.editShape)throw Error('请从设置中选择该任务并授权')
if(!scenario)throw Error('可用任务：'+Object.keys(scenarios).join('、'))
const prompt=args.prompt||scenario.prompt
const model=process.env.CUSTOM_LLM_MODEL_NAME
const baseUrl=process.env.CUSTOM_LLM_ENDPOINT
const key=process.env.CUSTOM_LLM_API_KEY
const allowed=()=>{const u=new URL(baseUrl);return !u.username&&!u.password&&(u.protocol==='https:'||
  u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname))}
if(args.live&&(!model||!key||!baseUrl||!allowed()))throw Error('请配置受信任的 OpenAI 兼容模型环境')
console.log('目标',scenario.url||'',scenario.editor?'新建的临时写字板，运行后关闭且不保存':
  scenario.excel?'独立 Excel 空白工作簿 A1，核对后关闭且不保存':'')
console.log('任务',prompt)
if(scenario.perception==='image')console.log('本任务允许发送独立浏览器内公开测试页的视口截图。')
if(scenario.perception==='ocr')console.log('本任务仅发送本机识别的网页文字与边界。')
console.log(args.live?'发送公开页面及测试正文给 '+model+' · '+new URL(baseUrl).origin:'本机执行器检查，无模型请求')
console.log('仅本次有效。Ctrl+C 或连按两次 Esc 停止。')
const rl=createInterface({input:process.stdin,output:process.stdout})
const timer=new AbortController()
const confirm=async (message,signal)=>process.stdin.isTTY&&
  (await rl.question(message+' 输入 YES 允许：',{signal}))==='YES'
const adapters={}
let task,unlock
const stop=()=>{timer.abort(Error('已停止'));task?.stop()}
rl.on('SIGINT',stop)
const timeout=setTimeout(stop,args.live?300000:60000)
async function pilot(){
  if(!args.allow&&!await confirm('确认授权上述范围？',timer.signal))throw Error('未授权')
  if(isolated){
    if(!args.live)throw Error('host 需要 --live')
    const start=Date.now()
    const result=await host.run({name:'excel',mode:args.confirm?'confirm':'task',prompt,
      model:{model,key,baseUrl},signal:timer.signal,execPath:process.execPath,
      dir:fileURLToPath(new URL('.',import.meta.url)),progress:e=>console.log(e),
      approve:(info,sig)=>confirm(JSON.stringify(info),sig)})
    console.log(JSON.stringify({scenario:'host',elapsed:Date.now()-start,...result}))
    return
  }
  unlock=guard(stop)
  if(scenario.url){
    const browser=native?await openNativeRelease(timer.signal):await openPage({...scenario,headless:!args.headed},timer.signal)
    // Isolate the perception probe so a correct DOM answer cannot mask an OCR failure.
    adapters.web=scenario.perception?{close:browser.close,[scenario.perception]:browser[scenario.perception]}:browser
  }
  if(scenario.editor)adapters.editor=await openWordPad(timer.signal)
  if(scenario.excel)adapters.excel=await openExcel(timer.signal)
  timer.signal.throwIfAborted()
  task=new Task({targets:adapters,mode:args.confirm?'confirm':'task',
    approve:async(info,sig)=>confirm(JSON.stringify(info),sig)})
  const start=Date.now()
  let result,expected
  const actions=[]
  if(scenario.url===release){
    const {text}=await adapters.web.observe()
    expected=text.match(/(v\d+\.\d+\.\d+)\s+(Latest|最新)/i)?.[1]
    if(!expected)throw Error('验收器没有找到正式版标记')
  }
  if(args.live){
    result=await runPi(task,{model,baseUrl,key,prompt,onStep:e=>{actions.push(e);console.log(e)}})
  }else{
    // Executor smoke run. This never counts as an autonomous task.
    if(adapters.web){
      let page=await task.run({target:'web',action:scenario.perception||'observe'})
      if(scenario.perception)console.log('观察结果',page.words?.length||page.image?.length)
      if(scenario.editable){
        if(scenario.reveal)page=await task.run({target:'web',action:'click',ref:page.items.find(i=>i.kind==='click').ref})
        const field=page.items.find(i=>scenario.reveal?i.kind==='fill':i.label.includes('Text input'))
        if(!field)throw Error('找不到输入框')
        await task.run({target:'web',action:'fill',ref:field.ref,text:scenario.reveal?'动态中文测试':'原型验证中文'})
      }
    }
    if(adapters.editor||adapters.excel){
      const target=adapters.excel?'excel':'editor'
      const state=await task.run({target,action:'observe'})
      await task.run({target,action:'fill',ref:state.items[0].ref,text:expected||'桌面测试 123'})
    }
  }
  const final=scenario.canvas?(await adapters.web.observe()).text:
    adapters.excel?(await adapters.excel.observe()).text.slice(3):
    adapters.editor?(await adapters.editor.observe()).text:
    scenario.editable?(await adapters.web.observe()).items.find(i=>scenario.reveal?i.kind==='fill':i.label.includes('Text input'))?.value:
    args.live?result.answer.trim():expected
  const shape=scenario.canvas&&final.startsWith('{')?JSON.parse(final):null
  const verified=args.prompt||scenario.custom||!args.live&&(scenario.perception||scenario.frameUrl)?null:
    scenario.canvas?shape?.tool==='Rectangle'&&Math.abs(shape.X-shape.x)>Math.abs(shape.Y-shape.y):
    scenario.frameUrl?args.live&&/^Ham$/i.test(final):scenario.reveal?final==='动态中文测试':scenario.perception?
    args.live&&actions.some(e=>e.action===scenario.perception)&&
      (scenario.perception==='ocr'?/^web form$/i.test(final):/^([深暗浅蓝]?紫色?)$/.test(final)):
    scenario.editable?final==='原型验证中文':final===(expected||'桌面测试 123')
  console.log(JSON.stringify({scenario:args.scenario,mode:args.live?'model':'executor',verified,
    elapsed:Date.now()-start,actions,final,...result}))
  if(verified===false)process.exitCode=1
}
try{await pilot()}finally{
  clearTimeout(timeout)
  task?.stop()
  rl.close()
  try{await Promise.all(Object.values(adapters).map(a=>a.close()))}finally{unlock?.()}
}
