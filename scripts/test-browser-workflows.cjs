// Run explicitly with Electron. No remote site, account or model is required.
const {app,BrowserWindow}=require('electron')
const http=require('node:http'),path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
if(!process.argv.includes('--scratch'))throw Error('仅允许使用 --scratch 临时配置')
require('../desktop/browser/startup.cjs')
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pi-browser-workflows-')))
app.setPath('downloads',app.getPath('userData'))
let submits=0,replayHits=0
const server=http.createServer((req,res)=>{
  if(req.url==='/replay-hit'){replayHits++;return res.end('编号甲')}
  if(req.url==='/result'){
    submits++;res.setHeader('content-type','application/json');return res.end('{"ok":true}')
  }
  res.setHeader('content-type','text/html;charset=utf-8')
  if(req.url==='/login')return res.end('<form><input type="password"></form>')
  if(req.url==='/replay-guard')return res.end('<!doctype html><button onclick="fetch(\'/replay-hit\').then(r=>r.text()).then(s=>this.textContent=s)">位置设置</button><button onclick="this.textContent=\'下一项完成\'">下一项</button>')
  if(req.url==='/delayed')return setTimeout(()=>res.end('请求已完成'),200)
  if(req.url==='/double')return res.end('<!doctype html>'+
    '<button ondblclick="this.textContent=\'已双击\'">正常双击</button>'+
    '<button onmousedown="if(event.detail===2)history.pushState(null,\'\',\'?second\')" onclick="this.dispatchEvent(new MouseEvent(\'dblclick\',{bubbles:true}))" ondblclick="if(event.isTrusted)this.textContent=\'误触发\'">中断双击</button>')
  if(req.url==='/readonly')return res.end('<!doctype html><pre>'+'相同正文\n'.repeat(2400)+'</pre><div data-private>保密编号</div><p>正文尾部编号甲</p>')
  if(req.url==='/credentials')return res.end(`<!doctype html>
    <div><span>Bearer </span><span>demo42</span></div>
    <div><span>Authorization:</span><span>Bearer </span><span>other43</span></div>
    <div>后续公开文本</div>`)
  if(req.url==='/receipts')return res.end(`<!doctype html>
    <span hidden data-private id="secret">私密编号甲</span>
    <div data-sensitive><span id="nested">私密编号乙</span><button>私密编号丙</button></div>
    <span id="mixed">内容<span data-private>私密编号丁</span></span>
    <span id="public">公开名称</span>
    <button aria-labelledby="secret nested mixed public">公开控件</button>
    <button aria-labelledby="secret">安全回退名称</button>
    <label for="field" data-private hidden>私密编号戊</label><input id="field">
    <button onclick="setTimeout(()=>fetch('/delayed').then(r=>r.text()).then(s=>this.textContent=s),150)">延迟请求</button>
    <button onclick="location.hash='ok'">正常跳转</button>
    <button onmousedown="location.hash='early'" onclick="this.textContent='不应触发'">按下时跳转</button>
    <button onmousedown="history.pushState(null,'','?early=1')" onclick="this.textContent='不应触发'">按下时改写历史</button>
    <a href="/controls">跨文档跳转</a>`)
  if(req.url==='/review')return res.end(`<!doctype html>
    <button onclick="this.textContent=confirm('继续吗')?'已处理':'取消'">确认一次</button>`)
  if(req.url==='/sample.txt'){
    res.setHeader('content-type','text/plain')
    res.setHeader('content-disposition','attachment; filename="sample.txt"')
    return res.end('download fixture')
  }
  if(req.url==='/frame')return res.end(`<!doctype html><style>body{margin:0}</style>
    <iframe style="position:fixed;top:calc(100vh - 54px);height:400px;transform-origin:top left;transform:scale(.75)"
    srcdoc="<button>可见项</button><div style='height:200px'></div><button>下方项</button>"></iframe>
    <div data-private>私密项</div><button onclick="this.textContent=confirm('继续吗')?'确认':'已取消'">弹窗测试</button>
    <a href="/sample.txt" download>下载样本</a>`)
  if(req.url==='/controls')return res.end(`<!doctype html>
    <input value="sample-42" placeholder="填入" oninput="this.disabled=true">
    <select aria-label="选项" onchange="this.disabled=true"><option>A</option><option>B</option></select>
    <button onclick="window.open('/pre')">弹出</button><button>原地</button>
    <span id="description">下一步</span><button aria-labelledby="description"><span>付款</span></button>
    <button aria-label="继续">登录</button>
    <span hidden data-private id="risk">付款</span><button aria-labelledby="risk">查看详情</button>`)
  if(req.url==='/pre')return res.end('<!doctype html><pre>START\n'+'line of text\n'.repeat(1100)+'END-OF-PRE</pre>')
  if(req.url==='/long'){
    return res.end('<!doctype html><title>长列表</title><input type="text" oninput="this.value=String()"><button disabled>不可用</button>'+
      '<button onclick="setTimeout(()=>this.textContent=12345,850)">延迟更新</button>'+
      '<div style="height:44px"><button>长列表商品信息</button></div>'.repeat(210)+'<button>尾部目标</button>')
  }
  if(req.url==='/upload')return res.end('<title>授权测试</title><input type="file">')
  res.end('<title>Pi 浏览器验证</title><button onclick="fetch(\'/result\',{method:\'POST\'}).then(()=>this.textContent=\'完成\')">执行</button><input type="checkbox"><div style="width:700px">宽度样本</div>')
})
app.whenReady().then(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const url='http://127.0.0.1:'+server.address().port
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true}})
  await win.loadURL('about:blank')
  const host=require('../desktop/browser/host.cjs').host(win)
  for(const type of ['private','write','debug','simulate','download'])await host.ui({op:'access',cmd:'rule',url,type,value:'allow'},'test',2)
  const call=async(action,options={},owner='test')=>JSON.parse((await host.request({action,...options},{owner,mode:2,run:'test',call:randomUUID(),valid:()=>true})).text)
  const {tab,elements}=await call('open',{url})
  await assert.rejects(call('observe',{tab},'other'))
  const first=await call('new_tab',{url},'other')
  assert.ok(first.tab&&first.tab!==tab)
  await assert.rejects(call('new_tab',{url,tab},'other'),/未授权/)
  await call('close',{tab:first.tab},'other')
  const ref=elements.find(e=>e.label==='执行').ref
  await assert.rejects(call('click',{tab,ref,until:'核验码'}),/未执行/)
  await assert.rejects(call('click',{tab,ref,until:'text'}),/未执行/)
  assert.equal(submits,0)
  const startClick=performance.now()
  assert.deepEqual((await call('click',{tab,ref})).verification,{kind:'click',received:true})
  console.log('click ms',Math.round(performance.now()-startClick))
  await call('wait',{tab,until:'response',text:'/result',status:200})
  assert.equal(submits,1)
  await call('replay',{tab,index:1})
  assert.equal(submits,1)
  const matrix=await call('responsive',{tab,devices:['phone','laptop']})
  assert.equal(matrix.devices.length,2)
  assert.equal(matrix.devices[0].issues.scaledViewport,true)
  assert.equal(matrix.devices[0].issues.overflow,false)
  assert.equal(matrix.devices[1].issues.scaledViewport,false)
  const long=await call('open',{url:url+'/long'})
  const target=long.tab
  const refFor=(page,label)=>page.elements.find(e=>e.label===label)?.ref
  const credentials=await call('open',{url:url+'/credentials'})
  const extracted=await call('extract',{tabs:[credentials.tab]})
  for(const page of [credentials,extracted.pages[0]]){
    assert.doesNotMatch(JSON.stringify(page),/demo42|other43/)
    assert.match(page.text,/后续公开文本/)
    assert.equal(page.text.match(/已隐藏/g)?.length,2)
  }
  await call('close',{tab:credentials.tab})
  console.log('PASS split credentials masked in viewport and full document')
  const receipts=await call('open',{url:url+'/receipts'})
  assert.doesNotMatch(JSON.stringify(receipts),/私密编号/)
  assert.ok(refFor(receipts,'公开名称'))
  assert.ok(refFor(receipts,'安全回退名称'))
  await assert.rejects(call('accessibility',{tab:receipts.tab}),/受保护/)
  const press=(page,label,until,text)=>call('click',{tab:page.tab,ref:refFor(page,label),until,text,timeout:4000})
  await new Promise(resolve=>setTimeout(resolve,650))
  const idle=await press(receipts,'延迟请求','idle')
  assert.match(idle.text,/请求已完成/)
  const same=await press(idle,'正常跳转','url','#ok')
  assert.equal(same.verification.received,true)
  assert.equal(same.verification.documentChanged,undefined)
  const early=await press(same,'按下时跳转','text','公开控件')
  assert.doesNotMatch(early.text,/不应触发/)
  assert.equal(early.verification.matched,false)
  assert.equal(early.uncertain,true)
  const again=await call('observe',{tab:receipts.tab})
  const pushed=await press(again,'按下时改写历史')
  assert.doesNotMatch(pushed.text,/不应触发/)
  assert.equal(pushed.verification.received,false)
  assert.equal(pushed.uncertain,true)
  const afterPush=await call('observe',{tab:receipts.tab})
  const navigated=await press(afterPush,'跨文档跳转','text','弹出')
  assert.equal(navigated.verification.documentChanged,true)
  await call('close',{tab:receipts.tab})
  console.log('PASS protected names, delayed network idle and same-document click receipts')
  const doublePage=await call('open',{url:url+'/double'})
  const double=page=>call('double_click',{tab:doublePage.tab,ref:refFor(page,'中断双击')})
  const validDouble=await call('double_click',{tab:doublePage.tab,ref:refFor(doublePage,'正常双击')})
  assert.equal(validDouble.verification.received,true)
  assert.equal(validDouble.verification.kind,'double_click')
  assert.match(validDouble.text,/已双击/)
  const partial=await double(validDouble)
  assert.doesNotMatch(partial.text,/误触发/)
  assert.equal(partial.uncertain,true)
  assert.equal(partial.verification.received,false)
  await assert.rejects(double(partial),/禁止|先观察/)
  await call('close',{tab:doublePage.tab})
  console.log('PASS trusted double-click receipt, interrupted second press and synthetic event rejection')
  const searched=await call('observe',{tab:target,text:'尾部目标'})
  assert.ok(refFor(searched,'尾部目标'))
  const disabled=refFor(searched,'不可用')
  await assert.rejects(call('click',{tab:target,ref:disabled}),e=>/禁用/.test(e.message)&&!e.message.includes('未确认'))
  const rolled=await call('fill',{tab:target,ref:searched.elements.find(e=>e.type==='text').ref,text:'hello'})
  assert.equal(rolled.verification.matched,false)
  assert.equal(rolled.verification.kind,'input_value')
  const capture=await call('screenshot',{tab:target})
  assert.ok(capture.ref)
  const focused=await call('focus',{tab:target,ref:rolled.failedInputs[0]})
  assert.deepEqual(focused.verification,{kind:'focus',focused:true})
  assert.deepEqual(focused.failedInputs,rolled.failedInputs)
  await assert.rejects(call('click',{tab:target,ref:capture.ref,x:1,y:1}),/最新观察|过期/)
  const updated=await call('click',{tab:target,ref:refFor(rolled,'延迟更新'),until:'text',text:'12345',timeout:4000})
  assert.match(updated.text,/12345/)
  const bottom=await call('scroll',{tab:target,y:10000})
  assert.ok(bottom.scrollY>0&&refFor(bottom,'尾部目标'))
  assert.match(bottom.text,/尾部目标/)
  const startShot=performance.now()
  assert.ok((await call('screenshot',{tab:target})).ref)
  console.log('screenshot ms',Math.round(performance.now()-startShot))
  await call('close',{tab:target})
  const pre=await call('open',{url:url+'/pre'})
  assert.match(pre.text,/START/)
  const last=await call('scroll',{tab:pre.tab,y:Math.ceil(pre.remainingY)})
  assert.match(last.text,/END-OF-PRE/)
  assert.doesNotMatch(last.text,/START/)
  const framed=await call('open',{url:url+'/frame'})
  assert.equal(framed.elements.find(e=>e.label==='可见项')?.inView,true)
  assert.equal(framed.elements.find(e=>e.label==='下方项')?.inView,false)
  assert.doesNotMatch(framed.text,/下方项/)
  const {pages}=await call('extract',{tabs:[pre.tab,framed.tab]})
  assert.match(pages[0].text,/START/)
  assert.equal(pages[0].truncated,true)
  assert.match(pages[1].text,/下方项/)
  assert.doesNotMatch(pages[1].text,/私密项/)
  const pending=await call('click',{tab:framed.tab,ref:refFor(framed,'弹窗测试'),until:'response',timeout:1500})
  assert.equal(pending.dialog?.type,'confirm')
  assert.equal(pending.dialog.message,'继续吗')
  await call('answer_dialog',{tab:framed.tab,ref:pending.dialog.ref,checked:false})
  const cancelled=await call('wait',{tab:framed.tab,until:'text',text:'已取消',timeout:2000})
  const saved=await call('click',{tab:framed.tab,ref:refFor(cancelled,'下载样本'),until:'download',timeout:5000})
  assert.ok(saved.verification.matched&&saved.download.ref)
  assert.equal(fs.readFileSync(path.join(app.getPath('downloads'),'sample.txt'),'utf8'),'download fixture')
  console.log('PASS iframe clipping, extraction, in-panel confirm and download reference')
  await call('close',{tab:framed.tab})
  await call('close',{tab:pre.tab})
  console.log('PASS long page, disabled control, rollback, delayed response, screenshot, single large text node')
  const controls=await call('open',{url:url+'/controls'})
  assert.ok(refFor(controls,'查看详情'))
  await assert.rejects(call('accessibility',{tab:controls.tab}),/受保护/)
  const act=(page,action,label,options)=>call(action,{tab:controls.tab,ref:refFor(page,label),...options})
  const selection=await act(controls,'highlight','填入')
  assert.equal(selection.verification.text,'sample-42')
  const filled=await act(controls,'fill','填入',{text:'hello'})
  assert.equal(filled.verification.matched,true)
  await assert.rejects(act(filled,'fill','填入',{text:'again'}),/禁用/)
  const chosen=await act(filled,'select','选项',{text:'B'})
  assert.equal(chosen.verification.matched,true)
  await assert.rejects(act(chosen,'select','选项',{text:'A'}),/禁用/)
  const opened=await act(chosen,'click','弹出',{until:'popup',timeout:2000})
  assert.equal(opened.newTabURL,url+'/pre')
  await assert.rejects(act(opened,'click','原地',{until:'popup',timeout:350}),/等待条件超时/)
  await call('wait',{tab:controls.tab,until:'popup',timeout:350})
  await assert.rejects(call('popup',{},'other'),/未授权/)
  await assert.rejects(call('popup',{tab:'invalid'}),/未授权/)
  const child=await call('popup')
  await assert.rejects(call('popup',{}),/未授权/)
  assert.match(child.text,/START/)
  await call('close',{tab:child.tab})
  await call('close',{tab:controls.tab})
  console.log('PASS locked fields, fresh popup wait and pending popup reuse')
  const snapshot=()=>({model:'fixture',vision:'fixture',plan:async()=>JSON.stringify({summary:'完成'})})
  const ctx={owner:'test',mode:2,snapshot,valid:()=>true,call:randomUUID(),run:'test'}
  await host.request({action:'agent',url,text:'获取标题'},ctx)
  const result=await call('wait_tasks',{timeout:15000})
  assert.equal(result.tasks[0].status,'已完成')
  assert.equal(submits,1)
  const file=path.join(app.getPath('userData'),'attachment.txt')
  fs.writeFileSync(file,'sample')
  host.attach('test',[file])
  const preset=value=>host.ui({op:'access',cmd:'preset',value},'test',2)
  await preset('read')
  await assert.rejects(call('click',{tab,ref}),/仅浏览/)
  for(const action of ['hover','focus','highlight','reveal','scroll'])await assert.rejects(call(action,{tab,ref}),/仅浏览/)
  const readSteps=[]
  const readPlan=async message=>{
    const {allowed,untrusted}=JSON.parse(message),page=JSON.parse(untrusted)
    readSteps.push({allowed,page})
    if(page.offset===undefined)return JSON.stringify({action:'extract'})
    if(page.next!=null)return JSON.stringify({action:'extract',index:page.next})
    return JSON.stringify({summary:page.text.slice(-7)})
  }
  const reader=await host.request({action:'agent',url:url+'/readonly',text:'查阅正文末尾的编号'},
    {...ctx,call:randomUUID(),snapshot:()=>({...snapshot(),plan:readPlan})})
  const readTask=(await call('wait_tasks',{refs:[JSON.parse(reader.text).id],timeout:12000})).tasks[0]
  assert.equal(readTask.status,'已完成',JSON.stringify(readTask.errors))
  assert.match(readTask.summary,/正文尾部编号甲/)
  assert.deepEqual(readSteps.slice(1).map(s=>s.page.offset),[0,3000,6000,9000,12000])
  for(const {allowed,page} of readSteps){
    assert.ok(allowed.includes('extract'))
    assert.ok(!allowed.some(a=>['hover','focus','highlight','reveal','scroll','click'].includes(a)))
    assert.doesNotMatch(page.text,/保密编号/)
  }
  console.log('PASS read-only agent follows sanitized page offsets without scrolling')
  await preset('full')
  await host.ui({op:'access',cmd:'remove',key:url+' write'},'test',2)
  const clickPlan=async message=>{
    const page=JSON.parse(JSON.parse(message).untrusted)
    const button=page.elements.find(e=>e.label==='执行')
    return JSON.stringify(button?{action:'click',ref:button.ref,until:'text',text:'完成'}:{summary:'完成'})
  }
  const auto=await host.request({action:'agent',url,text:'点击执行'},{...ctx,call:randomUUID(),
    snapshot:()=>({...snapshot(),plan:clickPlan})})
  const finished=await call('wait_tasks',{refs:[JSON.parse(auto.text).id],timeout:10000})
  assert.equal(finished.tasks[0].status,'已完成')
  assert.equal(submits,2)
  console.log('PASS full access agent click without a pending write grant')
  let turn=0
  const replayPlan=async message=>{
    const page=JSON.parse(JSON.parse(message).untrusted)
    const first=page.elements[0].ref
    const plan=[
      {action:'click',ref:first,until:'text',text:'编号甲'},
      {action:'click',ref:first},
      {action:'reload'},
      {action:'click',ref:first,until:'stable'},
      {action:'click',ref:page.elements[1].ref},
      {summary:page.text}
    ]
    return JSON.stringify(plan[turn++])
  }
  const replayJob=await host.request({action:'agent',url:url+'/replay-guard',text:'点击位置设置，再点击下一项'},
    {...ctx,call:randomUUID(),snapshot:()=>({...snapshot(),plan:replayPlan})})
  const replayed=(await call('wait_tasks',{refs:[JSON.parse(replayJob.text).id],timeout:15000})).tasks[0]
  assert.equal(replayHits,1)
  assert.equal(replayed.status,'已完成',JSON.stringify(replayed.errors))
  assert.equal(replayed.errors.filter(e=>e.reason.includes('该控件已点击')).length,2)
  assert.match(replayed.summary,/下一项完成/)
  console.log('PASS replay blocked after label, wait and reload changes, other button allowed')
  await preset('ask')
  const uploadPlan=async message=>{
    const state=JSON.parse(JSON.parse(message).untrusted)
    if(state.selected===1)return JSON.stringify({summary:'文件已选定'})
    return JSON.stringify({action:'attach_files',ref:state.elements.find(x=>x.type==='file').ref,refs:[state.files[0].ref]})
  }
  const startUpload=async()=>{
    const result=await host.request({action:'agent',url:url+'/upload',text:'选择附件'},
      {...ctx,call:randomUUID(),snapshot:()=>({...snapshot(),plan:uploadPlan})})
    return JSON.parse(result.text).id
  }
  const progress=async id=>(await call('wait_tasks',{refs:[id],timeout:10000})).tasks[0]
  const approve=ref=>host.ui({op:'job',cmd:'approve',ref,scope:'once'},'test',2)
  const id=await startUpload()
  assert.equal((await progress(id)).permission?.type,'write')
  await approve(id)
  assert.equal((await progress(id)).permission?.type,'upload')
  await approve(id)
  assert.equal((await progress(id)).status,'已完成')
  let state
  const send=win.webContents.send.bind(win.webContents)
  win.webContents.send=(key,value,...args)=>{
    if(key==='pi-event'&&value?.type==='browser-state')state=value
    return send(key,value,...args)
  }
  const other=await startUpload()
  const nextUpload=await progress(other)
  assert.equal(nextUpload.permission?.type,'write',JSON.stringify({status:nextUpload.status,errors:nextUpload.errors,steps:nextUpload.steps,permission:nextUpload.permission?.type}))
  await call('stop_task',{ref:other})
  const cancelledTask=await progress(other)
  assert.equal(cancelledTask.status,'已取消')
  const skipped=await host.request({action:'agent',url,text:'点击执行一次，给我结果'},{...ctx,call:randomUUID()})
  const skippedId=JSON.parse(skipped.text).id
  const missing=await progress(skippedId)
  assert.equal(missing.status,'待复核')
  assert.ok(!missing.summary)
  assert.equal(submits,2)
  await call('stop_task',{ref:skippedId})
  assert.equal(state.tabs.find(t=>t.id===cancelledTask.tab).direct,false)
  await host.ui({op:'access',cmd:'rule',url,type:'write',value:'allow'},'test',2)
  let attempts=0
  const dialogPlan=async message=>{
    const page=JSON.parse(JSON.parse(message).untrusted)
    if(page.text.includes('已处理'))return JSON.stringify({completed:true,summary:'已处理'})
    attempts++
    return JSON.stringify({action:'click',ref:refFor(page,'确认一次'),until:'text',text:'已处理'})
  }
  const dialogJob=await host.request({action:'agent',url:url+'/review',text:'点击确认一次'},
    {...ctx,call:randomUUID(),snapshot:()=>({...snapshot(),plan:dialogPlan})})
  const dialogId=JSON.parse(dialogJob.text).id
  const blocked=await progress(dialogId)
  assert.equal(blocked.status,'待复核')
  assert.ok(blocked.review)
  const prompt=state.tabs.find(t=>t.id===blocked.tab).dialog
  await assert.rejects(host.ui({op:'job',cmd:'review',ref:dialogId},'test',2),/请先处理网页对话框/)
  await host.ui({op:'dialog-answer',id:blocked.tab,ref:prompt.ref,checked:true},'test',2)
  await host.ui({op:'job',cmd:'review',ref:dialogId},'test',2)
  const reviewedJob=await progress(dialogId)
  assert.equal(reviewedJob.status,'已完成')
  assert.equal(reviewedJob.evidence.filter(e=>e.action==='click'&&e.reviewed).length,1)
  assert.equal(attempts,1)
  console.log('PASS reviewed dialog click completes without replay')
  let openedChild=false,reviewed=false
  let auxiliaryReads=0
  const auxiliaryPlan=async message=>{
    const request=JSON.parse(message)
    if(request.review){
      assert.match(JSON.parse(request.untrusted).text,/宽度样本/)
      return JSON.stringify({summary:'宽度样本'})
    }
    return JSON.stringify({action:++auxiliaryReads%2?'frames':'observe'})
  }
  const auxiliary=await host.request({action:'agent',url,text:'读取页面样本'},
    {...ctx,call:randomUUID(),snapshot:()=>({...snapshot(),plan:auxiliaryPlan})})
  const checkedPage=await progress(JSON.parse(auxiliary.text).id)
  assert.equal(checkedPage.status,'已完成')
  assert.equal(checkedPage.summary,'宽度样本')
  assert.equal(auxiliaryReads,5)
  const repeatPlan=async message=>{
    const request=JSON.parse(message)
    if(!openedChild){openedChild=true;return JSON.stringify({action:'new_tab',url})}
    if(request.review){reviewed=true;return JSON.stringify({action:'handoff'})}
    return JSON.stringify({action:'observe'})
  }
  const repeated=await host.request({action:'agent',url,text:'逐页验证任务状态'},
    {...ctx,call:randomUUID(),snapshot:()=>({...snapshot(),plan:repeatPlan})})
  const job=JSON.parse(repeated.text).id
  const handoffTask=await progress(job)
  assert.ok(reviewed)
  assert.equal(handoffTask.status,'等待交还')
  const owned=state.tabs.filter(t=>t.jobId===job)
  assert.equal(owned.length,2)
  assert.ok(owned.some(t=>t.manual&&t.attention))
  await host.ui({op:'job',cmd:'cancel',ref:job},'test',2)
  for(const page of owned){
    const current=state.tabs.find(t=>t.id===page.id)
    assert.ok(!current.jobId&&!current.direct&&!current.paused&&!current.attention)
    await host.ui({op:'close',id:page.id},'test',2)
  }
  console.log('PASS repeated observation handoff and cancelled job tab cleanup')
  for(const [label,kind] of [['下一步','sensitive'],['继续','login'],['查看详情','sensitive']]){
    const page=await call('open',{url:url+'/controls'})
    await assert.rejects(call('click',{tab:page.tab,ref:refFor(page,label)}),/接管/)
    const current=state.tabs.find(t=>t.id===page.tab)
    assert.ok(current.manual&&current.attention)
    assert.equal(current.handoffKind,kind)
    await host.ui({op:'close',id:page.tab},'test',2)
  }
  console.log('PASS visible action protected despite alternate accessible names')
  await assert.rejects(call('open',{url:url+'/login'}),/接管/)
  const login=state.tabs.find(t=>t.handoffKind==='login')
  assert.ok(login?.manual&&login.attention)
  await host.ui({op:'login-again',id:login.id},'test',2)
  console.log('PASS login handoff and reopen')
  const sibling=await call('open',{url})
  const stops=[]
  await host.ui({op:'stop',id:sibling.tab,fromChat:true},'test',2,null,{onBrowserStop:id=>stops.push(id)})
  assert.deepEqual(stops,['test'])
  await assert.rejects(call('open',{url}),/不可用/)
  await assert.rejects(call('observe',{tab}),/不可用/)
  assert.ok(state.tabs.filter(t=>[tab,sibling.tab].includes(t.id)).every(t=>!t.owner&&!t.direct))
  await host.request({action:'tabs'},{...ctx,run:'next',call:randomUUID()})
  console.log('PASS direct stop across tabs and next run')
  win.destroy()
  console.log('浏览器隔离、等待、回放、设备验证与独立任务检查通过')
}).then(()=>{server.close();app.exit(0)},e=>{console.error(e);server.close();app.exit(1)})
