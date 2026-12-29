// npm run test:ui-consistency — isolated Electron profile and loopback model only.
const {app}=require('electron')
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('需要隔离测试环境')
const errors=[]
app.on('web-contents-created',(_,wc)=>wc.on('console-message',details=>{
  if(details.level==='error')errors.push(details.message)
}))
require('../desktop/smoke.cjs').check=async win=>{
  const wc=win.webContents
  const js=code=>wc.executeJavaScript(code)
  async function until(code){
    for(let i=0;i<240;i++){
      if(await js(code))return
      await wait(50)
    }
    throw Error('等待超时 '+code)
  }
  const click=selector=>js("document.querySelector("+JSON.stringify(selector)+").click()")
  const button=(selector,name)=>js("[...document.querySelectorAll("+JSON.stringify(selector+" button")+")].find(b=>b.textContent.startsWith("+JSON.stringify(name)+")).click()")
  const press=async(keyCode,modifiers=[])=>{
    wc.sendInputEvent({type:'keyDown',keyCode,modifiers})
    wc.sendInputEvent({type:'keyUp',keyCode,modifiers})
    await wait(200)
  }
  const tab=scope=>js("by('pref-tabs').selectOption("+JSON.stringify(scope)+")")
  const closeSettings=async()=>{
    await js("if(modal.open)modal.close()")
    await until("!by('prefwrap')")
  }
  const transfer=async reset=>{
    await button('#feature-footer',reset?'恢复默认':'从其他模式复制')
    await until("!!$('.pref-transfer[open] .pref-patch')")
    return js("$('.pref-transfer[open] .pref-patch').innerText")
  }
  const apply=async()=>{
    await click('.pref-transfer[open] .primary')
    await until("!$('.pref-transfer[open]')")
  }
  try{
    win.setContentSize(1360,860)
    await until("typeof ready!=='undefined'&&ready")
    assert.match(app.getPath('userData'),/pi-test-/)
    await js("settings()")
    await tab('code')
    await button('#prefrail','联网与浏览器')
    await button('#list','搜索接口与网页读取')
    await until("!!$('.studio[open] input[placeholder^=SearXNG]')")
    assert.match(await js("$('.studio-access').textContent"),/编程模式/)
    assert.equal(await js("$('.studio[open] .segments')"),null)
    await js("$('.studio[open] input[placeholder^=SearXNG]').value='https://code.example.invalid/search'")
    await button('.studio[open]','保存')
    await until("call('resources',{id:chat.id,key:'web',webMode:2,op:'get'}).then(s=>s.search==='https://code.example.invalid/search')")
    assert.equal(await js("call('resources',{id:chat.id,op:'get'}).then(s=>s.search)"),'')
    await js("$('.studio[open]').close()")
    await wait(350)
    await closeSettings()
    console.log('PASS 02 选中的联网设置与主会话隔离')

    await js("preferencesUI.save(2,{log:'full',continuation:'manual',link:'system',quickTools:['star']})")
    await js("preferencesUI.save(1,{observation:'ocr',log:'status'})")
    await js("settings()")
    await tab('code')
    const preview=await transfer(true)
    for(const pair of ['完整显示 → 精简显示','手动继续 → 智能续接','系统浏览器 → 内置浏览器','收藏 → 侧边聊天、文件预览、控制台、收藏'])assert.ok(preview.includes(pair),preview)
    await click('.pref-transfer[open] footer button')
    await tab('chat')
    const summary=await transfer(false)
    assert.match(summary,/单次窗口观察仅适用于查阅/)
    assert.equal(await js("!!$('.pref-transfer[open] [data-key=observation]')"),false)
    await apply()
    assert.equal(await js("preferencesUI.active().log"),'status')
    assert.equal(await js("preferencesUI.active().observation"),'image')
    await js("preferencesUI.save(-1,{accent:'blue',shortcuts:{search:'Ctrl+J',new:''}})")
    await tab('general')
    await button('#prefrail','交互与限制')
    await click('#feature-contextRing')
    await js("features.setPickerRows('modelRows',7);features.setFoldLines(112);by('pref-concurrency').querySelector('.segments').selectOption('5')")
    await js("call('setAttachmentLimit',18)")
    await until("navigation.state.limit===5&&info.attachmentLimit.mb===18")
    const general=await transfer(true)
    for(const pair of ['蓝色 → 默认橙','搜索会话','Ctrl+J → Ctrl+K','未绑定 → Ctrl+N','上下文圆环','关闭 → 开启','5 → 3','7 个 → 5 个','18 MB → 5 MB'])assert.ok(general.includes(pair),general)
    await click('.pref-transfer[open] [data-key=accent]')
    await apply()
    const inspect="[features.enabled('contextRing'),features.pickerRows('modelRows'),features.foldLines,navigation.state.limit,info.attachmentLimit.mb,preferencesUI.common().accent,preferencesUI.common().shortcuts]"
    await until("navigation.state.limit===3&&info.attachmentLimit.mb===5")
    assert.deepEqual(await js(inspect),[true,5,112,3,5,'blue',{}])
    await button('#feature-footer','撤销')
    await until("navigation.state.limit===5&&info.attachmentLimit.mb===18&&!by('list').inert")
    assert.deepEqual(await js(inspect),[false,7,112,5,18,'blue',{search:'Ctrl+J',new:''}])
    await transfer(true)
    await js("call('setConcurrency',4)")
    await until("navigation.state.limit===4")
    await apply()
    assert.deepEqual(await js(inspect),[false,7,112,4,18,'blue',{search:'Ctrl+J',new:''}])
    await transfer(true)
    await apply()
    await closeSettings()
    console.log('PASS 05 06 07 字段名称、专属选项、选择性恢复、撤销和过期预览')

    await click('#summary-toggle')
    await click('#summary-pin')
    await click('#model')
    await until("by('model-menu').matches(':popover-open')")
    await js("by('model-filter').focus();by('model-filter').value='Local';by('model-filter').oninput()")
    await press('Escape')
    await until("!by('model-menu').matches(':popover-open')")
    assert.ok(await js("!by('overview').hidden&&document.body.classList.contains('summary-docked')"))
    await click('#summary-pin')
    await press('Escape')
    await until("by('overview').hidden")
    await js("input.value='测试排队 slow';submit();void 0")
    await until("!!busy&&article.innerText.includes('Hello')")
    for(const text of ['消息一','消息二']){
      await js("input.value="+JSON.stringify(text)+";input.dispatchEvent(new Event('input'));dispatchDraft('followUp');void 0")
      await until("navigation.pending.followUp.includes("+JSON.stringify(text)+")")
    }
    await click('.queued-message [aria-label=更多]')
    await until("!!$('.queue-actions:popover-open')")
    await press('Escape')
    await until("!$('.queue-actions:popover-open')")
    await wait(350)
    assert.ok(await js('!!busy'))
    assert.deepEqual(await js('navigation.pending.followUp'),['消息一','消息二'])
    await press('Escape')
    await until("!busy")
    console.log('PASS 01 04 Escape 逐层关闭菜单、保留摘要和运行队列')
    assert.deepEqual(errors,[])
    app.exit(0)
  }catch(error){
    console.error(error,errors)
    console.error(await js("[by('notice')?.textContent,document.activeElement?.id,document.querySelector('dialog[open]')?.innerText.slice(0,600)]").catch(()=>null))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
