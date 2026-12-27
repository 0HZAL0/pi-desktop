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
const {plan,waitForIdle,privateCandidates,resumeFileOpen}=require('./coordination.cjs')
let activity
function indicate(state){
  if(state===activity)return
  activity=state
  send({type:'activity',state})
}
async function quiet(){
  return waitForIdle({guard:guardDispatch,read:()=>native({action:'activity'}),
    waiting:()=>indicate('waiting')})
}
// A background action can still conflict with the user editing this very window.
async function prepare(state){
  guardDispatch()
  let waited=false
  if(state==='gesture'){
    if(!watcher.focused(selected.windowId)){
      await prepare('foreground')
      await route(selected,{action:'focus'})
    }
    return
  }
  if(state==='obstructed'){
    indicate('waiting')
    await delay(550)
    await prepare('foreground')
    return
  }
  if(state==='foreground'||state==='background'&&watcher.focused(selected.windowId)){
    waited=await quiet()
    if(waited)deadline()
    if(waited||state==='foreground'){
      const next=await probe()
      if(next.minimized||changed(next))throw Error('窗口绑定已变化')
    }
  }
  guardDispatch()
  indicate(state)
  return waited
}
const {nativeRequest}=require('./window-request.cjs')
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
$sources=foreach($file in 'Window.cs','Input.cs','DragFile.cs','DesktopState.cs','Activity.cs','Layout.cs','Browser.cs','Motion.cs'){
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
    if($r.action -eq 'activity'){
      $result=@{wait=[PiWindow]::IdleDelay()}
    }elseif($r.action -eq 'displays'){
      $result=[PiWindow]::Displays()
    }elseif($r.action -eq 'probe'){
      $result=[PiWindow]::Probe($r.handle,$r.pid)
      if($r.childPid){
        if([PiWindow]::Hosted($r.handle,$r.pid) -ne $r.childPid){throw '托管应用的进程已变化'}
        $result.birth += '/' + [PiWindow]::Birth($r.childPid)
        $result.childIntegrity=[PiWindow]::Integrity($r.childPid)
      }
    }elseif($r.action -eq 'privateChrome'){
      $result=@{incognito=[PiWindow]::ChromePrivate($r.handle,$r.pid)}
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
  if(reply.error&&reply.dispatched!==false)throw Error(reply.error)
  return reply
}

function deadline(ms=25000){
  clearTimeout(timeout)
  if(ms&&busy&&!watcher.paused)
    timeout=setTimeout(()=>send({type:'failed',error:'窗口响应超时，操作结果待核对'}),ms)
}
function pauseChanged(paused,reason,manual){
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
  send({type:'paused',paused,reason,manual})
}
async function ready(){
  if(resumeQueued){
    resumeQueued=false
    watcher.resume()
  }
  if(watcher.paused)await new Promise(resolve=>{wake=resolve})
}
function guardDispatch(){
  if(closed)throw Error('电脑操作已停止')
  lifetime.signal.throwIfAborted()
  if(watcher.paused||refresh)throw Error('已暂停，需要重新观察')
}
async function visibleWindows(){
  const {windows}=await driver.listWindows({onScreenOnly:!full})
  return windows.filter(w=>w.pid&&w.pid!==process.ppid&&w.title&&!w.kind&&w.onCurrentSpace!==false&&
    (w.isOnScreen&&!w.minimized||full&&(w.minimized||
      w.onCurrentSpace===true&&w.bounds?.width>0&&w.bounds?.height>0&&watcher.visible(w.windowId))))
}
async function list(privateChrome=false,privateTarget){
  selected=root=scope=undefined
  visual.invalidate()
  if(adminPolicy!=='turn'){
    for(const bridge of bridges.values())bridge.close()
    bridges.clear()
  }
  // Full access may include a covered window on the current desktop.
  // Never treat a hidden window from a different desktop as a candidate.
  rows=await visibleWindows()
  const result=rows.map(({appName:app,pid,title,windowId,minimized},index)=>({app,pid,title,index,handle:String(windowId),minimized:!!minimized}))
  if(full&&privateChrome){
    const chrome=result.filter(w=>/^chrome(\.exe)?$/i.test(w.app))
    for(const w of privateCandidates(chrome,privateTarget)){
      w.incognito=(await native({action:'privateChrome',pid:w.pid,handle:w.handle})).incognito
    }
  }
  for(const w of result){
    if(w.app?.toLowerCase()!=='applicationframehost.exe')continue
    const child=await native({action:'hosted',pid:w.pid,handle:w.handle})
    if(child.childPid){
      rows[w.index]={...rows[w.index],childPid:child.childPid}
      Object.assign(w,child)
    }
  }
  for(const w of result)w.foreground=watcher.focused(rows[w.index].windowId)
  return result
}
async function probe(){
  const state=await native({action:'probe',handle:String(root.windowId),pid:root.pid,childPid:root.childPid})
  if(root.childPid){
    admin.checkHosted(state,root.childIntegrity)
    root.childIntegrity=state.childIntegrity
  }
  const needsHelper=admin.needsHelper(state,full,adminPolicy,root.childPid)
  if(root.birth&&(root.birth!==state.birth||root.integrity!==state.integrity))
    throw Error('应用进程或权限已改变，停止当前授权')
  if(!root.birth&&root.title!==state.parentTitle)throw Error('选窗期间标题已改变，请重新核对目标')
  root.birth=state.birth
  root.integrity=state.integrity
  root.elevated=needsHelper
  return state
}
async function authorize(){
  if(!root.elevated)return
  await ready()
  const key=[root.pid,root.windowId,root.birth].join('/')
  if(!bridges.has(key)){
    deadline(120000)
    send({type:'status',message:root.integrity===admin.tokenAccessDenied?'Windows 拒绝读取窗口权限，需授权管理员辅助程序核实。请核对应用路径':
      '检测到管理员窗口，请在 Windows 中确认授权并核对应用路径'})
    indicate('assist')
    try{bridges.set(key,await admin.connect(root,watcher.name,lifetime.signal,minutes))}
    catch(e){throw Object.assign(e,{denied:true})}
    finally{deadline();indicate('observe')}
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
  const args=nativeRequest(w,input,scope.popup)
  const tracking=input.action==='motion'&&!input.text.startsWith('0,')||input.action==='drop_file'||input.action==='pointerInput'
  const stopTracking=tracking?watcher.track(point=>send({type:'pointer',point})):null
  try{
    const result=w.elevated?w.bridge.call(args):native(args)
    if(input.action==='motion')pendingMotion=result
    return await result
  }finally{stopTracking?.();pendingMotion=undefined}
}
function describe(state){
  if(state.updatedTitle!==undefined){
    scope.title=selected.title=state.updatedTitle
    if(!scope.popup)scope.parentTitle=scope.title
    state={...state.view,updatedTitle:state.updatedTitle}
  }
  if(state.point&&activity==='background')send({type:'pointer',point:state.point})
  delete state.point
  for(const item of state.items||[]){
    if(item.role!=='CheckBox'||!['On','Off','Indeterminate'].includes(item.state))continue
    item.checked=item.state==='Indeterminate'?null:item.state==='On'
    item.stateLabel=item.checked===null?'不确定':item.checked?'已勾选（开）':'未勾选（关）'
  }
  return {...state,privilege:root.elevated?'administrator':'standard',popup:scope.popup,
    activeTitle:scope.title,rootTitle:scope.parentTitle}
}
function changed(next){
  if(next.handle!==scope.handle)return next.popup?'popup':'returned'
  if(next.title!==scope.title||next.parentTitle!==scope.parentTitle)return 'title'
}
async function rebind(next,transition,dispatched=false){
  indicate('observe')
  visual.invalidate()
  target(next)
  refresh=false
  const state=await route(selected,{action:'bind'})
  guardDispatch()
  return describe({...state,transition,uncertain:dispatched===null,dispatched})
}
async function dispatch(input){
  const gesture=motion.gestures.includes(input.action)
  const observe=motion.observations.includes(input.action)
  if(gesture||observe){
    if(scope.popup)return {items:[],error:'请先处理弹窗，持续操作只允许在主窗口使用',dispatched:false}
    guardDispatch()
    if(gesture)return visual.gesture(selected,input)
    if(input.action==='screen_probe'){
      const surface=await route(selected,{action:'surface'})
      return {...await visual.watch(selected,input),surface}
    }
    return visual.watch(selected,input)
  }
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
  indicate('observe')
  if(input.action==='launch_ready'){
    if(refresh){refresh=false;return {ready:false}}
    try{
      await quiet()
      indicate('foreground')
      return {ready:true}
    }catch(e){
      if(!e.occupied&&!watcher.paused&&!refresh)throw e
      if(e.occupied)watcher.pause('请在方便启动应用时点继续')
      await ready()
      return {ready:false}
    }
  }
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
    indicate(plan(input))
    const result=await managed.run(input)
    if(refresh||closed){
      await ready()
      refresh=false
      managed.invalidate()
      return {error:'用户已接管，请重新观察，不要重放',uncertain:!!result.dispatched,items:[]}
    }
    return result
  }
  if(input.action==='siblings'){
    // Host-only observation. Unlike list(), keep the binding, refs and admin grants intact.
    if(!root||scope?.popup||root.elevated||!web.browser(root.appName)||refresh)return []
    return (await visibleWindows()).filter(w=>w.pid===root.pid&&w.appName===root.appName)
      .map(w=>({handle:String(w.windowId),foreground:watcher.focused(w.windowId),title:w.title}))
  }
  if(input.action==='list'){managed?.invalidate();return list(input.privateChrome,input.privateTarget)}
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
    refresh=false
  }
  if(!root)throw Error('没有已授权窗口')
  let attempted=false
  const write=plan(input)!=='observe'
  let retryRead=false,deferred=false
  for(let attempt=0;attempt<3;attempt++){
    const start=epoch
    try{
      indicate('observe')
      let next=await probe()
      if(next.minimized&&(refresh||attempt||input.action!=='restore'&&input.action!=='window')){
        visual.invalidate()
        refresh=false
        if(!scope){await authorize();target(next)}
        return describe({items:[],transition:'minimized',uncertain:attempted&&write,dispatched:attempted&&write?null:false})
      }
      if(!scope){
        await authorize()
        target(next)
      }
      const transition=refresh?'resumed':changed(next)
      if(transition||attempt&&!retryRead&&!deferred)return await rebind(next,transition||'refreshed',attempted&&write?null:false)
      retryRead=false
      let mode=plan(input,selected.elevated)
      if(full&&!scope.popup&&!selected.elevated&&input.action==='hotkey'&&input.text==='17+65')
        mode='background'
      if(write&&(deferred||mode==='foreground'||watcher.focused(selected.windowId))){
        // Await in this tool call, before consuming a ref, acquiring focus or
        // sending any input. Never retry a dispatched write from this block.
        const waited=await quiet()
        if(waited){
          deadline()
          indicate('observe')
          next=await probe()
          if(changed(next)||next.minimized&&input.action!=='restore'&&input.action!=='window'){
            if(next.minimized)return describe({transition:'minimized',items:[],dispatched:false})
            return await rebind(next,changed(next))
          }
        }
      }
      guardDispatch()
      indicate(mode)
      // Acquiring focus is a preflight, not a file operation. No Ctrl+O has
      // been sent at this point. Only resume a named, non-elevated open after
      // the user returns this exact unchanged window to the foreground.
      if(input.action==='open_file'&&input.text&&!scope.popup&&!selected.elevated&&!watcher.focused(selected.windowId)){
        try{await route(selected,{action:'focus'})}
        catch(error){
          if(!/未能将目标窗口切到前台/.test(error.message)||watcher.paused||refresh)throw error
          watcher.pause('请将目标窗口置于前台，点击继续后将打开指定文件')
          await ready()
          if(!refresh)throw error
          const blocked=await resumeFileOpen({...scope},{
            probe,quiet,focused:()=>watcher.focused(selected.windowId),
            bind:next=>rebind(next,'resumed',false)
          })
          if(blocked?.transition==='minimized'){
            visual.invalidate()
            refresh=false
            return describe({items:[],transition:'minimized',uncertain:false,dispatched:false})
          }
          if(blocked)return await rebind(blocked.next,blocked.transition,false)
          guardDispatch()
          indicate(mode)
        }
      }
      attempted=true
      let state
      if(mode==='background'&&input.action==='hotkey'){
        visual.invalidate()
        state=await route(selected,{action:'select_editor_text'})
        if(state.unsupported){
          attempted=false
          await prepare('foreground')
          attempted=true
          state=undefined
        }
      }
      state??=await dispatch(input)
      guardDispatch()
      if(state.deferred&&state.dispatched===false){
        attempted=false
        if(deferred||attempt>0)return await rebind(await probe(),'refreshed')
        deferred=true
        continue
      }
      const result=describe(state)
      indicate('observe')
      // Some apps open an owned dialog without disabling the owner.
      if(write&&input.action!=='drop_file'){
        const after=await probe()
        const change=changed(after)
        // A new title or owned dialog invalidates refs, not the driver's receipt.
        if(change){
          const receipt=result.uncertain||result.error&&result.dispatched!==false?null:result.dispatched??null
          return await rebind(after,change,receipt)
        }
      }
      return result
    }catch(e){
      deferred=false
      if(attempt===2||e.denied||closed||/未能确认释放/.test(e.message))throw e
      if(watcher.paused||start!==epoch){
        await ready()
        continue
      }
      if(e.occupied){
        watcher.pause('请在方便让出键鼠时点继续')
        await ready()
        continue
      }
      if(!write&&e.captureFailed&&attempt===0){
        visual.invalidate()
        retryRead=true
        await delay(250)
        continue
      }
      // If input may have started, recover by reading only. A foreground
      // change never authorizes a second press, click, paste or submit.
      if(scope&&/用户正在使用键鼠|鼠标正在使用|目标按键已被占用|鼠标未到达起点|持续操作目标失焦|持续操作期间目标窗口|鼠标路径离开目标|未能将目标窗口切到前台|鼠标路径被其他窗口遮挡|焦点不在|焦点变化|焦点已离开|输入后焦点|焦点未落在|遮挡|同时露出/.test(e.message)){
        indicate('waiting')
        await delay(350)
        try{await quiet()}catch(waitError){
          if(waitError.occupied)watcher.pause('请在方便让出键鼠时点继续')
          else if(!watcher.paused&&!refresh)throw waitError
          await ready()
        }
        if(!refresh&&(/同时露出|仍被遮挡/.test(e.message)||
            /未能将目标窗口切到前台|遮挡/.test(e.message)&&!watcher.focused(selected.windowId))){
          watcher.pause('请露出目标窗口和操作区域，完成后点继续')
          await ready()
        }
        continue
      }
      if(write&&attempted&&(e.captureFailed||/驱动未确认操作结果|编辑器未确认全选结果/.test(e.message)))continue
      if(/敏感窗口|其他进程的对话框|安全桌面|可操作的用户桌面/.test(e.message)){
        watcher.pause('请处理弹窗，完成后点继续')
        await ready()
        continue
      }
      // Only retry a read. Never replay input, even after a successful rebind.
      if(!scope||/授权|权限|辅助进程|未确认完整输入/.test(e.message))throw e
      if(/控件或内容已变化|引用已过期/.test(e.message))attempted=false
      await delay(180*(attempt+1))
      if(!refresh&&!/控件或内容已变化|引用已过期|ElementNotAvailable|窗口绑定已变化|窗口已关闭、被对话框阻挡/.test(e.message)){
        let after
        try{after=await probe()}
        catch(blocked){
          if(!watcher.paused&&!/其他进程的对话框|安全桌面|可操作的用户桌面/.test(blocked.message))throw blocked
          watcher.pause('请处理弹窗，完成后点继续')
          await ready()
          continue
        }
        if(!changed(after))throw e
      }
    }
  }
}
process.on('message',async({type,id,input,scenario,reason})=>{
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
        (w,point,query)=>route(w,{action:'visual',query}),route,guardDispatch,prepare)
      send({type:'ready'})
    }catch{send({type:'failed',error:'无法启动窗口驱动或人工接管保护，请检查插件或其他电脑操作任务'})}
  }
  if(type==='pause')return watcher.pause(reason||'已手动暂停',!reason)
  if(type==='resume'){
    // Keep the native stop event set until the old operation has unwound.
    // A quick pause/continue must never let a pending dialog submit itself.
    if(watcher.paused&&busy&&!wake){
      resumeQueued=true
      return send({type:'status',message:'正在等待上一步退出，随后重新读取窗口'})
    }
    return watcher.resume()
  }
  if(type!=='call')return
  if(busy)return send({type:'result',id,error:'请等待当前操作结束'})
  busy=true
  deadline(input.action==='watch_screen'?40000:25000)
  try{send({type:'result',id,result:await run(input)})}
  catch(e){send({type:'result',id,error:e.message,terminal:true})}
  finally{
    deadline(0)
    // The chat session knows when OCR, a batch or a local wait is finished.
    activity=undefined
    busy=false
    if(resumeQueued){resumeQueued=false;watcher.resume()}
  }
})
