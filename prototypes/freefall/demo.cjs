const {app,BrowserWindow,ipcMain,dialog}=require('electron')
const path=require('node:path')
const assert=require('node:assert/strict')
const {showIndicator}=require('../../desktop/desktop-agent/indicator.cjs')
const execPath=path.resolve(__dirname,'../../node_modules/node-win-x64/bin/node.exe')
const smoke=process.argv.includes('--smoke')
const auto=process.argv.includes('--live')&&process.argv.includes('--scratch')
app.setPath('userData',process.env.PI_FF_SCRATCH)
const models=['deepseek-v4.1-flash','gemini-4-helium','gpt-6.2-sol','deepseek-v4.1-flash-1214']
const url='https://github.com/0HZAL0/pi-desktop/releases'
const examples={
  release:{title:'查看 GitHub 发布页',scope:{url},prompt:'请从 web 查找 Pi Desktop 最新正式版版本号，只回答带 v 的版本号。'},
  sheet:{title:'GitHub → Excel',scope:{url,excel:true,triple:true},prompt:'从 web 查找 Pi Desktop 最新正式版版本号和安装包文件名，在 excel 的 A1:C1 依次写入带 v 的版本号、x64 安装包文件名、arm64 安装包文件名。核实后停止。'},
  note:{title:'GitHub → 写字板',scope:{url,editor:true},prompt:'请查阅 web，将 Pi Desktop 最新正式版的版本号（带 v）写入 editor，核实后停止。'},
  form:{title:'动态网页输入',scope:{url:'https://www.selenium.dev/selenium/web/dynamic.html',editable:true,reveal:true},prompt:'在 web 网页中展开隐藏的输入框，填入“动态中文测试”，核实后停止。'}
}
let owner,job,pending,epoch=0
function resetChoice(){
  epoch++
  pending?.binding?.close()
  pending=null
}
const inspection=import('./control.mjs').then(api=>({...api,selection:api.picker()}))
function trusted(event){
  return !!owner&&!owner.isDestroyed()&&event.senderFrame===owner.webContents.mainFrame
}
ipcMain.handle('catalog',event=>{
  if(!trusted(event))throw Error('未知窗口')
  return {models,examples}
})
ipcMain.on('stop',e=>{if(trusted(e))job?.abort()})
ipcMain.handle('windows',async e=>{
  if(!trusted(e)||job||smoke)return []
  resetChoice()
  const generation=epoch
  const api=await inspection
  const {openedWindows}=await import('./existing.mjs')
  const [pads,apps]=await Promise.all([api.windows(),openedWindows()])
  return generation===epoch?api.selection.present([...apps,...pads]):[]
})
ipcMain.handle('bind',async(e,id)=>{
  if(!trusted(e)||job||smoke)throw Error('目标不可用')
  resetChoice()
  const generation=epoch
  const {selection}=await inspection
  const choice=selection.peek(id)
  if(!choice)throw Error('选择已过期')
  const {bindExisting}=await import('./existing.mjs')
  const binding=choice.kind?await bindExisting(choice,AbortSignal.timeout(300000)):null
  if(generation!==epoch||job){binding?.close();throw Error('请重新选择')}
  pending={id,choice,binding}
  return binding?.info||{kind:'wordpad',label:'写字板正文'}
})
ipcMain.on('unbind',e=>{if(trusted(e))resetChoice()})
ipcMain.handle('selected',async(e,id,action,value,model,index)=>{
  if(!trusted(e)||job||smoke||!models.includes(model))return '无法启动'
  const controller=job=new AbortController()
  let indicator,task,permit
  const selected=pending
  pending=null
  try{
    if(!selected||selected.id!==id)throw Error('请重新选择窗口')
    const {actions,validate,selection}=await inspection
    if(selection.take(id)!==selected.choice)throw Error('目标已失效')
    const {choice,binding}=selected
    const preview=action==='preview'&&!!binding&&value===''
    if(!preview)validate(action,value)
    if(binding&&!preview){
      const {validateExisting}=await import('./existing.mjs')
      validateExisting(binding.info,index,action,value)
    }
    const info=binding?.info
    const details=info?info.label+(info.browser&&!preview?' · '+info.fields[index]+' · 网页可能即时处理输入。':'')+'\n':''
    const front=!preview&&!['inspect','background'].includes(action)
    const fill=action==='type'||action==='background'
    const {response}=await dialog.showMessageBox(owner,{type:'question',buttons:['取消',front?'允许本次前台输入':'允许一次'],
      defaultId:0,cancelId:0,signal:controller.signal,message:(preview?'在本机预览选区、正文或网页文字':actions[action])+' · PID '+choice.pid,
      detail:choice.title+'\n'+details+(front?'将操作真实鼠标或键盘。请在提示后切换至目标正文，移动或按键可接管。\n':'')+
        (fill?'将发送给 '+model+' 并输入以下文字，请勿输入隐私信息。\n'+value:'只在本机执行，不上传已有正文。')})
    if(response!==1)return '已取消'
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(180000)])
    const progress=msg=>{if(!owner.isDestroyed())owner.webContents.send('progress',msg)}
    const {selectedTask}=await import('./selected.mjs')
    indicator=await showIndicator({owner,job,model:(fill?model+' · ':'')+'FreeFall',observe:preview||action==='inspect',front})
    const [l,t,r,b]=choice.bounds
    indicator.pointer({x:(l+r)/2,y:(t+b)/2,phase:'move'})
    if(preview)return '本机预览（最多 2000 字符）\n'+(await binding.preview(signal)||'没有可预览的文字')
    if(binding)permit=await binding.select(index,action,value,signal)
    const target=permit?.target||'editor'
    task=permit?.task||selectedTask(choice,action,value,signal,progress)
    if(fill){
      const {CUSTOM_LLM_API_KEY:key,CUSTOM_LLM_ENDPOINT:baseUrl}=process.env
      if(!key||!/^https:\/\/api\.91vip\.cloud\/v1\/?$/.test(baseUrl))return '请检查本机模型配置'
      const {runDesktopAgent}=await import('../../desktop/desktop-agent/rpc.mjs')
      await runDesktopAgent('freefall',task,{key,baseUrl,model,execPath,prompt:'先 observe '+target+'，再使用返回的 ref 调用一次 fill。text 必须逐字等于以下 JSON 字符串的值，保留所有分隔符和空格，不含外层引号。回读核实后停止。\n'+JSON.stringify(value)})
      return task.receipt?.verified?'已回读核对，窗口保持打开，未主动保存或提交':'未核实到写入'
    }
    const state=await task.run({target,action:'observe'})
    if(action==='inspect')return state.text
    await task.run({target:'editor',action:'click',ref:state.items[0].ref})
    return '已派发操作，正文未改变，请查看窗口效果'
  }catch(err){
    if(permit?.sent)return task?.receipt?.verified?'输入已回读核实，后续请求中止':'结果待核对，请检查原窗口，禁止直接重试'
    return controller.signal.aborted?'已停止，检查目标后再操作':(task?.signal.reason?.message||err.message).slice(0,120)
  }finally{permit?.close();selected?.binding?.close();indicator?.();job=null}
})
ipcMain.handle('run',async(event,id,model)=>{
  if(!trusted(event)||smoke||job||typeof id!=='string'||!Object.hasOwn(examples,id)||!models.includes(model))return '任务不可用'
  const {scope,prompt}=examples[id]
  const {CUSTOM_LLM_API_KEY:key,CUSTOM_LLM_ENDPOINT:baseUrl}=process.env
  if(!key||!/^https:\/\/api\.91vip\.cloud\/v1\/?$/.test(baseUrl))return '请检查本机模型配置。'
  const progress=s=>{if(!owner.isDestroyed())owner.webContents.send('progress',s)}
  job=new AbortController()
  const signal=AbortSignal.any([job.signal,AbortSignal.timeout(150000)])
  let indicator,task
  try{
    const {startFreefall}=await import('./host.mjs')
    const {runDesktopAgent}=await import('../../desktop/desktop-agent/rpc.mjs')
    const {sourceValues}=await import('./session.mjs')
    progress('正在准备临时窗口')
    task=await startFreefall(scope,signal,execPath)
    const observe=target=>task.run({target,action:'observe'})
    if(scope.editor||scope.excel){
      const target=scope.editor?'editor':'excel'
      const blank=scope.editor?'':'["","",""]'
      if((await observe(target)).text!==blank)throw Error('临时文档内容已变化')
      const destination=scope.editor?'刚打开的空白写字板正文':'刚打开的 FreeFall 工作簿 A1:C1'
      progress('已核对 · '+destination)
      if(!auto){
        const {response}=await dialog.showMessageBox(owner,{type:'question',buttons:['取消','允许写入一次'],
          defaultId:0,cancelId:0,signal:task.signal,message:'允许 '+model+' 操作'+destination+'？',
          detail:'只读取 '+scope.url+' 和临时目标。模型收到公开网页文字、目标描述和写入结果。关闭后不保存。'})
        if(response!==1)return '已取消'
      }
    }
    task.signal.throwIfAborted()
    indicator=await showIndicator({owner,job,model,observe:id==='release'})
    const actions=[]
    const r=await runDesktopAgent('freefall',task,{key,baseUrl,model,prompt,execPath,onStep:s=>{
      actions.push(s)
      progress(s.target+' · '+s.action)
    }})
    const web=await observe('web')
    const values=sourceValues(web.text,scope)
    let actual,ok=false
    if(id==='form'){
      actual=web.items.find(i=>i.kind==='fill')?.value
      ok=actual==='动态中文测试'
    }else if(values){
      actual=id==='release'?r.answer.trim():(await observe(scope.editor?'editor':'excel')).text
      ok=actual===(scope.triple?JSON.stringify(values):values[0])
    }
    if(!ok||![...task.targets.keys()].every(name=>actions.some(s=>s.target===name&&s.action==='observe'))||
       actions.filter(s=>s.action==='fill').length!==Number(id!=='release'))return '未通过结果核验，请检查操作记录。'
    return '已核实 · '+actual
  }catch(e){
    if(task?.uncertain)return '操作结果待核对，请勿重复执行。'
    if(signal.aborted||/已停止/.test(e.message))return '已停止'
    return '未完成 · '+e.message.replaceAll(key,'***').slice(0,100)
  }finally{
    try{await task?.close()}finally{indicator?.();job=null}
  }
})
app.whenReady().then(async()=>{
  owner=new BrowserWindow({width:600,height:640,minWidth:530,minHeight:560,show:!smoke,autoHideMenuBar:true,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,nodeIntegration:false,contextIsolation:true}})
  owner.on('close',()=>{resetChoice();job?.abort()})
  owner.webContents.on('will-navigate',e=>e.preventDefault())
  owner.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  await owner.loadFile(path.join(__dirname,'demo.html'))
  if(auto&&!smoke){
    const result=await owner.webContents.executeJavaScript(`window.ready.then(async()=>{
      const task=document.querySelector('#task')
      task.value='sheet'
      task.dispatchEvent(new Event('change'))
      document.querySelector('#model').value='deepseek-v4.1-flash'
      await document.querySelector('#run').onclick()
      return document.querySelector('#log').textContent
    })`)
    console.log(result)
    assert.match(result,/已核实 · \["v\d+\.\d+\.\d+","Pi-Desktop-Setup-x64\.exe","Pi-Desktop-Setup-arm64\.exe"\]/)
    app.quit()
  }else if(smoke){
    const state=await owner.webContents.executeJavaScript('window.ready.then(()=>{const el=document.querySelector("#task");el.value="sheet";el.dispatchEvent(new Event("change"));return [el.length,document.querySelector("#model").length,document.querySelector("#prompt").textContent,document.querySelector("#stop").disabled,typeof require]})')
    assert.deepEqual(state,[5,4,examples.sheet.prompt,true,'undefined'])
    assert.equal(await owner.webContents.executeJavaScript('window.freefall.run("sheet","gemini-4-helium")'),'任务不可用')
    const selected=await owner.webContents.executeJavaScript(`(async()=>{
      const el=id=>document.getElementById(id)
      el('task').value='existing'
      el('task').dispatchEvent(new Event('change'))
      return [el('selection').hidden,el('action').value,el('run').disabled,el('model').value,await window.freefall.windows()]
    })()`)
    assert.deepEqual(selected,[false,'inspect',true,'deepseek-v4.1-flash',[]])
    console.log('FreeFall UI PASS')
    app.quit()
  }
}).catch(e=>{console.error(e.message);app.exit(1)})
app.on('window-all-closed',()=>app.quit())
