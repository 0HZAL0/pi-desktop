const {fork}=require('node:child_process')
const {randomUUID}=require('node:crypto')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {setTimeout:delay}=require('node:timers/promises')
const scenarios=require('./scenarios.cjs')
const {protectTransfer}=require('./transfer.cjs')

function resolveScenario(name,url,second){
  if(!Object.hasOwn(scenarios,name))throw Error('未知任务')
  if(!scenarios[name].custom)return scenarios[name]
  let page
  try{page=new URL(url)}catch{throw Error('请填写完整的 HTTPS 网页地址')}
  if(page.protocol!=='https:'||page.username||page.password||page.port||page.search||page.hash||page.href.length>1500)
    throw Error('仅支持不含凭据、端口、参数和片段的 HTTPS 页面')
  const scope={...scenarios[name],url:page.href}
  if(scope.paired){
    scope.second=resolveScenario('page',second).url
    if(scope.second===scope.url)throw Error('请选择两个不同的网页')
  }
  return scope
}

async function startWorker({dir,execPath,scenario,mode,signal,approve,onStop,onPointer,onPause,onStatus,onActivity}){
  signal.throwIfAborted()
  const env=Object.fromEntries(['SystemRoot','PATH','TEMP','TMP','ProgramFiles','ProgramFiles(x86)','LOCALAPPDATA','USERPROFILE','APPDATA']
    .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  // No provider config, project directory, user prompt or API key in the worker.
  const entry=scenario.live?path.join(__dirname,'live-worker.cjs'):path.join(dir,'worker.mjs')
  const child=fork(entry,[],{cwd:dir,execPath,env,execArgv:[],windowsHide:true,silent:true})
  child.stderr.resume()
  child.stdout.resume()
  const pending=new Map()
  let uncertain=false
  const controller=new AbortController()
  const combined=AbortSignal.any([signal,controller.signal])
  const done=new Promise(resolve=>child.once('close',resolve))
  const send=data=>{if(child.connected)child.send(data,()=>{})}
  const fail=error=>controller.abort(error instanceof Error?error:Error('操作进程已停止'))
  child.once('error',fail)
  require('./process-group.cjs')(child)
  child.once('exit',(code,sig)=>fail(Error('操作进程异常退出，已停止。退出状态 '+(sig??code??'未知'))))
  const ready=new Promise((resolve,reject)=>{
    combined.addEventListener('abort',()=>{
      send({type:'stop'})
      reject(combined.reason)
      for(const job of pending.values()){
        if(job.mutation)uncertain=true
        job.reject(combined.reason)
      }
      pending.clear()
      onStop?.()
    },{once:true})
    child.on('message',async message=>{
      if(combined.aborted)return
      const {type,id,error,info,result}=message
      if(type==='ready')resolve()
      else if(type==='activity')onActivity?.(message.state)
      else if(type==='pointer')onPointer?.(message.point)
      else if(type==='paused')onPause?.(message.paused,message.reason,message.manual)
      else if(type==='status')onStatus?.(message.message)
      else if(type==='failed')fail(Error(error))
      else if(type==='stop')fail(Error(message.reason==='escape'?'已停止，检测到双击Esc':'已停止，收到键盘中断'))
      else if(type==='approve'){
        let allow=false
        try{allow=await approve(info,combined)}catch{}
        if(!combined.aborted)send({type:'approve',allow})
      }else if(type==='result'){
        const job=pending.get(id)
        pending.delete(id)
        if(result?.uncertain)uncertain=true
        if(error)job?.reject(Error(error))
        else job?.resolve(result)
        if(error&&message.terminal)fail(Error(error))
      }
    })
    send({type:'start',scenario,mode,pointer:!!onPointer})
  })
  async function close(){
    fail()
    await Promise.race([done,delay(scenario.profileRoot?18000:8000,null,{ref:false})])
    if(child.exitCode===null&&child.signalCode===null){
      child.kill()
      await Promise.race([done,delay(2000,null,{ref:false})])
    }
  }
  try{await ready}catch(error){await close();throw error}
  const targets=new Map()
  if(scenario.live)targets.set('window',{})
  if(scenario.url)targets.set('web',scenario.perception?{[scenario.perception]:true}:{})
  if(scenario.second)targets.set('other',{})
  if(scenario.editor||scenario.notepad||scenario.electron)targets.set('editor',{})
  if(scenario.excel)targets.set('excel',{})
  const invoke=protectTransfer(scenario,input=>new Promise((resolve,reject)=>{
    const id=randomUUID()
    pending.set(id,{resolve,reject,mutation:input.action==='window'&&input.operation!=='info'||['tab_switch',...require('./web.cjs').writes,...require('./motion.cjs').gestures,'fill','drag','click','scroll','scroll_at','restore','click_at','right_click_at','double_click_at',
      'open_file','save_file','hotkey','type_text','focus_control','pick_file','drop_file','copy','cut','paste','paste_plain'].includes(input.action)})
    send({type:'call',id,input})
  }))
  return {signal:combined,targets,close,
    beforeLaunch:()=>invoke({target:'window',action:'launch_ready'}),
    pause:reason=>send({type:'pause',reason}),resume:()=>send({type:'resume'}),
    get uncertain(){return uncertain},run(input){
    combined.throwIfAborted()
    if(!targets.has(input.target))throw Error('未授权目标')
    return invoke(input).catch(error=>{
      if(error.message.includes('操作结果待核对')){
        uncertain=true
        fail(error)
      }
      throw error
    })
  }}
}

function checkOutcome(result,scenario,mode,steps,target){
  if(!target&&!scenario.canvas&&!scenario.editable)return
  if(mode==='observe'){
    result.notice='本次仅观察，未执行写入或绘制'
    return
  }
  const write=steps.some(step=>step.target===(target||'web')&&step.action===(scenario.canvas?'drag':'fill'))
  if(!write||!result.readback||scenario.excel&&result.readback==='A1=')
    result.answer='没有核实到写入或绘制结果。请检查应用状态。'
}

async function run(options){
  const {name,mode,prompt,model,execPath,signal,progress}=options
  if(!Object.hasOwn(scenarios,name)||!['observe','confirm','task'].includes(mode)||
     typeof prompt!=='string'||!prompt.trim()||prompt.length>1500)throw Error('请检查任务和授权范围')
  const scenario=resolveScenario(name,options.url,options.second)
  if(scenario.editShape&&mode==='observe')throw Error('准备测试图形需要授权在临时画布中操作')
  if(scenario.persistent){
    if(mode!=='observe'||!path.isAbsolute(options.profileRoot||''))throw Error('请检查专用浏览器设置，只能观察')
    scenario.profileRoot=options.profileRoot
  }
  if(scenario.perception==='image'&&!model.vision&&!options.helper)throw Error('需要支持图片的模型')
  if(options.helper&&scenario.perception!=='image')throw Error('本次没有授权辅助看图')
  const {runPi}=await import(pathToFileURL(path.join(__dirname,'rpc.mjs')).href)
  const task=await startWorker({...options,scenario,signal:AbortSignal.any([signal,AbortSignal.timeout(300000)])})
  try{
    const steps=[]
    const onStep=step=>{
      steps.push(step)
      progress?.(step)
    }
    const result=options.helper?
      await (await import(pathToFileURL(path.join(__dirname,'visual.mjs')).href)).readWithVision(task,
        {helper:options.helper,primary:model,prompt,onStep,execPath,onUsage:options.onUsage},runPi):
      await runPi(task,{...model,prompt,execPath,onStep,onUsage:options.onUsage})
    if(!steps.length)throw Error('模型未读取授权目标，无法核实结果')
    if(scenario.second&&!['web','other'].every(target=>steps.some(s=>s.target===target&&s.action==='observe')))
      throw Error('模型未读取全部授权标签页，无法核对两页结果')
    const target=scenario.excel?'excel':scenario.editor||scenario.notepad?'editor':null
    if(target){
      const state=await task.run({target,action:'observe'})
      result.readback=state.text.slice(0,1100)
    }
    if(scenario.editable||scenario.canvas){
      const page=await task.run({target:'web',action:'observe'})
      result.readback=scenario.canvas?page.text:page.items.filter(i=>i.kind==='fill'&&i.value)
        .map(i=>i.value).join('\n').slice(0,1100)
    }
    checkOutcome(result,scenario,mode,steps,target)
    return result
  }finally{await task.close()}
}

module.exports={startWorker,run,scenarios,resolveScenario,checkOutcome}
