// Extra UI states for the isolated cumulative preview. Never opens an external service.
const {version}=require('../package.json')
const {app}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {pack}=require('../desktop/backup-format.cjs')
module.exports=async({library,js,act,wait,snap,close,dark,sleep,win,wc})=>{
  wc.debugger.attach()
  try{
    await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true})
    await capture()
  }finally{wc.debugger.detach()}

  async function capture(){
  const data=app.getPath('userData'),root=process.cwd()
  assert.match(path.basename(data),/^pi-test-/)
  const c=library.chats[0]
  const saved=library.chats
  const row=title=>({id:randomUUID(),mode:0,assistantId:'',folder:root,title})
  library.chats=[c,{...row('读书笔记 · 设计系统与交互细节'),pinnedAt:Date.now()},
    {...row('上季度复盘'),archivedAt:Date.now()},row('项目周报 · '+'跨平台桌面应用的交互设计与反馈'.repeat(6))]
  library.trash=[{kind:'chat',id:randomUUID(),mode:0,folder:root,deletedAt:Date.now(),chats:[row('旧版文案与配色方案')]}]
  await js('refreshLibrary()')
  await snap('置顶和长标题',"input.blur()")
  await snap('会话右键菜单',`$('#recent .recent-row').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:154,clientY:210}))`)
  await wait("!!by('session-menu')")
  await snap('右键删除确认',"by('session-menu').lastElementChild.click()")
  await close()
  await snap('归档会话管理',"manageLibrary('archive')")
  assert.ok(await js("by('list').innerText.includes('上季度复盘')"))
  await snap('回收站和保留策略',"manageLibrary('trash')")
  await wait("!!$('#list [aria-label=永久删除]')")
  assert.ok(await js("(()=>{const old=$('.library-options [aria-pressed=true]');old.focus();renderLibrary();return !old.isConnected&&document.activeElement===$('.library-options [aria-pressed=true]')})()"))
  console.log('PASS library option focus after redraw')
  await snap('永久删除确认',"$('#list [aria-label=永久删除]').click()")
  await act("by('confirm-cancel').click()")
  await close()
  library.chats=saved;library.trash=[]
  await js('refreshLibrary()')
  const endpoint=JSON.parse(fs.readFileSync(path.join(data,'models.json'))).providers.fixture.baseUrl
  assert.match(endpoint,/^http:\/\/127\.0\.0\.1:/)
  await act('settings();manageProviders()');await wait("!!by('provider-new')")
  await act("by('provider-new').click();by('provider-name').value='本地测试服务';by('provider-url').value='"+endpoint+"';by('provider-key').value='demo-secret';by('provider-fetch').click()")
  await wait("!!$('.remote-models input')")
  await snap('选择上游模型',"$('.remote-models input').click()")
  await act("$('.provider-dialog .primary').click()")
  await wait("!$('.provider-dialog')")
  await snap('未保存更改提示',"by('close').click()")
  await wait("by('unsaved').open")
  await act("$('#unsaved [value=discard]').click()");await close()
  const payload=await require('../desktop/backup-chats.cjs').snapshot({library,root,data},{modes:[0,1,2],scope:'all',archived:true,attachments:true},async()=>{})
  const config={settings:{attachmentMB:12},providers:[{name:'示例服务',protocol:'gpt',url:'https://example.org/v1',models:[{id:'demo'}]}]}
  async function drop(kind,bytes){
    const file=kind==='chat'?'sample.pichat':'sample.piconfig'
    await js(`$('.backup-drop').ondrop({preventDefault(){},stopPropagation(){},dataTransfer:{files:[new File([Uint8Array.from(${JSON.stringify([...bytes])})],'${file}')]}})`)
  }
  for(const [kind,label] of [['config','软件配置'],['chat','聊天记录']]){
    await act("settings();backupPage('"+kind+"')")
    await wait("!!by('backup-tabs')&&!by('backup-tabs').inert")
    await sleep(320)
    await act("$('#backup-tabs [value=import]').click()")
    await wait("!!$('.backup-drop')")
    await drop(kind,await pack(kind,kind==='chat'?payload:config,'',version))
    await wait("!!$('.backup-card')")
    assert.ok(await js("$('.backup-card').textContent.includes('Pi Desktop v"+version+"')"))
    await snap(label+'导入预览',kind==='config'?"$('.backup-providers').open=true":"")
    await close()
  }
  await act("settings();configBackup()");await sleep(440)
  await act("$('#backup-tabs [value=import]').click()");await wait("!!$('.backup-drop')")
  await drop('config',await pack('config',config,'test-only-123',version))
  await wait("!!$('.backup-password')")
  await snap('加密备份提示')
  await close()
  await snap('压缩失败与重试',"insights.compactFailure('本地模拟连接中断，请稍后重试。')")
  await act('note()')
  const activeId=await js('chat.id')
  library.queueJournal={[activeId]:{held:{steering:['先核对已完成的要点'],followUp:['校对摘要中的日期','校对摘要中的日期']},status:{steering:['uncertain'],followUp:['returned','unsent']}}}
  await js('navigation.recover()')
  await snap('断线待核对与相同文本',"by('queue').click()")
  assert.equal(await js("document.querySelectorAll('.queue-dialog .task-row').length"),3)
  await close()
  library.queueJournal={};await js('navigation.recover()')
  const m={provider:'fixture',id:'fixture',name:'Pi Local'}
  const task={id:'review',name:'整理会议记录',enabled:true,time:'08:00',budget:1,currency:'USD',steps:[{model:m,message:'整理会议纪要。'},{model:m,message:'核对截止日期并列出行动项。'}]}
  library.workflows=[task]
  const run={taskId:task.id,name:task.name,status:'运行中',at:Date.now(),currency:'USD',cost:.08,budget:1,steps:[{id:c.id,model:m.name,cost:.08}]}
  library.executions=[run]
  const engine=require('../desktop/workflows.cjs').workflows({library,save(){},locked:()=>false,pool:()=>null})
  for(const inflight of [false,true]){
    run.inflight=inflight;run.status='运行中';engine.recover()
    await act("studio.open('tasks')")
    await wait("!!$('.studio-body summary')")
    assert.equal(await js("Array.from(document.querySelectorAll('.studio-body button')).some(b=>b.textContent==='恢复')"),!inflight)
    await snap(inflight?'工作流结果不明禁止重发':'工作流重启待恢复')
    await close()
  }
  library.workflows=[];library.executions=[]
  {
    await act("modeButtons[0].focus()")
    for(const [keyCode,i] of [['End',2],['Home',0]]){
      for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode})
      await wait("ready&&chat.mode==="+i+"&&document.activeElement===modeButtons[chat.mode]&&$('#tooltip:popover-open')?.textContent===modes[chat.mode][0]")
      await snap('模式键盘提示 '+keyCode)
      assert.ok(await js("!!$('#tooltip:popover-open')"))
    }
    await act('input.focus();input.blur()')
  }
  await act("assistantEditor({id:'sample',name:'写作助手',text:'协助梳理文章结构并校对文字。'})")
  await wait("!!$('.assistant-extra button:last-child')")
  await sleep(350)
  await snap('助手删除确认',"$('.assistant-extra button:last-child').click()")
  assert.ok(await js("document.activeElement===$('#popconfirm button:last-child')"))
  await close()
  await js("switchMode(2)")
  await wait("ready&&chat.mode===2")
  const folder=path.join(root,'desktop'),old=library.projectsByMode[2],chats=library.chats
  try{
    for(const empty of [false,true]){
      const title=empty?'空项目':'设计文档 · 跨平台客户端研发与测试记录'
      library.projectsByMode[2]={...old,folders:[root,folder],projectMeta:{[folder]:{title}}}
      library.chats=[...chats,{...row('另一个模式'),folder,mode:1},...empty?[]:[
        {...row('整理主题与色彩'),folder,mode:2},{...row('评审与反馈'),folder,mode:2,archivedAt:Date.now()}]]
      await js('refreshLibrary()')
      await sleep(380)
      await act("$('.project-toggle').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:150,clientY:200}))")
      await sleep(220)
      await snap(empty?'空项目移除确认':'移除项目与归档范围',"by('session-menu').lastElementChild.click()")
      const scope=await js("$('.project-scope').textContent")
      assert.ok(scope.includes(title)&&scope.includes(empty?'0 条会话（含 0 条已归档）':'2 条会话（含 1 条已归档）'),scope)
      await act("$('#popconfirm button:last-child').click()")
      await close()
      if(!empty){
        await act("manageLibrary('project')")
        await sleep(360)
        await snap('项目管理移除范围',"$('#list [aria-label=删除项目]').click()")
        assert.ok(await js("confirmation.textContent.includes('2 条会话（含 1 条已归档）')"))
        await act("by('confirm-cancel').click()")
        await close()
      }
    }
  }finally{
    library.projectsByMode[2]=old;library.chats=chats
    await js('refreshLibrary()')
    await js('switchMode(0)')
    await wait('ready&&chat.mode===0')
  }
  await sleep(540)
  await act("$('#recent .archive-action').focus();$('#recent .archive-action').click()")
  await wait("!!$('#popconfirm:popover-open')")
  await snap('侧栏原位归档确认')
  assert.equal(await js("by('popconfirm').textContent"),'归档取消')
  await close()
  if(dark)console.log('PASS sidebar, backup preview, recovery, blocked retries')
  }
}
