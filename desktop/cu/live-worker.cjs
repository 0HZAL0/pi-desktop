// The model never receives HWNDs, process handles, or the local window inventory.
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const guard=require(path.resolve('guard.cjs'))
const send=data=>{if(process.connected)process.send(data,()=>{})}
const {setTimeout:delay}=require('node:timers/promises')
const admin=require('./admin.cjs')
const web=require('./web.cjs')
const motion=require('./motion.cjs')
let pendingMotion
let managed
const {validateLayout}=require('./sequence.cjs')
let minutes,displayKeys=new Map()
let watcher,root,scope,adminPolicy,timeout,wake,epoch=0,refresh=false,resumeQueued=false
const lifetime=new AbortController()
const bridges=new Map()
let driver,unlock,helper,lines,rows,selected,busy=false,closed=false,visual,full
async function close(){
  if(closed)return
  closed=true
  watcher?.dispose()
  // The named pause event wakes the helper's timed wait. Let its finally
  // block send key/button-up packets before closing pipes or killing the job.
  if(pendingMotion)await Promise.race([pendingMotion.catch(()=>{}),delay(1200)])
  lifetime.abort()
  for(const bridge of bridges.values())bridge.close()
  helper?.kill()
  if(managed)await Promise.race([managed.close().catch(()=>{}),delay(2500)])
  unlock?.()
  process.exit()
}
process.on('disconnect',close)
const script=String.raw`
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
$sources=foreach($file in 'Window.cs','Input.cs','DragFile.cs','DesktopState.cs','Layout.cs','Browser.cs','Motion.cs'){
  [IO.File]::ReadAllText([IO.Path]::Combine($env:PI_WINDOW_SOURCE,$file))
}
Add-Type -TypeDefinition ($sources -join [Environment]::NewLine) -ReferencedAssemblies @(
  [Windows.Automation.AutomationElement].Assembly.Location,
  [Windows.Automation.ControlType].Assembly.Location,
  [Windows.Rect].Assembly.Location)
[PiWindow]::Watch($env:PI_CU_PAUSE)
[PiWindow]::AllowTransfer=($env:PI_CU_FULL -eq '1')
while ($null -ne ($line=[Console]::ReadLine())) {
  try {
    $r=ConvertFrom-Json -InputObject $line
    if($r.action -eq 'displays'){
      $result=[PiWindow]::Displays()
    }elseif($r.action -eq 'probe'){
      $result=[PiWindow]::Probe($r.handle,$r.pid)
      if($r.childPid -and ([PiWindow]::Hosted($r.handle,$r.pid) -ne $r.childPid -or [PiWindow]::Integrity($r.childPid) -ne $result.integrity)){
        throw '托管应用的进程或权限不一致'
      }
    }elseif($r.action -eq 'hosted'){
      $id=[PiWindow]::Hosted($r.handle,$r.pid)
      $result=@{}
      if($id){
        $child=Get-Process -Id $id -ErrorAction SilentlyContinue
        if($child.ProcessName){$result=@{app=$child.ProcessName+'.exe';childPid=$id}}
      }
    }else{
      [PiWindow]::Dialog=[bool]$r.dialog
      $result=[PiWindow]::Run($r.action,$r.handle,$r.pid,$r.title,$r.ref,$r.text,$r.query,$r.childPid)
    }
    [Console]::WriteLine((ConvertTo-Json -InputObject $result -Compress -Depth 6))
  } catch {
    [Console]::WriteLine((ConvertTo-Json -Compress -InputObject @{error=$_.Exception.GetBaseException().Message}))
  }
}
`
async function native(input){
  if(!helper){
    const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
    helper=spawn(exe,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
      {windowsHide:true,env:{...process.env,PI_WINDOW_SOURCE:__dirname,PI_CU_PAUSE:watcher.name,PI_CU_FULL:full?'1':'0'}})
    helper.stdin.on('error',close)
    helper.once('error',close)
    helper.stderr.resume()
    lines=createInterface({input:helper.stdout})[Symbol.asyncIterator]()
  }
  helper.stdin.write(JSON.stringify(input)+'\n')
  const {value,done}=await lines.next()
  if(done)throw Error('Windows 自动化服务未启动，请检查系统 PowerShell 和 UI Automation')
  const reply=JSON.parse(value)
  if(reply.error)throw Error(reply.error)
  return reply
}

