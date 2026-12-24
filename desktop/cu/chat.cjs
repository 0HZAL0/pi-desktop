const {choose}=require('./choose.cjs')
const {showIndicator}=require('./indicator.cjs')
const {resolveWindow}=require('./window-match.cjs')
const launch=require('./launch.cjs')
const apps=require('./apps.cjs')
const visual=require('./vision.cjs')
const input=require('./input.cjs')
const fs=require('node:fs')
const clean=s=>String(s??'').replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,180)
const labels={click:'激活控件',fill:'替换控件的全部文字',scroll:'滚动'}
const levels=['read','ask','turn','full']
function policy(level,project){
  if(project==='full'||project==='read')return project
  return levels.includes(level)?level:'ask'
}
function createSession({win,valid,model,open,execPath,begin,end,level='ask',admin='off',panel,status=()=>{},memory={},instruction=''},
  {pick=choose,start=require('./host.cjs').startWorker,show=showIndicator,locate=launch.locate,registry=apps,confirm=options=>require('electron').dialog.showMessageBox(win,options)}={}){
  let job,task,hide,timer,selected,view,busy=false,stopped=false,remaining=40
  const recipient=clean(model.id)+' · '+clean(model.group||model.provider)
  let granted=false,recovering=false
  const sent=new Set()
  const launched=new Set()
  let frame,captures=0,inventory,dragSource,clipboard
  let controls,waiting,release,afterPause=false,activeTitle,privilege
  function onPause(paused,reason){
    if(stopped)return
    if(paused){
      afterPause=true
      waiting??=new Promise(resolve=>{release=resolve})
    }else{
      release?.()
      waiting=release=undefined
    }
    controls?.(paused,paused?reason:'')
    status(paused?reason+'，电脑操作已暂停。处理完成后点继续。':'已继续，将重新核对窗口')
  }
  async function untilResumed(){
    while(waiting)await waiting
    check()
  }
  // The user's interaction with our own picker/approval dialog is expected.
  async function promptUser(showDialog){
    await untilResumed()
    task.monitor?.(false)
    try{return await showDialog()}
    finally{task.monitor?.(true)}
  }
  const dragIntent=/(?:拖动|拖放|拖拽|拖入|拖到|拖进|拖至|拖给|拖往|\bdrag\b|\bdrop\b)/i.test(instruction)&&
    !/(?:不要|禁止|不许|别)(?:再|自动)?拖|(?:don't|do not|never) (?:drag|drop)/i.test(instruction)
  const searches=new Map()
  function stop(keep=false){
    if(stopped)return
    if(keep!==true)delete memory.window
    stopped=true
    release?.()
    waiting=release=undefined
    dragSource=clipboard=undefined
    clearTimeout(timer)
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
  async function call(input){
    await untilResumed()
    const result=await task.run({...input,target:'window'})
    check()
    if(result.transition)throw Object.assign(Error('需要重新观察'),{refresh:result})
    if(input.action!=='list'&&selected){
      if(result.rootTitle!==undefined)selected.title=result.rootTitle
      activeTitle=result.activeTitle??selected.title
      privilege=result.privilege
    }
    return result
  }
  async function initialize(){
    if(!job){
      job=begin()
      job.signal.addEventListener('abort',stop,{once:true})
      timer=setTimeout(stop,300000)
      const dir=await open()
      check()
      task=await start({dir,execPath,scenario:{live:true,full:level==='full',admin:level==='full'?admin:'off'},mode:'confirm',signal:job.signal,
        onPointer:point=>hide?.pointer(point),onStop:stop,onPause,onStatus:status})
      check()
      if(panel)controls=await panel({signal:job.signal,pause:()=>task.pause(),resume:()=>task.resume(),stop})
      check()
      task.monitor?.(true)
    }
  }
  async function lookup(query,startOnly=false){
    inventory??=await registry.discover(job.signal)
    check()
    const results=registry.search(startOnly?inventory.filter(a=>a.startMenu):inventory,instruction,query).filter(registry.eligible)
    if(results.length===1)searches.set(results[0].name,results[0])
    return results
  }
  async function select(query,fresh,requirePrevious=false){
    await initialize()
    selected=view=frame=activeTitle=privilege=undefined
    const windows=await call({action:'list'})
    const prev=memory.window
    const matches=!query.trim()||prev&&[prev.app,prev.title].some(s=>s.toLowerCase().includes(query.trim().toLowerCase()))
    const same=!fresh&&matches&&prev?.handle&&windows.find(w=>w.handle===prev.handle&&w.pid===prev.pid&&
      w.childPid===prev.childPid&&w.app===prev.app&&w.title===prev.title)
    // New files in an explicit open/save request are not current window captions.
    let scope=/(?:打开|另存|open|save as)/i.test(instruction)?instruction.replace(/[a-z]:[\\/][^"“”\r\n，。；]*?\.(?:txt|md|csv|tsv|log|json|rtf|docx|xlsx|pptx|pdf|png|bmp|jpe?g|webp|odt|ods|odp)\b/gi,' '):instruction
    // A dragged file is a list item, not the caption of the file manager.
    // On a cross-app switch a previously bound source document must not
    // constrain the *destination* caption. Preserve other document names.
    if(dragIntent&&query.trim())scope=scope.replace(/\.(?:txt|rtf|csv|docx?|xlsx?|pptx?|pdf|md)\b/giu,' ')
    else if(clipboard&&fresh&&query.trim()){
      const doc=clipboard.title.split(/\s+[-–—|]\s+/)[0].replace(/^\*/,'').trim()
      if(/\.(?:txt|rtf|csv|docx?|xlsx?|pptx?|pdf|md)$/iu.test(doc))scope=scope.replaceAll(doc,' ')
    }
    const match=level==='full'?resolveWindow(windows,scope,query):{}
    if(requirePrevious&&(!same||match.window!==same))throw Error('未能唯一核实上轮目标，未发送输入，请重新选择窗口')
    let choice=match.window||(!match.choose&&same)
    let key=!choice&&level==='full'&&launch.requested(scope,query,windows)
    if(!choice&&level==='full'&&(!key||!launch.compatibilityPath(key))&&instruction.trim()){
      const results=searches.has(query)?[searches.get(query)]:await lookup(query)
      if(results.length===1){
        const item=results[0]
        const running=windows.filter(w=>w.app?.toLowerCase()===item.app.toLowerCase())
        if(running.length){
          key=undefined
          const verified=await registry.verified(item,running,job.signal)
          if(verified.length===1&&!/\.(?:txt|rtf|csv|docx?|xlsx?|pptx?|pdf|md)\b/iu.test(scope))choice=verified[0]
        }else if(launch.permitted(scope,query))key=item
      }else if(results.length>1){
        return {items:[],error:'存在多个安装项，请让用户明确目标',apps:results.slice(0,6).map(a=>a.name)}
      }
    }
    if(key){
      const id=typeof key==='string'?key:key.exe.toLowerCase()
      if(launched.has(id))throw Error('本轮已尝试启动该应用，请先核实状态')
      launched.add(id)
      if(!hide)hide=await show({owner:win,job,model:recipient,observe:false})
      check()
      await untilResumed()
      choice=await locate(key,job.signal,()=>call({action:'list'}))
    }
    if(!choice){
      if(!windows.length)throw Error('没有可用窗口，请先打开目标软件')
      choice=await promptUser(()=>pick(win,job.signal,{windows,model:recipient,query,level}))
    }
    check()
    if(!choice)throw Error('用户取消选窗，本轮停止')
    selected=choice
    if(choice!==same)granted=true
    if(!hide)hide=await show({owner:win,job,model:recipient,observe:false})
    const restore=level==='full'&&choice.minimized
    const result=await call({action:restore?'restore':'bind',index:choice.index})
    if(result.popup||afterPause)granted=false
    if(afterPause||result.privilege==='administrator')dragSource=clipboard=undefined
    afterPause=false
    memory.window=choice
    return {...result,launched:!!key,restored:!!restore}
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
  async function run({action,query='',ref,sourceRef,text,x,y,x2,y2,keys,path,direction,amount=1,region='window',space='pixel'}={}){
    check()
    if(busy)throw Error('请等待上一步返回后再操作')
    if(typeof query!=='string'||query.length>100)throw Error('搜索词过长')
    if(--remaining<0){stop();throw Error('本轮电脑操作次数已达上限')}
    if(action==='hotkey'){
      if(level!=='full')throw Error('快捷键仅限完全访问')
      let mapped
      try{mapped=input.parse(keys||text)}catch(e){return JSON.stringify({error:e.message})}
      keys=mapped.chord
      action=mapped.action
      if(action==='switch'&&!query.trim())return JSON.stringify({error:'请用 switch 并指定用户点名的目标窗口，不会盲切前台'})
    }
    // No window has been authorized or touched. Allow the model to request
    // a fresh selection, never replay the proposed action or reuse an old ref.
    const resumeInput=!selected&&level==='full'&&memory.window&&(action==='screenshot'||input.actions.includes(action))&&
      /继续|刚才|上一步|同一窗口|continue|same window/i.test(instruction)&&resolveWindow([memory.window],instruction).window
    if(!selected&&!resumeInput&&!['select','switch','find_apps','search_start'].includes(action)&&!(action==='observe'&&memory.window))
      throw Error('本轮尚未选窗，未执行任何操作。请调用 select 重新选窗授权，再使用新返回的控件引用。')
    busy=true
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
      if(privilege==='administrator'&&['open_file','save_file','save_as','copy','cut','paste','paste_plain','pick_file','drop_file'].includes(action))
        return JSON.stringify({error:'管理员窗口不支持文件、剪贴板和跨窗口拖放操作，请交给用户处理'})
      if(action==='find_apps'||action==='search_start'){
        if(level!=='full')return JSON.stringify({error:'查找已安装应用仅限完全访问模式'})
        await initialize()
        const hits=await lookup(query,action==='search_start')
        return JSON.stringify({apps:hits.slice(0,6).map(a=>a.name),more:hits.length>6,
          hint:'仅列出用户本轮提及的匹配项。唯一匹配时用 select 或 switch 打开。'})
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
        if(recovering&&sent.has(dropSignature()))
          throw Error('恢复时发现重复拖放，请核对目标')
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
      const coordinate=visual.actions.includes(action)||action==='drop_file'
      if(action==='screenshot'||coordinate){
        if(level!=='full')throw Error('截图及坐标操作仅限完全访问模式')
        if(!model.input?.includes('image'))return JSON.stringify({error:'当前模型没有图片输入能力，请使用控件操作或切换视觉模型'})
        if(!['window','top_left','top_right','bottom_left','bottom_right'].includes(region))throw Error('截图区域无效')
        if(captures>=8&&action!=='drop_file')throw Error('本轮截图已达上限')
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
          if(recovering&&sent.has(signature))throw Error('恢复时检测到重复点击，请核对窗口')
          record(signature)
          dispatched=true
        }
        view={items:[]}
        frame=null
        const {image,...shot}=await call(coordinate?{action,x,y,x2,y2,ref,sourceRef,direction,amount}:{action,region})
        if(shot.retry){
          if(newSignature)sent.delete(newSignature)
          dispatched=false
          if(captures>=8)return JSON.stringify({error:'截图已失效，未派发操作。本轮截图已达上限'})
          // The worker did not dispatch any input. Return a new frame in the
          // same turn so the model can locate the target again.
          const {image:replacement,...next}=await call({action:'screenshot',region:shot.region||region})
          if(!replacement)throw Error('未获得新截图')
          frame=next
          captures++
          return {text:JSON.stringify({app:selected.app,window:activeTitle??selected.title,...next,dispatched:false,
            hint:'画面已变，未执行操作。请根据此新图重新定位并使用新的 ref。'}),image:replacement}
        }
        if(action==='drop_file'){
          if(!shot.dispatched)throw Error('未确认文件拖放')
          sent.add(dropSignature())
          return finishDrop()
        }
        if(!image)throw Error('未获得目标截图')
        frame=shot
        captures++
        return {text:JSON.stringify({app:selected.app,window:activeTitle??selected.title,...shot}),image}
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
        const signature=JSON.stringify([selected.handle,pasting?'paste':action,pasting?clipboard.handle:value])
        if(recovering&&sent.has(signature))throw Error('恢复时检测到重复输入，请核对窗口')
        record(signature)
        dispatched=true
        const {updatedTitle,...after}=await call({action,text:value})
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
          if(query)view=await call({action,query})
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
        if(recovering&&sent.has(signature))throw Error('恢复时发现已派发过的操作。为避免重复执行，已停止，请核对窗口。')
        const detail=[clean(selected.app)+' · '+clean(activeTitle||selected.title)+' · PID '+selected.pid,
          clean(item.role)+' · '+clean(item.name||item.id||ref),
          ...(action==='fill'?['原内容预览 · '+(clean(item.value)||'空白')]:[]),
          '这会直接操作真实窗口。连按两次 Esc 可停止后续操作。',
          action==='fill'?'替换为 '+JSON.stringify(text):action==='scroll'?(text==='up'?'向上':'向下'):''].join('\n')
        if(level!=='full'&&!(level==='turn'&&granted)){
          const turn=level==='turn'
          const {response}=await promptUser(()=>confirm({title:'Computer Use',type:'question',message:turn?'允许本轮操作该窗口？':'允许'+labels[action]+'？',
            detail:turn?'本轮后续操作不再询问。首次操作为'+labels[action]+'\n'+detail:detail,
            buttons:['取消',turn?'允许本轮':'允许一次'],defaultId:0,cancelId:0,signal:job.signal}))
          check()
          if(response!==1)throw Error('用户拒绝操作，本轮停止')
          granted=true
        }
        dispatched=true
        record(signature)
        view=await call({action,ref,text:action==='click'?undefined:text})
      }
      if(!selected)return JSON.stringify(view)
      return JSON.stringify({app:selected.app,window:activeTitle??selected.title,...view,...level==='read'?{items:view.items.map(i=>({...i,actions:[],ref:null})),readOnly:true}:{}})
    }catch(e){
      if(e.refresh&&selected&&!stopped){
        check()
        view=e.refresh
        if(view.dispatched===false&&newSignature)sent.delete(newSignature)
        if(view.rootTitle!==undefined)selected.title=view.rootTitle
        memory.window=selected
        privilege=view.privilege
        activeTitle=view.activeTitle??selected.title
        granted=afterPause=false
        frame=clipboard=dragSource=undefined
        if(view.uncertain)recovering=true
        const message=({popup:'已切换到所属弹窗',returned:'已返回原窗口',title:'窗口标题已变化',
          resumed:'人工接管结束',refreshed:'原控件已失效'})[view.transition]||'窗口已更新'
        status(message+'，已重新读取控件')
        return JSON.stringify({app:selected.app,window:activeTitle,...view,
          hint:message+'，旧引用已失效。'+(view.uncertain?'上一步是否生效待核对，禁止重复执行。':'请求动作未派发。')+
            '根据新界面判断下一步，敏感确认交给用户。',
          ...level==='read'?{items:view.items.map(i=>({...i,actions:[],ref:null})),readOnly:true}:{}})
      }
      stop()
      if(dispatched)throw Error('操作结果待核对，禁止重放。'+e.message)
      throw e
    }finally{busy=false}
  }
  return {run,stop,recover(){recovering=true}}
}
module.exports={createSession,levels,policy}
