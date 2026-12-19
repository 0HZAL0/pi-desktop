const assert=require('node:assert/strict')
module.exports=async({win,wc,js,act,wait,snap,close,dark,sleep})=>{
  const focusThumb=async (id,title)=>{
    wc.debugger.attach()
    try{
      await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true})
      // Shift+Tab from the linked field reaches the slider in keyboard mode.
      await act("by('"+id+"').focus()")
      for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'Tab',modifiers:['shift']})
      const focused="by('"+id+"-range').matches(':focus-visible')&&getComputedStyle(by('"+id+"-range').firstChild).outlineStyle==='solid'"
      await wait(focused)
      await snap(title)
      assert.ok(await js(focused))
      console.log('PASS keyboard outline',title)
    }finally{wc.debugger.detach()}
  }
  await js('openChat(null,0,info.root)')
  await act("input.blur();showAccount({name:'Alex'})")
  await snap('聊天首页')
  await snap('收起侧栏',"by('hide').click();input.blur()")
  await act("by('show').click();input.blur()");await sleep(330)
  for(const [id,title] of [['model','选择模型'],['effort','思考强度'],['assistant','切换助手']]){
    await act("by('"+id+"').click()")
    await wait("by('"+id+"-menu').matches(':popover-open')")
    await snap(title)
    if(id==='assistant'){
      await snap('新建助手',"by('assistant-create').click()")
      await snap('助手高级选项',"$('.assistant-options summary').click();$('.assistant-options').scrollIntoView({block:'end'})")
    }
    await close()
  }
  await snap('设置顶部',"settings()")
  for(const [id,name] of Object.entries({attachment:'附件大小限制',desktop:'桌面通知',sound:'提示音',game:'游戏模式'})){
    await act("by('options-"+id+"').previousElementSibling.querySelector('button').click()")
    await sleep(320)
    await snap(name,"by('options-"+id+"').scrollIntoView({block:'center'})")
    if(id==='attachment'){
      await snap('附件上限连续值',"by('attachment-limit').value=38;by('attachment-limit').oninput()")
      await act("by('attachment-limit').value=63;by('attachment-limit').oninput()")
      await focusThumb('attachment-limit','附件上限选中块聚焦')
      await act("by('reset-attachment-limit').click()")
      await wait("info.attachmentLimit.mb===info.attachmentLimit.defaultMB")
    }
  }
  await snap('设置底部',"by('list').scrollTop=by('list').scrollHeight")
  await close()
  await snap('本地账户',"settings();manageAccount()")
  await act(`(()=>{const canvas=el('canvas','');canvas.width=canvas.height=400;const ctx=canvas.getContext('2d');ctx.fillStyle='#D97757';ctx.fillRect(0,0,400,400);ctx.fillStyle='white';ctx.font='bold 210px Georgia';ctx.textAlign='center';ctx.fillText('π',200,258);canvas.toBlob(async b=>cropAvatar({type:b.type,bytes:await b.arrayBuffer()}))})()`)
  await wait("by('avatar-crop').open")
  await snap('头像裁剪',"by('crop-in').click()")
  await close()
  await act("settings();manageProviders()");await wait("!!by('provider-new')")
  await snap('模型服务空状态')
  await snap('添加提供商',"by('provider-new').click()")
  await snap('Claude 协议',"$('#provider-protocol [value=claude]').click()")
  await snap('Gemini 协议',"$('#provider-protocol [value=gemini]').click()")
  await snap('手动添加模型',"by('provider-add').click()")
  await snap('高级参数',"by('model-advanced').previousElementSibling.click()")
  await close()
  await act("settings();catalogPanel()");await wait("!!by('catalog-update')")
  await snap('模型数据库')
  await close()
  await act("settings();manageSystemPrompts()");await wait("!!by('prompt-modes')")
  for(const [i,label] of ['聊天','查阅','编程'].entries())await snap(label+'提示词',"by('prompt-modes').querySelectorAll('button')["+i+"].click()")
  await close()
  await snap('插件与功能',"settings();manageFeatures()")
  for(const id of ['picker-counts','code-fold']){
    await act("by('options-"+id+"').previousElementSibling.querySelector('button').click()")
    await sleep(320)
    await snap(id==='code-fold'?'代码折叠设置':'滑块显示数量',"by('options-"+id+"').scrollIntoView({block:'center'})")
    if(id==='code-fold'){
      if(await js("by('code-fold-lines').disabled"))await act("by('options-code-fold').previousElementSibling.querySelector('[role=switch]').click()")
      await snap('代码折叠连续值',"by('code-fold-lines').value=67;by('code-fold-lines').oninput();by('code-fold-lines').onchange()")
      await snap('代码折叠手填超过百行',"by('code-fold-lines').value=150;by('code-fold-lines').oninput();by('code-fold-lines').onchange()")
      assert.equal(await js("features.foldLines"),150)
      await focusThumb('code-fold-lines','超过百行选中块聚焦')
      await act("by('reset-code-fold-lines').click()")
      assert.ok(await js("features.foldLines===features.defaultFoldLines"))
    }
  }
  await close()
  for(const [kind,label] of [['config','软件配置'],['chat','聊天记录']]){
    await act("settings();backupPage('"+kind+"')")
    await wait("!!by('backup-tabs')")
    for(const [value,tab] of Object.entries({export:'导出',import:'导入',points:'恢复点'}))
      await snap(label+tab,"$('#backup-tabs [value="+value+"]').click()")
    await close()
  }
  await snap('检查更新',"settings();manageUpdates()")
  assert.equal(await js("by('update-version').innerText"),'Pi Desktop v'+require('../package.json').version)
  await close()
  for(const [tab,name] of Object.entries({chat:'会话管理',archive:'归档列表',trash:'回收站'})){
    await snap(name,"manageLibrary('"+tab+"')");await close()
  }
  const picker=async(label)=>{
    let view
    for(let i=0;i<120;i++){
      view=win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/picker.html'))?.webContents
      if(view&&await view.executeJavaScript("typeof box!=='undefined'&&box.open&&!!current&&!loading").catch(()=>false))break
      await sleep(60)
    }
    assert.ok(view)
    await snap(label,'',450,view)
    await view.executeJavaScript("get('cancel').click()").catch(()=>{})
    await sleep(300)
  }
  await act("by('add').click()");await picker('附件文件选择器')
  for(const [i,label] of [[1,'查阅'],[2,'编程']]){
    await js('switchMode('+i+')')
    await wait("ready&&chat.mode==="+i)
    await snap(label+'首页',"input.blur()")
    if(i===1){
      await snap('新建项目',"by('new-project').click()")
      await act("by('project-source').click()");await picker('项目文件夹选择器');await close()
      await snap('项目管理',"manageLibrary('project')");await close()
    }
  }
  const original=win.getSize()
  win.setSize(760,550)
  await sleep(350)
  await snap('小窗输入框',"input.focus();input.value='为这份项目说明补充开发环境配置与安装步骤。'.repeat(7)+'请附上运行示例。';input.dispatchEvent(new Event('input'))")
  await snap('小窗设置',"settings()")
  await close()
  await act("input.value='';update()")
  win.setSize(...original);await sleep(350)
}