function deadline(ms=25000){
  clearTimeout(timeout)
  if(ms&&busy&&!watcher.paused)
    timeout=setTimeout(()=>send({type:'failed',error:'窗口响应超时，操作结果待核对'}),ms)
}
function pauseChanged(paused,reason){
  if(paused){
    epoch++
    displayKeys.clear()
    managed?.invalidate()
    refresh=true
    visual?.invalidate()
    deadline(0)
  }else{
    deadline()
    wake?.()
    wake=undefined
  }
  send({type:'paused',paused,reason})
}
async function ready(){
  watcher.pump()
  if(resumeQueued){
    resumeQueued=false
    watcher.resume()
  }
  if(watcher.paused)await new Promise(resolve=>{wake=resolve})
}
function guardDispatch(){
  if(closed)throw Error('电脑操作已停止')
  lifetime.signal.throwIfAborted()
  watcher.pump()
  if(watcher.paused||refresh)throw Error('已暂停，需要重新观察')
}
async function list(){
  selected=root=scope=undefined
  visual.invalidate()
  if(adminPolicy!=='turn'){
    for(const bridge of bridges.values())bridge.close()
    bridges.clear()
  }
  const {windows}=await driver.listWindows({onScreenOnly:!full})
  rows=windows.filter(w=>w.pid&&w.pid!==process.ppid&&w.title&&
    (w.isOnScreen&&!w.minimized||full&&w.minimized&&w.onCurrentSpace!==false))
  const result=rows.map(({appName:app,pid,title,windowId,minimized},index)=>({app,pid,title,index,handle:String(windowId),minimized:!!minimized}))
  for(const w of result){
    if(!full||w.app?.toLowerCase()!=='applicationframehost.exe')continue
    const child=await native({action:'hosted',pid:w.pid,handle:w.handle})
    if(child.childPid){
      rows[w.index]={...rows[w.index],childPid:child.childPid}
      Object.assign(w,child)
    }
  }
  return result
}
async function probe(){
  const state=await native({action:'probe',handle:String(root.windowId),pid:root.pid,childPid:root.childPid})
  if(!Number.isInteger(state.integrity)||state.integrity<0x1000||state.integrity>=0x4000||!state.birth)
    throw Error('无法核实窗口权限，或目标属于系统保护进程')
  if(root.birth&&(root.birth!==state.birth||root.integrity!==state.integrity))
    throw Error('应用进程或权限已改变，停止当前授权')
  if(!root.birth&&root.title!==state.parentTitle)throw Error('选窗期间标题已改变，请重新核对目标')
  root.birth=state.birth
  root.integrity=state.integrity
  root.elevated=state.integrity>=0x3000
  if(root.elevated&&(!full||adminPolicy==='off'||root.childPid))
    throw Error('检测到管理员窗口。需要完全访问和单独的管理员授权，不支持提权操作托管窗口')
  return state
}
async function authorize(){
  if(!root.elevated)return
  watcher.pump()
  await ready()
  const key=[root.pid,root.windowId,root.birth].join('/')
  if(!bridges.has(key)){
    watcher.arm(false)
    deadline(120000)
    send({type:'status',message:'检测到管理员窗口，请在 Windows 中确认授权并核对应用路径'})
    try{bridges.set(key,await admin.connect(root,watcher.name,lifetime.signal,minutes))}
    catch(e){throw Object.assign(e,{denied:true})}
    finally{watcher.arm(true);deadline()}
    send({type:'status',message:'已授权此管理员窗口，随时可以接管'})
  }
  root.bridge=bridges.get(key)
}
function target(state){
  scope=state
  selected={...root,windowId:BigInt(state.handle),title:state.title,childPid:state.popup?0:root.childPid}
}
async function route(w,input){
  guardDispatch()
  const args={...input,handle:String(w.windowId),pid:w.pid,title:w.title,childPid:w.childPid||0,
    dialog:scope.popup,query:input.action==='drop_file'?input.sourceRef:input.query}
  const result=w.elevated?w.bridge.call(args):native(args)
  if(input.action!=='motion')return result
  pendingMotion=result
  try{return await result}finally{pendingMotion=undefined}
}
function describe(state){
  if(state.updatedTitle!==undefined){
    scope.title=selected.title=state.updatedTitle
    if(!scope.popup)scope.parentTitle=scope.title
    state={...state.view,updatedTitle:state.updatedTitle}
  }
  if(state.point)send({type:'pointer',point:state.point})
  delete state.point
  return {...state,privilege:root.elevated?'administrator':'standard',popup:scope.popup,
    activeTitle:scope.title,rootTitle:scope.parentTitle}
}
function changed(next){
  if(next.handle!==scope.handle)return next.popup?'popup':'returned'
  if(next.title!==scope.title||next.parentTitle!==scope.parentTitle)return 'title'
}
async function rebind(next,transition,uncertain=false){
  visual.invalidate()
  target(next)
  refresh=false
  const state=await route(selected,{action:'bind'})
  guardDispatch()
  return describe({...state,transition,uncertain,dispatched:uncertain?null:false})
}
async function dispatch(input){
  const gesture=motion.gestures.includes(input.action)
  const observe=motion.observations.includes(input.action)
  if(gesture||observe){
    if(scope.popup)return {items:[],error:'请先处理弹窗，持续操作只允许在主窗口使用',dispatched:false}
    if(!watcher.focused(selected.windowId)){
      visual.invalidate()
      return {items:[],error:'请先用 window focus 将目标切到前台，再用 screen_probe 检查画面',dispatched:false}
    }
    watcher.pin(selected.windowId)
    guardDispatch()
    if(gesture)return visual.gesture(selected,input)
    if(input.action==='screen_probe'){
      const surface=await route(selected,{action:'surface'})
      return {...await visual.watch(selected,input),surface}
    }
    return visual.watch(selected,input)
  }
  watcher.pin()
  if(input.action==='screenshot')return visual.screenshot(selected,input.region,input.incremental)
  if(require('./vision.cjs').actions.includes(input.action)||input.action==='drop_file'&&input.x!==undefined)
    return visual.act(selected,input)
  visual.invalidate()
  if(['tabs','tab_switch','page'].includes(input.action)&&
     (selected.elevated||scope.popup||!web.browser(root.appName)))
    return {items:[],error:'请先选中普通权限的浏览器主窗口',dispatched:false}
  if(input.action==='window'){
    validateLayout(input)
    const {operation,display=0,x=-1,y=-1,width=-1,height=-1}=input
    if(display&&!displayKeys.has(display))return {items:[],error:'请先调用 displays 并使用当前显示器编号',dispatched:false}
    return route(selected,{action:'window',text:[operation,display,x,y,width,height].join(','),query:displayKeys.get(display)})
  }
  return route(selected,input)
}
async function run(input){
  if(!full&&!['list','bind','observe','click','fill','scroll'].includes(input.action))
    throw Error('仅完全访问允许此操作')
  await ready()
  if(['list','bind','restore'].includes(input.action)||web.actions.includes(input.action))watcher.pin()
  if(web.actions.includes(input.action)){
    if(!full)throw Error('网页操作仅限完全访问')
    visual.invalidate()
    selected=root=scope=rows=undefined
    if(adminPolicy!=='turn'){
      for(const bridge of bridges.values())bridge.close()
      bridges.clear()
    }
    if(refresh){
      refresh=false
      return {error:'接管后旧引用已失效，请重新 web_observe',dispatched:false,items:[]}
    }
    if(!managed)managed=web.session(require(path.resolve('node_modules/playwright-core')).chromium,guardDispatch)
    const result=await managed.run(input)
    watcher.pump()
    if(refresh||closed){
      await ready()
      refresh=false
      managed.invalidate()
      return {error:'用户已接管，请重新观察，不要重放',uncertain:!!result.dispatched,items:[]}
    }
    return result
  }
  if(input.action==='list'){managed?.invalidate();return list()}
  if(input.action==='displays'){
    const {displays}=await native({action:'displays'})
    displayKeys=new Map(displays.map(d=>[d.display,d.key]))
    return {displays:displays.map(({key,...screen})=>screen),units:'物理像素。窗口坐标相对 work 左上角，截图操作仍使用图内坐标。'}
  }
  const binding=input.action==='bind'||input.action==='restore'
  if(binding){
    if(!rows?.[input.index])throw Error('没有可用目标')
    root={...rows[input.index]}
    scope=selected=undefined
    watcher.arm(true)
    refresh=false
  }
  if(!root)throw Error('没有已授权窗口')
  let attempted=false
  const write=!['bind','observe','screenshot','tabs','page',...motion.observations].includes(input.action)&&!(input.action==='window'&&input.operation==='info')
  for(let attempt=0;attempt<3;attempt++){
    const start=epoch
    try{
      const next=await probe()
      if(next.minimized&&!binding&&(refresh||input.action!=='window')){
        visual.invalidate()
        refresh=false
        return describe({items:[],transition:'minimized',uncertain:attempted&&write,dispatched:attempted&&write?null:false})
      }
      if(!scope){
        await authorize()
        target(next)
      }
      const transition=refresh?'resumed':changed(next)
      if(transition||attempt)return await rebind(next,transition||'refreshed',attempted&&write)
      guardDispatch()
      attempted=true
      const state=await dispatch(input)
      guardDispatch()
      const result=describe(state)
      // Some apps open an owned dialog without disabling the owner.
      if(write&&input.action!=='drop_file'){
        const after=await probe()
        const change=changed(after)
        if(change)return await rebind(after,change,true)
      }
      return result
    }catch(e){
      if(attempt===2||e.denied||closed||/未能确认释放/.test(e.message))throw e
      if(watcher.paused||start!==epoch){
        await ready()
        continue
      }
      if(/持续操作目标失焦|持续操作期间目标窗口|鼠标路径离开目标|未能将目标窗口切到前台|鼠标路径被其他窗口遮挡/.test(e.message)){
        watcher.pause('请将目标窗口置于前台，完成后点继续')
        await ready()
        continue
      }
      if(/敏感窗口|其他进程的对话框|安全桌面|可操作的用户桌面/.test(e.message)){
        watcher.pause('请手动处理阻挡窗口，完成后点继续')
        await ready()
        continue
      }
      // Only retry a read. Never replay input, even after a successful rebind.
      if(!scope||/授权|权限|辅助进程|未确认完整输入/.test(e.message))throw e
      if(/控件或内容已变化|引用已过期|窗口绑定已变化/.test(e.message))attempted=false
      await delay(180*(attempt+1))
      if(!refresh&&!/控件或内容已变化|引用已过期|ElementNotAvailable|窗口绑定已变化|窗口已关闭、被对话框阻挡/.test(e.message)){
        let after
        try{after=await probe()}
        catch(blocked){
          if(!watcher.paused&&!/其他进程的对话框|安全桌面|可操作的用户桌面/.test(blocked.message))throw blocked
          watcher.pause('请手动处理阻挡窗口，完成后点继续')
          await ready()
          continue
        }
        if(!changed(after))throw e
      }
    }
  }
}
process.on('message',async({type,id,input,scenario,enabled})=>{
  if(type==='stop')return close()
  if(type==='start'&&!unlock){
    try{
      unlock=guard(reason=>send({type:'stop',reason}))
      watcher=require('./takeover.cjs').watch(pauseChanged)
      const c=await import(pathToFileURL(path.resolve('node_modules/@trycua/cua-driver/dist/index.js')).href)
      driver=c.CuaDriver.create()
      full=scenario?.full===true
      minutes=[15,30].includes(scenario?.minutes)?scenario.minutes:5
      adminPolicy=full&&['ask','turn'].includes(scenario.admin)?scenario.admin:'off'
      visual=require('./vision.cjs').vision(c,driver,require(path.resolve('node_modules/pngjs')).PNG,send,
        w=>route(w,{action:'visual'}),(w,action,text,query)=>route(w,{action,text,query}),guardDispatch)
      send({type:'ready'})
    }catch{send({type:'failed',error:'无法启动窗口驱动或人工接管保护，请检查插件或其他电脑操作任务'})}
  }
  if(type==='pause')return watcher.pause('已手动暂停')
  if(type==='resume'){
    // Keep the native stop event set until the old operation has unwound.
    // A quick pause/continue must never let a pending dialog submit itself.
    if(watcher.paused&&busy&&!wake){
      resumeQueued=true
      return send({type:'status',message:'正在等待上一步退出，随后重新读取窗口'})
    }
    return watcher.resume()
  }
  if(type==='monitor')return watcher.arm(enabled===true)
  if(type!=='call')return
  if(busy)return send({type:'result',id,error:'请等待当前操作结束'})
  busy=true
  deadline(input.action==='watch_screen'?40000:25000)
  try{send({type:'result',id,result:await run(input)})}
  catch(e){send({type:'result',id,error:e.message,terminal:true})}
  finally{
    deadline(0)
    busy=false
    if(resumeQueued){resumeQueued=false;watcher.resume()}
  }
})
