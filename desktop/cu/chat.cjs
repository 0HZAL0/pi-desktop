const {choose}=require('./choose.cjs')
const {showIndicator}=require('./indicator.cjs')
const {documentScope,resolveWindow,fileExt,withoutSource,names,normalize,contains}=require('./window-match.cjs')
const launch=require('./launch.cjs')
const apps=require('./apps.cjs')
const visual=require('./vision.cjs')
const motion=require('./motion.cjs')
const perception=require('./perception.cjs')
const browser=require('./web.cjs')
const input=require('./input.cjs')
const sequence=require('./sequence.cjs')
const access=require('./access.cjs')
const fs=require('node:fs')
const clean=s=>String(s??'').replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,180)
const labels={click:'激活控件',fill:'替换控件的全部文字',scroll:'滚动'}
const levels=['read','ask','turn','full']
function policy(level){
  return levels.includes(level)?level:'ask'
}
function createSession({win,valid,model,reviewImage,helperLabel,open,execPath,begin,end,level='ask',admin='off',preferences={},animations=true,previous,logGrant=()=>{},vision,describeImage,panel,status=()=>{},memory={},instruction=''},
  {pick=choose,start=require('./host.cjs').startWorker,show=showIndicator,locate=launch.locate,registry=apps,recognize,
    confirm=options=>require('electron').dialog.showMessageBox(win,options)}={}){
  const baseLevel=level,prefs=access.preferences(preferences)
  let rule='inherit',exe
  function audit(action,file){
    logGrant({app:clean(selected.app),rule:action},file)
  }
  const settings=perception.preference(vision)
  let reading,webView
  let job,task,hide,selected,view,busy=false,stopped=false
  let pauseReason='',pauseToken,batchStep,pauseCount=0,state='observe',framesSinceFull=0
  const {tracker,writes}=require('./progress.cjs')
  const track=tracker(previous)
  let reviewWindow,assistance=false
  function progress(){
    if(!stopped&&hide)controls?.progress?.({app:clean(selected?.app),activity:state,batchStep,paused:!!waiting,pauseReason,pauseToken})
  }
  function activity(value){
    state=value
    hide?.target?.(clean(selected?.app))
    hide?.activity?.(value)
    progress()
  }
  async function indicate(){
    if(hide)return
    hide=await show({owner:win,job,model:clean(model.id),observe:level==='read',border:prefs.border,pointerEnabled:prefs.pointer,animations})
    check()
    activity('observe')
    hide.paused?.(!!waiting)
    progress()
  }
  const recipient=clean(model.id)+' · '+clean(model.group||model.provider)
  let granted=false,followed
  // Avoid retaining raw typed text and clipboard signatures for long tasks.
  // Only uncertain receipts survive ordinary progress. A transport interruption
  // additionally guards recent history until a distinct action succeeds.
  const dispatchedKeys=new Set(),unresolved=new Map()
  let pendingKey
  function uncertain(action,target=selected){
    if(!currentKey)return
    pendingKey=currentKey
    unresolved.set(currentKey,{action,reviewable:false,handle:target?.handle,pid:target?.pid})
  }
  let interrupted=false,currentKey,reviewClick,reviewed
  const addressNavigation=new Map()
  async function blocked(signature){
    const key=digest(signature)
    if(key===reviewClick||interrupted&&dispatchedKeys.has(key))return true
    const receipt=unresolved.get(key)
    if(!receipt)return false
    // A fresh ref alone proves nothing. Require separate progress and explicit verification.
    if(addressNavigation.has(key)||!selected||!receipt.reviewable||receipt.handle!==selected.handle||receipt.pid!==selected.pid)return true
    const {response}=await promptUser(()=>confirm({title:'电脑操作',type:'question',
      message:'已核对上次结果，允许再次执行相同操作？',
      detail:clean(selected.app)+' · '+clean(activeTitle||selected.title)+' · '+receipt.action+'\n上次结果不明，请先核实，避免重复提交。',
      buttons:['取消','已核对，允许一次'],defaultId:0,cancelId:0,signal:job.signal}))
    check()
    if(response!==1||waiting||afterPause)return true
    unresolved.delete(key)
    return false
  }
  function duplicate(reason){
    return Object.assign(Error(reason+'。未派发，请用 observe 或 screenshot 核实结果，勿直接重放'),{duplicate:true})
  }
  const digest=s=>require('node:crypto').createHash('sha256').update(s).digest('base64')
  const sent={has:s=>dispatchedKeys.has(digest(s)),add:s=>{
    currentKey=digest(s)
    dispatchedKeys.delete(currentKey)
    dispatchedKeys.add(currentKey)
    if(dispatchedKeys.size>128)dispatchedKeys.delete(dispatchedKeys.values().next().value)
  },delete:s=>dispatchedKeys.delete(digest(s))}
  const launched=new Set()
  const displays=new Set()
  let frame,captures=0,inventory,dragSource,clipboard
  let controls,waiting,release,afterPause=false,activeTitle,privilege
  function onPause(paused,reason,manual=false){
    if(stopped||paused===!!waiting)return
    pauseReason=paused?reason:''
    pauseToken=paused?require('node:crypto').randomUUID():undefined
    if(paused){
      revokeVision()
      addressNavigation.clear()
      followed=reviewWindow=undefined
      assistance=false
      granted=false
      reading?.abort()
      webView=undefined
      pauseCount++
      displays.clear()
      afterPause=true
      waiting??=new Promise(resolve=>{release=resolve})
    }else{
      release?.()
      waiting=release=undefined
    }
    activity(paused?(manual?'paused':'assist'):'observe')
    hide?.paused?.(paused)
    controls?.(paused,paused?reason:'',manual)
    progress()
    status(paused?'电脑操作已暂停。'+reason+'。':'已继续，将重新核对窗口')
  }
  function resumePause(token){
    if(stopped||!waiting||!token||token!==pauseToken)return
    pauseToken=undefined
    task.resume()
  }
  async function untilResumed(){
    while(waiting)await waiting
    check()
  }
  async function promptUser(showDialog){
    await untilResumed()
    activity('assist')
    try{return await showDialog()}finally{if(!waiting)activity('observe')}
  }
  const dragIntent=/(?:拖动|拖放|拖拽|拖入|拖到|拖进|拖至|拖给|拖往|\bdrag\b|\bdrop\b)/i.test(instruction)&&
    !/(?:不要|禁止|不许|别)[^，。；！？、\r\n]{0,16}拖|(?:don't|do not|never) (?:drag|drop)/i.test(instruction)
  function stop(keep=false){
    if(stopped)return
    if(keep!==true)delete memory.window
    stopped=true
    release?.()
    waiting=release=undefined
    dragSource=clipboard=undefined
    job?.abort()
    hide?.()
    if(job){
      const closing=task?.close()
      end(job)
      closing?.catch(()=>{})
    }
  }
  function check(){
    if(stopped||!valid()||job?.signal.aborted||task?.signal.aborted){
      stop()
      throw Error('本轮电脑操作已停止，请勿重试')
    }
  }
  let visualGrant,visionEpoch=0
  function revokeVision(){visualGrant=null;visionEpoch++;frame=null;reading?.abort()}
  async function present(result,via,question,web=false){
    let {image,...shot}=result
    const context=web?{browser:'managed'}:{app:selected.app,window:activeTitle??selected.title}
    if(!image&&!shot.delta?.unchanged)throw Error('未获得目标截图')
    captures++
    if(!web)framesSinceFull=shot.delta?framesSinceFull+1:0
    if(image&&via!=='ocr'&&reviewImage){
      const label=via==='helper'?helperLabel:recipient
      if(!label)throw Error('无法确认截图接收模型')
      const key=JSON.stringify([via,label,context,shot.region,shot.width,shot.height,shot.origin])
      if(web||visualGrant?.target!==selected||visualGrant.key!==key){
        visualGrant=null
        const epoch=visionEpoch
        const decision=await promptUser(()=>reviewImage(job.signal,{image,repeat:!web&&!shot.delta,
          label:'发送至 '+label+' · '+clean(web?shot.origin:context.window)}))
        check()
        if(waiting||epoch!==visionEpoch||!decision){frame=null;throw Error('截图未发送，请先征得用户同意')}
        image=decision.image
        if(!web&&!shot.delta&&decision.repeat)visualGrant={target:selected,key}
      }
    }
    const metadata={...context,...shot,via}
    if(via==='image'){
      if(!web)frame=metadata
      if(shot.delta)metadata.hint=[shot.hint,shot.delta.unchanged?'画面未变化，沿用上图，使用新 ref。':
        '图片是差异区域，原图像素坐标为局部坐标加 delta.x、delta.y。使用新 ref，无法确认时请求 fullFrame。'].filter(Boolean).join(' ')
      const text=JSON.stringify(metadata)
      return image?{text,image}:text
    }
    reading=new AbortController()
    const signal=AbortSignal.any([job.signal,reading.signal])
    try{
      activity('observe')
      status(via==='ocr'?'正在本机识别窗口文字':'辅助视觉模型正在读取截图')
      const info=via==='ocr'?await perception.localWords(image,shot,signal,recognize):
        await describeImage({image,shot,question,signal})
      signal.throwIfAborted()
      check()
      if(!web)frame=metadata
      return JSON.stringify({...metadata,...info,hint:[shot.hint,info.hint].filter(Boolean).join(' ')})
    }catch{
      check()
      frame=undefined
      return JSON.stringify({...context,dispatched:!!shot.dispatched,
        observation:shot.observation,surface:shot.surface,released:shot.released,elapsedMs:shot.elapsedMs,
        error:signal.aborted?'接管期间已丢弃视觉结果':via==='ocr'?'本机 OCR 不可用，请检查 Windows 语言包或使用控件观察':'视觉辅助请求失败，请检查已授权的模型与接口',
        hint:shot.dispatched?'上一步已派发，禁止重放，请重新观察。':'未向主模型发送图片。'})
    }finally{reading=undefined}
  }
  async function call(input){
    await untilResumed()
    if(writes.has(input.action))reviewWindow=undefined
    track.start(input.action)
    const result=await task.run({...input,target:'window'})
    check()
    if(result.uncertain){
      uncertain(input.action)
      const rebound=['title','popup','returned','refreshed'].includes(result.transition)
      if(level==='full'&&!afterPause&&!result.error&&(rebound||!result.transition&&result.dispatched===true)&&
        ['hotkey','click','click_at','double_click_at','right_click_at'].includes(input.action))reviewWindow=selected
    }
    if(result.transition)throw Object.assign(Error('需要重新观察'),{refresh:result})
    if(!['list','displays'].includes(input.action)&&selected){
      if(result.rootTitle!==undefined)selected.title=result.rootTitle
      else if(!result.popup&&result.updatedTitle!==undefined)selected.title=result.updatedTitle
      activeTitle=result.activeTitle??result.updatedTitle??selected.title
      privilege=result.privilege
    }
    return result
  }
  async function initialize(){
    if(!job){
      job=begin()
      job.signal.addEventListener('abort',stop,{once:true})
      const dir=await open()
      check()
      task=await start({dir,execPath,scenario:{live:true,full:level==='full',admin:level==='full'?admin:'off',minutes:30},mode:'confirm',signal:job.signal,
        onPointer:point=>{if(!waiting){controls?.target?.(point);hide?.pointer(point)}},onStop:stop,onPause,onStatus:status,
        onActivity:state=>{if(!waiting)activity(state)}})
      check()
      if(panel)controls=await panel({signal:job.signal,resume:()=>resumePause(pauseToken),stop})
      check()
      await indicate()
    }
  }
  async function lookup(query,startOnly=false){
    inventory??=await registry.discover(job.signal)
    check()
    return registry.search(startOnly?inventory.filter(a=>a.startMenu):inventory,instruction,query).filter(registry.eligible)
  }
  // A search term or a prohibition is not consent to inspect a private window.
  const modeText=normalize(instruction)
  const privateMode=/隐身|无痕|隐私(?:窗口|模式)|\b(?:incognito|inprivate|private (?:window|browsing))\b/
  const mentionsPrivate=privateMode.test(modeText)
  const uncertainMode=/勿|禁|停用|避免|别|不|无需|非\s*(?:无痕|隐身)|普通|常规|正常模式|访客|是否|如果|或|还是|[?？]|\b(?:no|not|never|without|avoid|disable|stop|normal|regular|guest|if|or)\b|n['’]t\b/
  // Match the whole request prefix. A suffix match on 用 also accepts 停用、禁用.
  const useMode=/^(?:请\s*|请帮我\s*|帮我\s*|please\s+)?(?:然后|再)?(?:使用|用|打开|开启|启用|切换到|新建|新开|进入|在|use\b|open\b|launch\b|switch to\b)\s*(?:一个|\b(?:a|an|the)\b)?\s*(?:新的?|已有的?|当前的?|\bnew\b)?\s*(?:(?:google chrome|chrome|谷歌浏览器|浏览器|edge|firefox|火狐)\s*(?:的|中|in)?)?$/
  function requestsPrivateMode(text){
    if(uncertainMode.test(text)||/取消|撤回|撤销|算了|改用|改成|改为|关闭|放弃|停止|退出|默认窗口|[吗么呢]|如何|怎么|什么|能否|可否|为何|有何|\b(?:cancel|instead|undo|forget|revoke|close|why|what|how|safe)\b/.test(text))return false
    // Require one affirmative mode request and only explicit browser commands
    // around it. Unrecognized follow-ups must not inherit earlier consent.
    let found=false
    for(const part of text.split(/[,。;!]/).map(s=>s.trim()).filter(Boolean)){
      const match=privateMode.exec(part)
      if(!match){
        if(!/^(?:请|然后|再)?(?:打开|访问|搜索|查找|点开|点击|直接控制|进入|浏览|新建|open\b|search\b|visit\b|click\b).+/.test(part))return false
        continue
      }
      if(found)return false
      const before=part.slice(0,match.index).trim()
      const after=part.slice(match.index+match[0].length).trim()
      // Apply the same query check to shorthand and explicit mode requests.
      const shorthand=/^(?:(?:请\s*)?(?:帮我\s*)?(?:通过|以)\s*)?(?:google chrome|chrome|谷歌浏览器)\s*的?$/.test(before)
      if(!shorthand&&!useMode.test(before))return false
      const search=/^(?:浏览(?:模式|窗口)?|模式|窗口|标签页)\s*[里中]?\s*(?:请\s*)?(?:帮我\s*)?(?:搜索|搜|查询|查(?!看|找))\s*(?:一下|一查|一搜)?(.*)$/.exec(after)
      if(search){
        const query=search[1].trim()
        if(!/[\p{L}\p{N}]/u.test(query)||/为例|举例|示例|的(?:风险|方法|步骤|教程|原理)|安全吗|可行性|会留下|会保存|能保护|有风险/.test(query))return false
        found=true
        continue
      }
      if(shorthand)return false
      if(!/^(?:式)?(?:模式|窗口|浏览|标签页|mode\b|window\b)?\s*(?:(?:并|然后)?(?:打开|搜索|访问|查找|进入|新建).+|in (?:google )?chrome|(?:to |and )(?:open|search|visit) .+)?\.?$/.test(after))return false
      found=true
    }
    return found
  }
  const privateIntent=mentionsPrivate&&requestsPrivateMode(modeText)
  // Only follow windows created by a user-requested browser shortcut. The
  // renderer/model cannot supply a process, handle, foreground bit or title.
  function opening(keys){
    if(!browser.browser(selected.app)||view?.popup||privilege==='administrator'||fileExt.test(instruction)||
       !resolveWindow([selected],instruction,selected.app.replace(/\.exe$/i,'')).window)return false
    if(keys==='ctrl+n')return /新(?:建|开|的)?(?:一个)?窗口|new window/i.test(instruction)&&!privateIntent
    return privateIntent&&keys===(/^firefox/i.test(selected.app)?'ctrl+shift+p':'ctrl+shift+n')
  }
  async function browserKey(value,keys){
    const source=selected,epoch=pauseCount
    const siblings=()=>task.run({target:'window',action:'siblings'})
    const before=await siblings()
    check()
    if(afterPause||epoch!==pauseCount)return {items:[],dispatched:false,error:'已暂停，请重新观察窗口'}
    let result
    try{result=await call({action:'hotkey',text:value})}
    catch(e){
      if(!e.refresh)throw e
      result=e.refresh
    }
    if(Array.isArray(before)&&before.some(w=>w.handle===source.handle)&&!result.error&&
       result.dispatched!==false&&!result.popup&&(!result.transition||['refreshed','title'].includes(result.transition))){
      for(const ms of [0,120,260,480,700]){
        if(ms)await require('node:timers/promises').setTimeout(ms,null,{signal:job.signal})
        check()
        if(afterPause||epoch!==pauseCount)break
        const rows=await siblings()
        check()
        if(afterPause||epoch!==pauseCount||!rows.some(w=>w.handle===source.handle))break
        const added=rows.filter(w=>!before.some(prev=>prev.handle===w.handle))
        if(added.length>1)break
        if(!added[0]?.foreground)continue
        const next=await select(source.app.replace(/\.exe$/i,''),true,false,{...source,...added[0],epoch})
        if(!selected||next.error){
          uncertain('hotkey',source)
          return {...next,uncertain:true,dispatched:null}
        }
        unresolved.delete(currentKey)
        followed=selected
        reviewWindow=undefined
        return {...next,transition:'new_window',dispatched:true,uncertain:false,
          hint:'已绑定同一浏览器新开的窗口。请核对窗口模式和内容，使用新引用，不要再次发送开窗快捷键。'}
      }
    }
    if(result.transition)throw Object.assign(Error('需要重新观察'),{refresh:result})
    return result
  }
  async function select(query,fresh,requirePrevious=false,created){
    reviewWindow=undefined
    level=baseLevel
    granted=false
    rule='inherit'
    exe=undefined
    await initialize()
    webView=undefined
    visualGrant=null
    selected=view=frame=activeTitle=privilege=undefined
    const privateChrome=level==='full'&&privateIntent&&access.ruleFor(prefs.apps,'chrome.exe')==='inherit'&&!fileExt.test(instruction)&&
      names('chrome').some(name=>contains(normalize(instruction),name))&&(!query||names('chrome').includes(normalize(query)))
    const preferred=created||followed
    const windows=await call(privateChrome?{action:'list',privateChrome:true,
      privateTarget:preferred&&{pid:preferred.pid,handle:preferred.handle}}:{action:'list'})
    const prev=memory.window
    const hint=normalize(query)
    const matches=!hint||prev&&[normalize(prev.app),normalize(prev.title),...names(prev.app)].includes(hint)
    const same=!fresh&&matches&&prev?.handle&&windows.find(w=>w.handle===prev.handle&&w.pid===prev.pid&&
      w.childPid===prev.childPid&&w.app===prev.app&&w.title===prev.title)
    // New files in an explicit open/save request are not current window captions.
    let scope=!dragIntent&&/(?:打开|另存|open|save as)/i.test(instruction)?instruction.replace(/[a-z]:[\\/][^"“”\r\n，。；]*?\.(?:txt|md|csv|tsv|log|json|rtf|docx|xlsx|pptx|pdf|png|bmp|jpe?g|webp|odt|ods|odp)\b/gi,' '):instruction
    if(dragSource)scope=withoutSource(scope,dragSource.file)
    else if(clipboard&&fresh&&query.trim()){
      const doc=clipboard.title.split(/\s+[-–—|]\s+/)[0].replace(/^\*/,'').trim()
      if(fileExt.test(doc))scope=withoutSource(scope,doc)
    }
    if(!dragIntent&&!clipboard)scope=documentScope(scope,query)
    const match=level==='full'?resolveWindow(windows,scope,query,{dragSourceWindow:dragIntent&&!dragSource}):{}
    const needsDocument=fileExt.test(scope)
    let choice=match.titleOnly?undefined:match.window||(!match.choose&&!needsDocument&&same)
    let needsPicker=false
    if(privateChrome&&!created){
      const chrome=windows.filter(w=>/^chrome(\.exe)?$/i.test(w.app))
      const otherNamed=!hint&&windows.some(w=>w.app&&!/^chrome(\.exe)?$/i.test(w.app)&&
        names(w.app).some(n=>contains(normalize(scope),n)))
      const privateRows=chrome.filter(w=>w.incognito===true)
      // A page title cannot establish privacy mode. A sole verified normal
      // window can still be used to open a new incognito window.
      const known=chrome.every(w=>typeof w.incognito==='boolean')
      if(!otherNamed&&known&&privateRows.length===1)choice=privateRows[0]
      else if(chrome.length&&(otherNamed||!known||chrome.length>1)){
        needsPicker=true
        choice=undefined
      }
    }
    if(requirePrevious&&(!same||choice!==same||match.window!==same))throw Error('未能唯一核实上轮目标，未发送输入，请重新选择窗口')
    // A newly created target must pass every check again, even when the original closed.
    if(created)choice=undefined
    const target=created||followed
    if(target&&level==='full'&&!needsDocument&&!requirePrevious&&(!fresh||created)&&
       (!hint||names(target.app).includes(hint))&&resolveWindow([target],scope,query).window){
      const verified=windows.find(w=>w.pid===target.pid&&w.app===target.app&&w.handle===target.handle&&
        w.title===target.title&&!w.minimized&&(!created||w.foreground&&pauseCount===created.epoch&&!afterPause))
      if(verified&&(!privateChrome||verified.incognito===true))choice=verified
      else followed=undefined
    }
    if(created&&!choice){
      delete memory.window
      return {items:[],error:'新窗口状态已变化，请重新 select 核对，禁止重复开窗'}
    }
    let key=!choice&&!needsPicker&&!needsDocument&&level==='full'&&launch.requested(scope,query,windows)
    if(!choice&&!needsPicker&&!needsDocument&&level==='full'&&(!key||!launch.compatibilityPath(key))&&instruction.trim()){
      const results=await lookup(query)
      if(results.length===1&&apps.explicit(results[0],instruction,query)){
        const item=results[0]
        const running=apps.candidates(item,windows)
        if(running.length){
          key=undefined
          const verified=await registry.verified(item,running,job.signal)
          choice=apps.mainWindow(item,verified)
        }else if(!match.titleOnly&&launch.permitted(scope,query))key=item
      }else if(results.length===1){
        key=undefined
        if(!windows.length)return {items:[],error:'只有部分名称匹配，请让用户明确应用全名',apps:[results[0].name]}
      }else if(results.length>1){
        return {items:[],error:'存在多个安装项，请让用户明确目标',apps:results.slice(0,6).map(a=>a.name)}
      }else if(match.titleOnly)choice=match.window
    }
    if(key){
      const file=typeof key==='string'?launch.compatibilityPath(key):key.exe
      const launchRule=access.ruleFor(prefs.apps,file||key.app||key,file)
      if(['deny','read'].includes(launchRule))throw Error('应用规则禁止启动此程序')
      if(launchRule==='ask'){
        const {response}=await promptUser(()=>confirm({title:'电脑操作',message:'允许启动此应用？',detail:file,
          buttons:['取消','允许一次'],defaultId:0,cancelId:0,signal:job.signal}))
        check()
        if(response!==1)throw Error('用户拒绝启动应用')
      }
      // A pending launch must not let a subsequent observe reuse the old app.
      delete memory.window
      const id=typeof key==='string'?key:key.exe.toLowerCase()
      const pending={items:[],error:'本轮已尝试启动该应用，暂未定位到唯一窗口',
        hint:'稍后用 switch 和同一应用名重新查找窗口，本轮不会重复启动。'}
      if(launched.has(id))return {...pending,launched:false,dispatched:false}
      await indicate()
      check()
      await untilResumed()
      if(task.beforeLaunch&&!(await task.beforeLaunch()).ready)
        return {items:[],error:'接管期间取消了启动，请重新核对目标',dispatched:false}
      check()
      if(waiting||afterPause)return {items:[],error:'请先核对目标，尚未启动',dispatched:false}
      launched.add(id)
      activity('foreground')
      choice=await locate(key,job.signal,()=>call({action:'list'}))
      check()
      if(!choice)return {...pending,launched:true,dispatched:true}
    }
    // Also guard the ordinary single-window, remembered and app-launch paths.
    if(mentionsPrivate&&!privateIntent&&browser.browser(choice?.app||''))choice=undefined
    // A page-title query cannot bypass the Chrome mode check above.
    if(privateIntent&&!privateChrome&&/^chrome(\.exe)?$/i.test(choice?.app))choice=undefined
    if(!choice){
      if(!windows.length)throw Error('没有可用窗口，请先打开目标软件')
      choice=await promptUser(()=>pick(win,job.signal,{windows,model:recipient,query,level}))
    }
    check()
    if(!choice)throw Error('用户取消选窗，本轮停止')
    rule=access.ruleFor(prefs.apps,choice.app)
    if(rule==='deny'||prefs.apps.length&&choice.app?.toLowerCase()==='applicationframehost.exe'&&!choice.childPid)
      throw Error('应用规则禁止访问或无法核实实际程序')
    if(baseLevel!=='read'&&(baseLevel==='ask'||baseLevel==='turn'||prefs.apps.length)&&registry.executable&&
      (registry!==apps||process.platform==='win32'&&win?.webContents)){
      exe=await registry.executable(choice,job.signal)
      check()
      rule=access.ruleFor(prefs.apps,choice.app,exe)
    }
    if(rule==='deny')throw Error('应用规则禁止访问该程序')
    if(rule==='read')level='read'
    else if(rule==='ask'&&baseLevel!=='read')level='ask'
    if(followed)followed=choice.handle===followed.handle&&choice.pid===followed.pid?choice:undefined
    selected=choice
    if(choice!==same&&level==='turn')granted=true
    await indicate()
    const restore=level==='full'&&choice.minimized
    const result=await call({action:restore?'restore':'bind',index:choice.index})
    if(restore)choice.minimized=false
    if(result.popup||afterPause)granted=false
    if(afterPause||result.privilege==='administrator')dragSource=clipboard=undefined
    afterPause=false
    audit(privilege==='administrator'?'admin':rule==='inherit'?'selected':rule)
    memory.window=choice
    return {...result,launched:!!key,restored:!!restore,...(choice.incognito?{incognito:true}:{})}
  }
  async function managed(step){
    const {action,ref,text,query=''}=step
    const fail=error=>JSON.stringify({error,dispatched:false})
    if(level!=='full')return fail('受管网页仅限完全访问模式')
    let url,file
    if(action==='web_open'){
      try{url=browser.requested(step.url,instruction)}catch{return fail('请在本轮提供完整 HTTPS 地址，不含凭据、端口、查询参数和片段')}
    }else if(!task)return fail('请先 web_open 用户提供的地址')
    if(action==='web_screenshot'&&settings.mode==='controls')return fail('视觉设置禁止截图')
    const item=webView?.items?.find(i=>i.ref===ref&&i.actions.includes(action))
    if(['web_click','web_fill','web_select','web_download','web_upload'].includes(action)&&!item)
      return fail('请先 web_observe，使用最新页面元素的 ref 和允许的操作')
    if(action==='web_select'&&!item.options?.includes(text))return fail('请使用 options 中的完整选项文字')
    if(action==='web_scroll'&&(!webView?.tab||!['up','down'].includes(step.direction)))return fail('请先 web_observe，滚动方向填 up 或 down')
    if(action==='web_fill'&&(typeof text!=='string'||text.length>1500||/[\x00-\x1f]/.test(text)))return fail('请提供单行普通文字')
    if(action==='web_wait'){
      try{sequence.validateWait(step)}catch(e){return fail(e.message)}
    }
    const signature=JSON.stringify([action,url||webView?.tab,item?.id,item?.name,item?.role,text,step.direction,action==='web_switch'?ref:null])
    if(browser.writes.includes(action)&&await blocked(signature))return fail('恢复时发现重复网页动作，请先核对结果')
    await initialize()
    await indicate()
    check()
    const download=action==='web_download'
    if(action==='web_upload'||download){
      if(!(download?/下载|\bdownload\b/i:/上传|\bupload\b/i).test(instruction)||
        /(?:不要|禁止|不许|别|无需)(?:自动|再)?(?:上传|下载)|(?:don't|do not|never) (?:upload|download)/i.test(instruction))
        return fail('需要用户明确要求上传或下载')
      const origin=webView.origin
      file=await promptUser(async()=>{
        const dialog=require('electron').dialog
        if(download)return (await dialog.showSaveDialog(win,{title:'选择保存位置 · '+origin+' · 限新文档或图片'})).filePath
        return (await dialog.showOpenDialog(win,{title:'选择交给 '+origin+' 的文件，网页可能立即上传',properties:['openFile']})).filePaths[0]
      })
      if(!file||afterPause)return fail('未确认文件传递，本轮未派发此动作')
      try{browser.checkedFile(file,download)}catch(e){return fail(e.message)}
    }
    selected=view=frame=activeTitle=privilege=dragSource=clipboard=undefined
    delete memory.window
    const firstAttempt=!sent.has(signature)
    if(browser.writes.includes(action))sent.add(signature)
    const result=action==='web_wait'?
      await sequence.waitFor(step,q=>call({action:'web_observe',query:q}),job.signal):
      await call({action,url,ref,query,text,file,tab:webView?.tab,direction:step.direction})
    if(firstAttempt&&result.error&&result.dispatched===false)sent.delete(signature)
    if(action==='web_screenshot'&&!result.error)
      return present(result,perception.route(settings,model,false),query,true)
    if(action!=='web_tabs')webView=result
    return JSON.stringify(result)
  }
  function dropSignature(){
    return JSON.stringify(['drop_file',dragSource.handle,dragSource.file,selected.handle])
  }
  function finishDrop(){
    const name=dragSource.file
    dragSource=frame=undefined
    view={items:[]}
    const result={app:selected.app,window:selected.title,file:name,dispatched:true,
      hint:'已派发 Ctrl 拖放，请重新选择目标窗口核实实际结果。未确认成功前不要再次拖放。'}
    selected=undefined
    return JSON.stringify(result)
  }
  async function run(request={}){
    check()
    if(busy)throw Error('请等待上一步返回后再操作')
    busy=true
    try{
      if(assistance)return JSON.stringify({error:'等待人工接管，未派发操作',dispatched:false})
      if(request.action==='task_status')return JSON.stringify({...track.summary(),captures,paused:!!waiting,activity:state,window:activeTitle})
      if(!waiting)activity('observe')
      if(request.action!=='batch')return await runOne(request)
      if(level!=='full')return JSON.stringify({error:'批量操作仅限完全访问'})
      try{sequence.validateBatch(request.steps)}
      catch(e){return JSON.stringify({error:e.message,dispatched:false,
        hint:'整批预检未通过，没有执行任何步骤。改用单个动作，一次只填该动作所需的参数。'})}
      if(request.steps.some(step=>step.display!==undefined&&!displays.has(step.display)))
        return JSON.stringify({error:'请先调用 displays 核实整批所用的显示器编号',dispatched:false})
      await untilResumed()
      if(afterPause){
        const last=selected?JSON.parse(await runOne({action:'observe'})):undefined
        afterPause=false
        return JSON.stringify({completed:[],stoppedAt:1,reason:'人工接管后请核实目标，整批未执行',last})
      }
      const startPause=pauseCount
      const result=await sequence.executeBatch(request.steps,runOne,(index,total)=>{
        batchStep=index+'/'+total
        progress()
        status('正在执行电脑操作 '+batchStep)
      },()=>stopped||afterPause||!!waiting||startPause!==pauseCount)
      status(result.stoppedAt?'批量操作停在第 '+result.stoppedAt+' 步':'批量操作结束，正在核对结果')
      return JSON.stringify({...result,progress:track.summary()})
    }finally{
      busy=false
      batchStep=undefined
      if(!waiting&&request.action!=='task_status')activity('thinking')
    }
  }
  async function runOne(step){
    const verify=track.summary().pending
    if(verify&&writes.has(step.action)){
      if(afterPause||!job||!selected&&!webView)return JSON.stringify({error:'恢复后请先重新选择并观察目标',dispatched:false})
      // A live click can supply its own post-action frame. Only accept that
      // frame's ref; transitions invalidate it until the next observation.
      if(level==='full'&&reviewWindow&&reviewWindow===selected&&['click_at','double_click_at','right_click_at'].includes(step.action)){
        if(!frame?.ref||frame.ref!==step.ref)return JSON.stringify({error:'窗口已变化，请先截图并使用新引用，禁止重放上一步',dispatched:false})
      }else{
        const {response}=await promptUser(()=>confirm({title:'电脑操作',type:'question',
          message:'上次操作结果尚未确认，已核对并允许继续？',
          detail:'上一步 · '+verify+'\n下一步 · '+step.action+'\n请检查目标窗口，避免重复提交。',
          buttons:['停止','已核对，继续'],defaultId:0,cancelId:0,signal:job.signal}))
        check()
        if(response!==1){stop();throw Error('已取消恢复')}
        if(unresolved.has(pendingKey))unresolved.get(pendingKey).reviewable=true
        track.acknowledge()
        reviewWindow=undefined
      }
    }
    if(writes.has(step.action))pendingKey=undefined
    currentKey=undefined
    const reviewing=(reviewWindow||reviewed)===selected&&!!selected
    const result=await perform(step)
    const response=track.record(step,result,clean(selected?.app))
    const last=track.summary().last
    if(currentKey&&!last.failed&&last.dispatched!==false){
      if(last.dispatched===true&&selected){
        for(const receipt of unresolved.values()){
          if(receipt.handle===selected.handle&&receipt.pid===selected.pid)receipt.reviewable=true
        }
      }
      interrupted=false
      reviewed=undefined
      reviewClick=reviewing&&['click_at','double_click_at','right_click_at'].includes(step.action)?currentKey:undefined
    }
    // Let the model review fresh evidence from this binding without treating
    // the previous action as completed or dropping its replay protection.
    if(reviewWindow&&reviewWindow===selected&&!afterPause&&!track.summary().last.failed&&
      (step.action==='observe'&&!view.transition&&view.items?.length||
       ['screenshot','ocr'].includes(step.action)&&frame?.ref)){
      track.acknowledge()
      reviewed=reviewWindow
      reviewWindow=undefined
    }
    if(!response)return result
    const advice='连续操作未取得进展，请核实结果并更换定位方式。不得重放已派发的修改。'
    if(response==='stop'){stop();throw Error('多次恢复后仍无进展，已停止，请核对最后操作')}
    if(response==='pause'){
      if(!task?.pause){stop();throw Error(advice)}
      assistance=true
      task.pause(advice)
      status(advice)
    }
    const value=JSON.parse(typeof result==='string'?result:result.text)
    const text=JSON.stringify({...value,hint:[value.hint,advice].filter(Boolean).join(' '),transition:value.transition||'no_progress'})
    return typeof result==='string'?text:{...result,text}
  }
  async function perform(step){
    let {action,query='',ref,sourceRef,text,x,y,x2,y2,keys,path,direction,amount=1,region='window',space='pixel'}=step
    check()
    if(typeof query!=='string'||query.length>100)throw Error('搜索词过长')
    progress()
    if(action==='hotkey'){
      if(level!=='full')throw Error('快捷键仅限完全访问')
      let mapped
      try{mapped=input.parse(keys||text)}catch(e){return JSON.stringify({error:e.message})}
      keys=mapped.chord
      action=mapped.action
      if(!path&&/[a-z]:[\\/]/i.test(instruction)&&['open_file','save_as'].includes(action))
        return JSON.stringify({error:'本轮含文件路径，请改用 '+(action==='open_file'?'open_file':'save_file')+' 并用 path 传入用户指定的完整路径',dispatched:false})
      if(action==='switch'&&!query.trim())return JSON.stringify({error:'请用 switch 并指定用户点名的目标窗口，不会盲切前台'})
    }
    // No window has been authorized or touched. Allow the model to request
    // a fresh selection, never replay the proposed action or reuse an old ref.
    const resumeInput=!selected&&level==='full'&&memory.window&&(['screenshot','ocr',...motion.observations].includes(action)||input.actions.includes(action))&&
      /继续|刚才|上一步|同一窗口|continue|same window/i.test(instruction)&&resolveWindow([memory.window],instruction).window
    if(!selected&&!resumeInput&&!browser.actions.includes(action)&&!['select','switch','find_apps','search_start','displays'].includes(action)&&!(action==='observe'&&memory.window))
      throw Error('本轮尚未选窗，未执行任何操作。请调用 select 重新选窗授权，再使用新返回的控件引用。')
    let dispatched=false,newSignature
    function record(signature){
      if(!sent.has(signature))newSignature=signature
      sent.add(signature)
    }
    try{
      await untilResumed()
      if(afterPause){
        dragSource=clipboard=frame=undefined
        if(selected){
          const fresh=await call({action:'observe'})
          throw Object.assign(Error('已继续'),{refresh:{...fresh,transition:'resumed',dispatched:false}})
        }
        afterPause=false
      }
      if(resumeInput)view=await select('',false,true)
      if(browser.actions.includes(action)){
        dispatched=browser.writes.includes(action)
        return await managed(step)
      }
      if(batchStep&&view?.popup&&!['select','switch','observe','wait'].includes(action))
        return JSON.stringify({error:'当前为弹窗，请先核实其用途，未派发操作',popup:true,dispatched:false})
      if(action==='displays'){
        if(level!=='full')return JSON.stringify({error:'显示器信息仅限完全访问'})
        await initialize()
        const screens=await call({action})
        displays.clear()
        for(const screen of screens.displays)displays.add(screen.display)
        return JSON.stringify(screens)
      }
      if(selected?.minimized&&!['window','select','switch','find_apps','search_start'].includes(action))
        return JSON.stringify({error:'目标已最小化，请先用 window restore 还原'})
      if(['tabs','tab_switch','page'].includes(action)){
        if(level!=='full'||!browser.browser(selected.app)||view?.popup||privilege==='administrator')
          return JSON.stringify({error:'请在完全访问下选择普通权限的浏览器主窗口'})
        frame=undefined
        if(action==='tab_switch'){
          const tab=view?.items?.find(i=>i.ref===ref&&i.actions.includes(action))
          if(!tab)return JSON.stringify({error:'请先用 tabs 获取当前浏览器的标签引用'})
          const signature=JSON.stringify([selected.handle,action,tab.name])
          if(await blocked(signature))return JSON.stringify({error:'先调用 tabs 核实当前标签，避免重复切换'})
          record(signature)
          dispatched=true
        }
        view=await call({action,query,ref})
        return JSON.stringify({app:selected.app,window:activeTitle??selected.title,...view})
      }
      if(action==='window'){
        if(level!=='full')return JSON.stringify({error:'窗口管理仅限完全访问'})
        try{sequence.validateLayout(step)}catch(e){return JSON.stringify({error:e.message,dispatched:false})}
        const {operation,display,width,height}=step
        if(display!==undefined&&!displays.has(display))return JSON.stringify({error:'请先用 displays 核实显示器编号',dispatched:false})
        if(selected.minimized&&!['info','restore'].includes(operation))return JSON.stringify({error:'请先还原最小化窗口'})
        const signature=JSON.stringify([selected.handle,action,operation,display,x,y,width,height])
        dispatched=operation!=='info'
        if(dispatched&&await blocked(signature))throw duplicate('恢复时发现重复的窗口操作，请先核对')
        if(dispatched)record(signature)
        frame=undefined
        view=await call({action,operation,display,x,y,width,height})
        if(view.layout)selected.minimized=view.layout.minimized
        if(view.error&&!view.dispatched&&newSignature)sent.delete(newSignature)
        return JSON.stringify({app:selected.app,window:activeTitle??selected.title,...view})
      }
      if(action==='wait'){
        try{sequence.validateWait(step)}catch(e){return JSON.stringify({error:e.message,dispatched:false})}
        frame=undefined
        view=await sequence.waitFor(step,filter=>call({action:'observe',query:filter}),job.signal)
        check()
        return JSON.stringify({app:selected.app,window:activeTitle??selected.title,...view,
          ...level==='read'?{items:view.items.map(i=>({...i,actions:[],ref:null})),readOnly:true}:{}})
      }
      if(batchStep&&sequence.controls.includes(action)&&!ref){
        if(level==='read')return JSON.stringify({error:'应用仅允许观察',dispatched:false})
        frame=undefined
        view=await call({action:'observe',query:(step.controlId||step.name).slice(0,100)})
        ref=sequence.resolveControl(view,step)
        if(!ref||view.popup)return JSON.stringify({...view,error:'无法唯一核实批量操作控件，未执行此步',dispatched:false})
      }
      if(privilege==='administrator'&&['open_file','save_file','save_as','copy','cut','paste','paste_plain','pick_file','drop_file'].includes(action))
        return JSON.stringify({error:'管理员窗口不支持文件、剪贴板和跨窗口拖放操作，请交给用户处理'})
      if(action==='find_apps'||action==='search_start'){
        if(level!=='full')return JSON.stringify({error:'查找已安装应用仅限完全访问模式'})
        await initialize()
        const hits=await lookup(query,action==='search_start')
        return JSON.stringify({apps:hits.slice(0,6).map(a=>a.name),more:hits.length>6,
          hint:'部分名称匹配仅供参考。用户已明确应用名或别名时才可自动选窗或启动，否则请用户确认目标。'})
      }
      if(action==='focus_control'){
        if(level!=='full')throw Error('聚焦控件仅限完全访问')
        if(!view?.items?.some(i=>i.ref&&i.ref===ref&&i.actions.includes(action)))
          return JSON.stringify({error:'请 observe 并选择支持 focus_control 的控件'})
        frame=null
        view=await call({action,ref})
        return JSON.stringify({app:selected.app,window:activeTitle??selected.title,...view,focused:true})
      }
      if(action==='pick_file'||action==='drop_file'){
        if(level!=='full')throw Error('跨窗口拖放仅限完全访问')
        if(!dragIntent)return JSON.stringify({error:'请在本轮明确要求拖放文件'})
        if(action==='pick_file'){
          const item=view?.items?.find(i=>i.ref&&i.ref===ref&&i.actions.includes(action))
          if(!item)return JSON.stringify({error:'请 observe 源窗口，使用带 pick_file 动作的文件项引用'})
          dragSource=frame=undefined
          dispatched=true
          const result=await call({action,ref})
          if(!result.sourceRef)throw Error('未获得文件引用')
          dragSource={handle:selected.handle,file:result.file,ref:result.sourceRef}
          view={items:[]}
          return JSON.stringify({file:result.file,sourceRef:result.sourceRef,
            hint:'已选中一个源文件，尚未按下鼠标。切换到目标窗口，再用此 sourceRef 和目标控件或新截图调用 drop_file。'})
        }
        if(!dragSource||!sourceRef||dragSource.ref!==sourceRef)
          return JSON.stringify({error:'缺少本轮最新的源文件引用，请先 pick_file'})
        if(dragSource.handle===selected.handle)return JSON.stringify({error:'请先切换到另一个目标窗口'})
        if(await blocked(dropSignature()))
          throw duplicate('恢复时发现重复拖放，请核对目标')
        if(x===undefined&&y===undefined){
          if(!view?.items?.some(i=>i.ref&&i.ref===ref&&i.actions.includes('drop_file')))
            return JSON.stringify({error:'请用带 drop_file 的目标控件引用，或截图后指定图内落点'})
          frame=null
          dispatched=true
          record(dropSignature())
          const result=await call({action,ref,sourceRef})
          if(!result.dispatched)throw Error('未确认文件拖放')
          return finishDrop()
        }
      }
      const gesture=motion.gestures.includes(action)
      if(gesture||motion.observations.includes(action)){
        const fail=error=>JSON.stringify({error,dispatched:false})
        if(level!=='full'||settings.mode==='controls')return fail('持续键鼠和画面观察需要完全访问及允许截图的视觉模式')
        if(view?.popup||frame?.popup)return fail('请先关闭弹窗，再重新读取目标主窗口')
        if(!['window','top_left','top_right','bottom_left','bottom_right'].includes(region))return fail('截图区域无效')
        if(gesture&&(!frame||frame.ref!==ref))return fail('请先用 screen_probe 检查前台画面，并使用最新 ref')
        const via=gesture?frame.via:perception.route(settings,model,false)
        const incremental=action!=='screen_probe'&&framesSinceFull<5&&settings.incremental&&step.fullFrame!==true&&via==='image'&&frame?.via==='image'
        const {durationMs,dx,dy,button,condition,intervalMs,timeoutMs,threshold}=step
        const request=gesture?{action,keys,ref,durationMs,dx,dy,button,x,y,x2,y2,space,incremental}:
          {action,region,condition,intervalMs,timeoutMs,threshold,incremental}
        let plan
        try{
          if(gesture)plan=motion.gesture(request,frame)
          else motion.sampling(request)
        }catch(e){return fail(e.message)}
        if(gesture){
          const signature=JSON.stringify([selected.handle,action,plan.kind>=2?frame.region:null,plan])
          if(await blocked(signature))return fail('恢复时检测到重复持续操作，请核对目标，禁止重放')
          record(signature)
          dispatched=true
        }
        status(gesture?'正在准备前台持续操作 · '+durationMs+' 毫秒':action==='screen_probe'?'正在检查窗口画面':'正在本机连续观察窗口')
        frame=undefined
        view={items:[]}
        const result=await call(request)
        if(result.error){
          if(!result.dispatched&&!result.uncertain&&newSignature)sent.delete(newSignature)
          if(result.observation)captures++
          status(result.error)
          return JSON.stringify(result)
        }
        if(result.observation)status('已观察 '+result.observation.frames+' 帧，正在核对最后一帧')
        else status('持续操作结束，已发送释放指令，正在核对画面')
        return await present(result,via,query)
      }
      const coordinate=visual.actions.includes(action)||action==='drop_file'
      if(action==='screenshot'||action==='ocr'||coordinate){
        if(level!=='full')throw Error('截图及坐标操作仅限完全访问模式')
        const via=coordinate&&frame?frame.via:perception.route(settings,model,action==='ocr')
        if(via==='disabled')return JSON.stringify({error:'仅控件模式已禁止截图、OCR 和坐标操作'})
        const incremental=framesSinceFull<5&&settings.incremental&&step.fullFrame!==true&&via==='image'&&frame?.via==='image'
        if(!['window','top_left','top_right','bottom_left','bottom_right'].includes(region))throw Error('截图区域无效')
        if(coordinate){
          if(!frame||frame.ref!==ref)return JSON.stringify({error:'请先截图，再使用最新截图的 ref'})
          const coords=action==='drag'?[x,y,x2,y2]:[x,y]
          if(space==='1000'&&coords.every(n=>Number.isFinite(n)&&n>=0&&n<=1000)){
            x=Math.round(x*(frame.width-1)/1000)
            y=Math.round(y*(frame.height-1)/1000)
            if(action==='drag'){
              x2=Math.round(x2*(frame.width-1)/1000)
              y2=Math.round(y2*(frame.height-1)/1000)
            }
          }else if(space!=='pixel')return JSON.stringify({error:'请检查坐标系和坐标范围'})
          const inside=(a,b)=>[a,b].every(Number.isInteger)&&a>=0&&b>=0&&a<frame.width&&b<frame.height
          if(!inside(x,y)||action==='drag'&&!inside(x2,y2))
            return JSON.stringify({error:'坐标超出截图范围，请重新定位'})
          if(action==='scroll_at'&&(!['up','down','left','right'].includes(direction)||!Number.isInteger(amount)||amount<1||amount>12))
            return JSON.stringify({error:'请指定滚动方向和 1–12 格滚轮刻度'})
          const signature=JSON.stringify([selected.handle,action,frame.region,x,y,action==='drag'?x2:null,action==='drag'?y2:null])
          if(await blocked(signature))throw duplicate('恢复时检测到重复点击，请核对窗口')
          record(signature)
          dispatched=true
        }
        view={items:[]}
        frame=null
        const shot=await call(coordinate?{action,x,y,x2,y2,ref,sourceRef,direction,amount,incremental}:{action:'screenshot',region,incremental})
        if(shot.retry&&!shot.dispatched&&!shot.uncertain){
          if(newSignature)sent.delete(newSignature)
          dispatched=false
          // The worker did not dispatch any input. Return a new frame in the
          // same turn so the model can locate the target again.
          const next=await call({action:'screenshot',region:shot.region||region})
          return await present({...next,dispatched:false,retry:true,
            hint:'画面已变，未执行操作。请根据此新图重新定位并使用新的 ref。'},via,query)
        }
        if(action==='drop_file'){
          if(!shot.dispatched)throw Error('未确认文件拖放')
          sent.add(dropSignature())
          return finishDrop()
        }
        return await present(shot,via,query)
      }
      frame=null
      if(input.actions.includes(action)){
        if(level!=='full')throw Error('快捷键、前台输入和文件操作仅限完全访问')
        const pasting=action==='paste'||action==='paste_plain'
        if(pasting&&!clipboard)return JSON.stringify({error:'请在本轮先在源窗口 copy，再切换目标窗口粘贴'})
        const value=await input.prepare({action,keys,text,path},instruction,save=>promptUser(async()=>{
          const dialog=require('electron').dialog
          if(save)return (await dialog.showSaveDialog(win,{title:'选择另存为的新文件'})).filePath
          return (await dialog.showOpenDialog(win,{title:'选择交给目标软件打开的文件',properties:['openFile']})).filePaths[0]
        }))
        check()
        if(privilege==='administrator'&&action==='hotkey'&&
           !/^(?:9|13|27|32|3[3-9]|40|8|46|113|114|116|17\+(?:65|70|90|89)|(?:17\+)?16\+(?:9|3[3-9]|40))$/.test(value))
          return JSON.stringify({dispatched:false,error:'此快捷键未开放给管理员窗口，请使用可见控件或交给用户操作'})
        if(action==='save_as')action='save_file'
        const signature=JSON.stringify([selected.handle,selected.pid,pasting?'paste':action,pasting?clipboard.handle:value])
        const enter=action==='hotkey'&&keys==='enter'&&browser.browser(selected.app)
        const key=enter&&digest(signature)
        if(await blocked(signature))throw duplicate('恢复时检测到重复输入，请核对窗口')
        if(enter&&view?.addressFocused&&!view.popup)addressNavigation.set(key,digest(activeTitle||selected.title))
        else if(enter)addressNavigation.delete(key)
        record(signature)
        dispatched=true
        const previousTitle=activeTitle
        const {updatedTitle,...after}=action==='hotkey'&&opening(keys)?
          await browserKey(value,keys):await call({action,text:value})
        if(batchStep&&updatedTitle!==undefined&&updatedTitle!==previousTitle)after.titleChanged=true
        if(updatedTitle&&!after.popup)selected.title=updatedTitle
        view=after
        if(action==='copy'||action==='cut'){
          clipboard={handle:selected.handle,title:selected.title,app:selected.app,cut:action==='cut'}
          view.clipboard='已核实系统剪贴板更新，可以切换到目标软件并粘贴'
        }else if(pasting){
          view.clipboard='已派发粘贴，来源为 '+clean(clipboard.app)+'，请核对实际内容'
          if(clipboard.cut)clipboard=undefined
        }
        if(action==='save_file'&&value){
          const stat=fs.statSync(value,{throwIfNoEntry:false})
          if(!stat?.isFile())throw Error('未找到另存的文件')
          view.savedBytes=stat.size
        }
      }
      else if(action==='select'||action==='switch')view=await select(query,action==='switch')
      else if(action==='observe'){
        if(!selected){
          view=await select('',false)
          if(query&&selected)view=await call({action,query})
        }else view=await call({action,query})
      }
      else{
        if(level==='read')throw Error('仅观察模式禁止操作窗口')
        if(!Object.hasOwn(labels,action))throw Error('未知操作')
        const item=view.items.find(i=>i.ref&&i.ref===ref&&i.actions.includes(action))
        if(!item)return JSON.stringify({error:'引用已过期或控件不支持此操作，请重新 observe'})
        if(action==='fill'&&(typeof text!=='string'||text.length>1500||/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/.test(text)))
          throw Error('请输入不超过 1500 字的普通文本')
        if(action==='scroll'&&!['up','down'].includes(text))throw Error('请指定 up 或 down')
        const signature=JSON.stringify([selected.handle,action,item.role,item.id,item.name,action==='click'?'':text])
        if(await blocked(signature))throw duplicate('恢复时检测到重复操作')
        const detail=[clean(selected.app)+' · '+clean(activeTitle||selected.title)+' · PID '+selected.pid,
          clean(item.role)+' · '+clean(item.name||item.id||ref),
          ...(action==='fill'?['原内容预览 · '+(clean(item.value)||'空白')]:[]),
          '这会直接操作真实窗口。双击Esc 可停止后续操作。',
          action==='fill'?'替换为 '+JSON.stringify(text):action==='scroll'?(text==='up'?'向上':'向下'):''].join('\n')
        const sensitive=/删除|付款|支付|发送|转账|购买|覆盖|提交|确认订单|\b(delete|pay|send|purchase|submit|overwrite)\b/i.test(item.name||'')
        const strict=rule==='ask'||view.popup||sensitive
        const askControl=level==='full'?sensitive:strict||(!granted&&rule!=='allow')
        if(askControl){
          const buttons=['取消','允许一次']
          if(!strict){
            buttons.push('本轮允许此窗口')
            if(exe)buttons.push('始终允许此应用')
          }
          const {response}=await promptUser(()=>confirm({title:'电脑操作',type:'question',message:'允许'+labels[action]+'？',
            detail:detail+(buttons.length===4?'\n始终允许将免除普通控件确认 · '+exe:''),buttons,defaultId:0,cancelId:0,signal:job.signal}))
          check()
          if(!Number.isInteger(response)||!buttons[response]||!response){audit('cancel');throw Error('用户拒绝操作，本轮停止')}
          audit(['cancel','once','turn','allow'][response],exe)
          granted=response>=2
          if(response===3){rule='allow';prefs.apps.push({exe,rule})}
          if(afterPause||waiting)return JSON.stringify({error:'接管后请重新观察',dispatched:false})
        }
        dispatched=true
        record(signature)
        view=await call({action,ref,text:action==='click'?undefined:text})
        // Only retire an ambiguous address-bar Enter after a different page
        // and a confirmed non-address fill. Never retire a form submission here.
        if(action==='fill'&&view.dispatched===true&&!view.uncertain&&!view.error&&!view.popup&&
           view.addressFocused===false&&browser.browser(selected.app)&&!sensitive){
          const key=digest(JSON.stringify([selected.handle,selected.pid,'hotkey',input.shortcut('enter')]))
          if(addressNavigation.has(key)&&addressNavigation.get(key)!==digest(activeTitle||selected.title)){
            unresolved.delete(key)
            addressNavigation.delete(key)
          }
        }
      }
      if(!selected)return JSON.stringify(view)
      return JSON.stringify({app:selected.app,window:activeTitle??selected.title,...view,...level==='read'?{items:view.items.map(i=>({...i,actions:[],ref:null})),readOnly:true}:{}})
    }catch(e){
      if(e.duplicate){
        frame=undefined
        if(selected)view={items:[],popup:view?.popup}
        throw e
      }
      if(e.refresh&&selected&&!stopped){
        check()
        view=e.refresh
        if(view.dispatched===false&&newSignature)sent.delete(newSignature)
        if(view.rootTitle!==undefined)selected.title=view.rootTitle
        memory.window=selected
        privilege=view.privilege
        activeTitle=view.activeTitle??selected.title
        if(view.transition==='minimized')selected.minimized=true
        granted=afterPause=false
        frame=clipboard=dragSource=undefined
        const message=({popup:'已切换到所属弹窗',returned:'已返回原窗口',title:'窗口标题已变化',minimized:'窗口已最小化，请先用 window restore 还原',
          resumed:'人工接管结束',refreshed:'原控件已失效'})[view.transition]||'窗口已更新'
        status(message+(view.transition==='minimized'?'':'，已重新读取控件'))
        return JSON.stringify({app:selected.app,window:activeTitle,...view,
          hint:message+'，旧引用已失效。'+(view.uncertain?'上一步是否生效待核对，禁止重复执行。':view.dispatched?'上一步已派发，请勿重放。':'请求动作未派发。')+
            '根据新界面判断下一步，敏感确认交给用户。',
          ...level==='read'?{items:view.items.map(i=>({...i,actions:[],ref:null})),readOnly:true}:{}})
      }
      stop()
      if(dispatched)throw Error('操作结果待核对，禁止重放。'+e.message)
      throw e
    }
  }
  return {run,stop,revokeVision,checkpoint:track.checkpoint,resumePause,pause(){if(!stopped&&hide&&!waiting)task.pause()},recover(){
    addressNavigation.clear()
    followed=reviewWindow=undefined
    revokeVision()
    interrupted=true
    afterPause=true
    granted=false
    webView=frame=clipboard=dragSource=undefined
    displays.clear()
    framesSinceFull=0
  }}
}
module.exports={createSession,levels,policy}
