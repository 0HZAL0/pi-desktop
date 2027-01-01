// Structural assertions rather than absolute timings, so these regressions
// also run on slower PCs. Always use the fixture provider and an empty profile.
const {app}=require('electron')
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('需要隔离测试环境')
const child=require('node:child_process'),spawn=child.spawn,agents=[]
child.spawn=function(file,args,...rest){
  const p=spawn.call(this,file,args,...rest)
  if(args?.includes('rpc')&&args.includes('--session-dir'))agents.push(p)
  return p
}
require('../desktop/smoke.cjs').check=async win=>{
  const wc=win.webContents,js=code=>wc.executeJavaScript(code)
  const errors=[]
  wc.on('console-message',e=>{if(e.level==='error')errors.push(e.message)})
  async function until(condition){
    for(let i=0;i<300;i++){if(await js(condition))return;await wait(40)}
    throw Error('等待超时 '+condition)
  }
  try{
    assert.match(app.getPath('userData'),/pi-test-/)
    await until("typeof ready!=='undefined'&&ready&&!!window.piWorkspace")
    await js(String.raw`
      window.perfTest={
        fixture(n){
          return Array.from({length:n},(_,i)=>[
            {role:'user',entryId:'q'+i,content:'问题 '+i,timestamp:10000*i},
            {role:'assistant',entryId:'a'+i,stopReason:'stop',content:'回答 '+i+'\n\n~~~js\nconst a = '+i+';\n~~~',timestamp:10000*i+2,durationMs:100}
          ]).flat()
        },
        frame:()=>new Promise(resolve=>requestAnimationFrame(()=>resolve()))
      }
      chat.title='渲染检查';active(chat.title)
      render(perfTest.fixture(12));true`)
    await wait(300)
    const layout=await js(`(async()=>{
      const t=perfTest,data=t.fixture(13)
      const answer=article.querySelector('.final-answer'),bar=answer.querySelector('.message-actions')
      const wrap=answer.querySelector('.code-wrap')
      wrap.click()
      const chosen=wrap.ariaPressed
      let reads=0
      const width=Object.getOwnPropertyDescriptor(Element.prototype,'clientWidth').get
      Object.defineProperty(article,'clientWidth',{configurable:true,get(){reads++;return width.call(this)}})
      render(data,true,el('div','answer'))
      const seen=new MutationObserver(()=>{})
      seen.observe(bar,{childList:true,attributes:true,subtree:true})
      for(let i=0;i<10;i++)bar.arrange()
      const changes=seen.takeRecords().length
      seen.disconnect()
      delete article.clientWidth
      const same=answer.isConnected&&wrap.ariaPressed===chosen
      const updated=structuredClone(data)
      updated[1].versions=[{role:'assistant',at:1,count:2}]
      render(updated,true,el('div','answer'))
      return {reads,changes,same,changed:!answer.isConnected,
        count:article.querySelectorAll('.final-answer').length,version:article.querySelector('.version-count')?.textContent,
        wrapped:article.querySelector('.code-wrap').ariaPressed===chosen}
    })()`)
    assert.deepEqual(layout,{reads:0,changes:0,same:true,changed:true,count:13,version:'2 / 2',wrapped:true})
    assert.deepEqual(await js(`(()=>{
      const bar=article.querySelector('.final-answer .message-actions')
      bar.querySelector('.message-more').click()
      const menu=document.querySelector('.action-layout-menu[aria-label="消息操作"]')
      const rows=[...menu.querySelectorAll('.action-row')]
      const missing=rows.filter(row=>row.firstElementChild.firstElementChild?.localName!=='svg').map(row=>row.textContent)
      const side=rows.find(row=>row.textContent.includes('在侧边聊天中打开'))
      side.querySelector('[aria-label="固定到操作栏"]').click()
      const visible=bar.querySelector('[data-action="side"]:not([hidden]) svg')
      menu.lastElementChild.click()
      menu.lastElementChild.click()
      const extra=el('div','message-actions')
      const custom=button(null,'',()=>{})
      custom.actionGlyph='quote';custom.ariaLabel='额外操作'
      extra.append(copyMessage('文字','复制回答'),custom)
      messageLayout.setup(extra,'assistant',chat.mode)
      return {missing,pinned:!!visible,reset:bar.querySelector('[data-action="side"]').hidden,
        closed:!menu.isConnected,custom:custom.firstElementChild?.localName}
    })()`),{missing:[],pinned:true,reset:true,closed:true,custom:'svg'})
    assert.ok(await js(`(()=>{
      feed.scrollTop=100;updateJump()
      const seen=new MutationObserver(()=>{})
      seen.observe(jumpLatest,{childList:true,attributes:true,subtree:true,characterData:true})
      for(let i=0;i<20;i++)updateJump()
      const changed=seen.takeRecords().length
      seen.disconnect()
      return !changed&&!jumpLatest.hidden
    })()`))
    console.log('PASS 操作栏批量布局、历史复用、回答版本与换行偏好、滚动无重复写入')
    await js(String.raw`
      perfTest.synchronous=0
      perfTest.highlight=hljs.highlight
      hljs.highlight=(...args)=>{perfTest.synchronous++;return perfTest.highlight(...args)}
      perfTest.long='const a = "<img onerror=alert(1)>";\n'.repeat(300)
      render([{role:'assistant',content:'~~~js\n'+perfTest.long+'~~~'}])
      perfTest.code=article.querySelector('pre code')
      if(perfTest.code.querySelector('span.hljs-keyword'))throw Error('长代码同步高亮')
      setCodeWrap(article.querySelector('.code-wrap'),true)
      true`)
    await until("perfTest.code.querySelectorAll('.hljs-keyword').length===300")
    assert.equal(await js('perfTest.synchronous'),0,'必须由后台线程计算长代码颜色')
    await js('hljs.highlight=perfTest.highlight;true')
    assert.ok(await js("perfTest.code.textContent===perfTest.long&&!perfTest.code.querySelector('img')&&perfTest.code.querySelectorAll('.line-start').length===300"))
    await js(String.raw`
      const staleAnswer=article.querySelector('.answer')
      markdown(staleAnswer,'~~~js\n'+perfTest.long+'const b = true;\n~~~')
      markdown(staleAnswer,'~~~txt\n新的内容\n~~~')
      true`)
    await wait(400)
    assert.ok(await js("article.querySelector('pre').textContent.trim()==='新的内容'&&!article.querySelector('pre .hljs-keyword')"))
    console.log('PASS 长代码异步着色、保留原文与行号、丢弃过期任务')
    await js(String.raw`
      {
        const t=perfTest
        const block='~~~js\n'+t.long+'~~~'
        render([{role:'assistant',content:block}])
        t.selected=article.querySelector('pre code')
        t.range=document.createRange()
        const text=document.createTreeWalker(t.selected,NodeFilter.SHOW_TEXT).nextNode()
        t.range.setStart(text,0);t.range.setEnd(text,5)
        const selection=getSelection()
        selection.removeAllRanges();selection.addRange(t.range)
        t.side=el('div','side-log')
        document.body.append(t.side)
        codeColors.sideSearch(t.side,true)
        markdown(t.side,block)
        t.probe=el('div','answer')
        document.body.append(t.probe)
        markdown(t.probe,block)
      }
      true`)
    await until("!!perfTest.probe.querySelector('.hljs-keyword')")
    assert.ok(await js("getSelection().toString()==='const'&&!perfTest.selected.querySelector('.hljs-keyword')&&!perfTest.side.querySelector('.hljs-keyword')"))
    await js(`
      CSS.highlights.set('search-hit',new Highlight(perfTest.range))
      getSelection().removeAllRanges()
      codeColors.sideSearch(perfTest.side,false)
      true`)
    await until("!!perfTest.side.querySelector('.hljs-keyword')")
    assert.ok(await js("perfTest.range.toString()==='const'&&!perfTest.selected.querySelector('.hljs-keyword')"))
    await js("perfTest.side.remove();perfTest.probe.remove();codeColors.clearSearch();true")
    await until("!!perfTest.selected.querySelector('.hljs-keyword')")
    console.log('PASS 异步高亮保留选区、主会话与侧边搜索范围，解除后补上颜色')
    await js(`
      perfTest.history=n=>{
        const data=perfTest.fixture(n)
        data[25].content+='\\n\\n[测试链接](https://example.org/offscreen)'
        return data
      }
      render(perfTest.history(100))
      perfTest.last=article.querySelector('[data-entry="a99"]')
      true`)
    await wait(220)
    assert.ok(await js("transcript.records.length===100&&article.querySelectorAll('.final-answer').length<=24&&distanceToEnd()<2"))
    assert.ok(await js(`(()=>{
      const first=article.querySelector('.question')
      const previous=first.previousElementSibling
      if(!previous?.matches('.history-space'))return false
      first.nextElementSibling.querySelector('button').dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true}))
      return !previous.isConnected&&article.querySelectorAll('.final-answer').length<=30
    })()`),'键盘跨页不得一次挂载全部历史')
    assert.ok(await js(`(()=>{
      const links=historyPages.sources()
      if(links.length!==1||links[0].isConnected)return false
      const target=historyPages.sourceNode(links[0])
      return target.isConnected&&target.href==='https://example.org/offscreen'&&
        [...historyPages.messages()].filter(m=>m.authored).length===200
    })()`))
    const delta=await js(`(()=>{
      feed.scrollTop-=24
      const y=perfTest.last.getBoundingClientRect().top
      historyPages.ensure(m=>m.entryId==='q41')
      return Math.abs(y-perfTest.last.getBoundingClientRect().top)
    })()`)
    assert.ok(delta<=1,'追加历史后可见消息移位 '+delta)
    await js("feed.scrollTop=0")
    await until("!!article.querySelector('[data-entry=q0]')")
    await js(`
      perfTest.first=article.querySelector('[data-entry="a0"]').closest('.answer')
      perfTest.first.querySelector('.code-wrap').click()
      perfTest.wrap=perfTest.first.querySelector('.code-wrap').ariaPressed
      bottom()
      for(const i of [9,28,51,67,72])historyPages.ensure(m=>m.entryId==='q'+i)
      render(perfTest.history(101),true,el('div','answer'));true`)
    await wait(220)
    assert.ok(await js("perfTest.last.isConnected&&perfTest.first.isConnected&&perfTest.first.querySelector('.code-wrap').ariaPressed===perfTest.wrap&&article.querySelectorAll('.final-answer').length<50"))
    await js(`
      const mid=perfTest.fixture(101)[60]
      locateMessage('问题 30',{key:messageIdentity.key(mid)})
      true`)
    assert.ok(await js("CSS.highlights.get('search-hit')?.size>0&&!!article.querySelector('[data-entry=q30]')"))
    await js(`
      by('directory').click()
      true`)
    assert.equal(await js("document.querySelectorAll('.directory-dialog .panel-stack>button').length"),202)
    assert.ok(await js("article.querySelectorAll('.final-answer').length<60"),'打开目录不应挂载全部历史')
    await js("document.querySelector('.directory-dialog').close();true")
    assert.ok(await js(`(()=>{
      const point=historyPages.questionAnchor(article.querySelector('[data-entry=a30]'))
      const changed=perfTest.history(101)
      changed[60].entryId='another-id'
      render(changed,false,null,null,true)
      return point.index===30&&historyPages.questionAt(point.index)?.nextElementSibling?.dataset.entry==='another-id'&&
        article.querySelectorAll('.final-answer').length<=30
    })()`),'切换版本后按完整历史的问题序号恢复定位')
    assert.ok(await js(`(()=>{
      const data=perfTest.history(100)
      render(data)
      if(!article.firstElementChild.matches('.history-space'))return false
      render(data.slice(0,16),true,el('div','answer'))
      return !article.querySelector('.history-space')&&article.querySelectorAll('.final-answer').length===8&&
        !!article.querySelector('[data-entry=q0]')
    })()`),'历史截短后，不能复用失去观察器的旧占位页')
    await js(`
      {
        const sample=perfTest.fixture(50)
        for(const [i,m] of sample.entries()){
          if(m.role==='assistant')m.content='显示高度相同'.padEnd(i<72?31:32,' ')
        }
        render(sample)
      }
      true`)
    await until("!!article.querySelector('.history-space')?.column")
    await js(`(async()=>{
      perfTest.density=preferencesUI.active().density
      perfTest.initialGap=article.querySelector('.history-space').style.height
      const density=perfTest.density==='relaxed'?'compact':'relaxed'
      await preferencesUI.save(chat.mode,{density})
      bottom()
    })()`)
    await until(`!!article.querySelector('.history-space')?.column&&
      article.querySelector('.history-space').style.height!==perfTest.initialGap`)
    assert.ok(await js(`(()=>{
      const before=article.getBoundingClientRect().height
      const last=article.lastElementChild.getBoundingClientRect().bottom
      historyPages.ensure()
      return Math.abs(article.getBoundingClientRect().height-before)<1&&
        Math.abs(article.lastElementChild.getBoundingClientRect().bottom-last)<1
    })()`),'长度只差一个空格的同版式消息应使用邻近样本校准占位高度')
    await js("render([]);preferencesUI.save(chat.mode,{density:perfTest.density})")
    console.log('PASS 百轮历史按需挂载、滚动锚点、阅读密度校准、手动换行、旧消息定位与完整目录')
    await js(`
      {
        const data=perfTest.fixture(50)
        for(const m of data)if(m.role==='assistant')m.content='窄栏换行时仍需保持阅读位置。'.repeat(12)
        render(data)
        perfTest.wide=article.clientWidth
      }
      true`)
    await until("!!article.querySelector('.history-space')?.column&&distanceToEnd()<=1")
    await wait(180)
    await js("by('web-toggle').click();true")
    await until("!by('pi-browser').hidden&&article.clientWidth<perfTest.wide")
    await wait(450)
    const bottomGap=await js('distanceToEnd()')
    assert.ok(Math.abs(bottomGap)<1.1,'展开分屏后离开最新回答 '+bottomGap)
    await js(`
      {
        historyPages.ensure(m=>m.entryId==='a25')
        const p=article.querySelector('[data-entry=a25]').closest('.answer').querySelector('p')
        feed.scrollTop+=p.getBoundingClientRect().top-feed.getBoundingClientRect().top-6
      }
      true`)
    await wait(450)
    assert.ok(await js(`(()=>{
      perfTest.mark=readResizeAnchor(feed)
      if(!perfTest.mark?.range)return false
      document.querySelector('.wb-top [data-op=hide]').click()
      return true
    })()`))
    await until("by('pi-browser').hidden&&article.clientWidth===perfTest.wide")
    await wait(450)
    const movement=await js(`(()=>{
      const {range,offset}=perfTest.mark
      return range.getBoundingClientRect().top-feed.getBoundingClientRect().top-offset
    })()`)
    assert.ok(Math.abs(movement)<1.1,'关闭分屏时阅读行移位 '+movement)
    await js("render([]);true")
    console.log('PASS 展开分屏保持最新回答，阅读旧消息时保留相同文字位置')
    await js(`
      perfTest.original=info.library.chats
      info.library.chats=Array.from({length:1000},(_,i)=>({mode:info.mode,id:'item'+i,title:'旧标题 '+i,folder:info.root}))
      recent()
      perfTest.row=by('recent').firstElementChild
      perfTest.rail=by('history-list')
      true`)
    await wait(160)
    assert.ok(await js("by('recent').childElementCount===1000&&by('recent').querySelectorAll('.pin-action').length<100"))
    await js(`
      info.library.chats=structuredClone(info.library.chats)
      info.library.chats[0].title='新标题'
      info.library.chats[0].pinnedAt=1234
      recent()
      perfTest.height=perfTest.rail.scrollHeight
      perfTest.rail.scrollTop=perfTest.height
      true`)
    await until("!!by('recent').lastElementChild.querySelector('.archive-action')")
    assert.ok(await js(`perfTest.row===by('recent').firstElementChild&&perfTest.row.firstChild.dataset.tip==='新标题'&&
      perfTest.row.querySelector('.pin-action').ariaLabel==='取消置顶'&&by('pinned').firstElementChild.dataset.chatId==='item0'&&
      Math.abs(perfTest.height-perfTest.rail.scrollHeight)<2`))
    const focus=await js(`(()=>{
      const row=by('recent').children[500]
      row.firstElementChild.focus()
      return {match:document.activeElement===row.firstElementChild,target:document.activeElement.tagName,
        id:document.activeElement.closest('[data-chat-id]')?.dataset.chatId}
    })()`)
    assert.deepEqual(focus,{match:true,target:'BUTTON',id:'item500'})
    await js("info.library.chats=perfTest.original;recent();true")
    console.log('PASS 千条侧栏、滚动到末尾、同一行改名与置顶、离屏键盘聚焦')
    async function send(text){
      await js(`input.value=${JSON.stringify(text)};input.dispatchEvent(new Event('input',{bubbles:true}));by('send').click();true`)
      await until("!busy&&!submitting&&article.textContent.includes("+JSON.stringify(text)+")&&article.textContent.includes('Hello Pi')")
      await wait(150)
      return js('chat.id')
    }
    await js('openChat(null,0,info.root)')
    const a=await send('第一个会话的唯一片段')
    await js('openChat(null,0,info.root)')
    await js("call('model',{provider:'fixture',id:'coding'}).then(m=>{model=m;showModel()})")
    const b=await send('第二个会话的唯一片段')
    assert.notEqual(a,b)
    const launches=agents.length
    assert.ok(launches>=2)
    for(const id of [a,b,a]){
      await js('openChat('+JSON.stringify(id)+')')
      assert.equal(await js('chat.id'),id)
      assert.equal(await js('model.id'),id===a?'fixture':'coding')
      await wait(150)
    }
    assert.equal(agents.length,launches,'同一目录的空闲普通会话应复用进程')
    await send('检查旧分支是否隔离')
    const request=JSON.stringify(require('../desktop/smoke.cjs').lastRequest().messages)
    assert.ok(request.includes('第一个会话的唯一片段')&&!request.includes('第二个会话的唯一片段'))
    await js('openChat('+JSON.stringify(b)+')')
    assert.ok(await js("!article.textContent.includes('检查旧分支是否隔离')&&article.textContent.includes('第二个会话的唯一片段')"))
    await js('openChat(null,1,info.root)')
    assert.ok(agents.length>launches&&await js('chat.mode===1'),'切换工具权限时必须使用新进程')
    console.log('PASS 会话切换复用进程、模型独立、写入和上下文隔离、跨模式重启')
    async function parked(p){
      for(let i=0;i<120;i++){
        if(p.exitCode!==null||p.signalCode!==null)return
        await wait(40)
      }
      assert.fail('空闲子进程没有按期释放')
    }
    process.env.PI_TEST_AGENT_IDLE='650'
    await js('openChat(null,2,info.root)')
    await js("call('model',{provider:'fixture',id:'coding'}).then(m=>{model=m;showModel()})")
    const blank=agents.at(-1),beforeWake=agents.length
    await parked(blank)
    const restored=await send('休眠恢复后的第一条消息')
    assert.equal(agents.length,beforeWake+1)
    assert.equal(require('../desktop/smoke.cjs').lastRequest().model,'coding')
    const saved=agents.at(-1)
    await parked(saved)
    const count=agents.length
    await js("Promise.all([call('warmSession',chat.id),call('warmSession',chat.id),call('history')])")
    assert.equal(agents.length,count+1,'并发唤醒只能启动一次')
    assert.equal(await send('保留同一个会话'),restored)
    assert.match(JSON.stringify(require('../desktop/smoke.cjs').lastRequest().messages),/休眠恢复后的第一条消息/)
    await parked(agents.at(-1))
    const file=require('../desktop/backup-chats.cjs').sessionFile(app.getPath('userData'),await js('({id:chat.id,folder:chat.folder})'))
    const priorCount=agents.length
    require('node:fs').appendFileSync(file,'\n')
    assert.match(await js("call('history').then(()=>'',e=>e.message)"),/已更新/)
    assert.equal(agents.length,priorCount,'会话文件在休眠期间发生变化时不得继续使用旧状态')
    await js('openChat('+JSON.stringify(restored)+')')
    assert.ok(await js("article.textContent.includes('保留同一个会话')&&model.id==='coding'"))
    await parked(agents.at(-1))
    delete process.env.PI_TEST_AGENT_IDLE
    await js("void call('warmSession',chat.id).catch(()=>{});openChat(null,0,info.root)")
    assert.equal(await js('chat.mode'),0)
    await wait(300)
    await send('唤醒时切换会话')
    assert.doesNotMatch(JSON.stringify(require('../desktop/smoke.cjs').lastRequest().messages),/休眠恢复后的第一条消息/)
    console.log('PASS 空闲释放、直接发送、恢复已保存会话与模型、并发唤醒、切换时取消旧进程')
    process.env.PI_TEST_AGENT_IDLE='650'
    await js('openChat(null,0,info.root)')
    await js(`(async()=>{
      model=await call('model',{provider:'fixture',id:'fixture'})
      model=await call('effort',{provider:'fixture',id:'fixture',level:'high'})
      showModel();input.focus()
    })()`)
    await parked(agents.at(-1))
    const prior=agents.length
    wc.debugger.attach('1.3')
    try{
      await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true})
      await js('input.focus();true')
      await wc.debugger.sendCommand('Input.insertText',{text:'slow'})
      for(let i=0;i<50&&agents.length===prior;i++)await wait(40)
      assert.equal(agents.length,prior+1,'用户输入应在按下发送前开始准备模型')
      await js('void submit();true')
    }finally{wc.debugger.detach()}
    await until("busy&&stream.includes('Hello')")
    await wait(1050)
    assert.ok(await js("busy&&model.thinkingLevel==='high'"))
    assert.equal(agents.length,prior+1)
    assert.ok(agents.at(-1).connected,'生成期间不得回收进程')
    delete process.env.PI_TEST_AGENT_IDLE
    await js("call('abort')")
    await until('!busy')
    console.log('PASS 真实输入提前唤醒、思考强度恢复、响应期间不回收、停止生成')
    assert.deepEqual(errors,[])
    app.exit(0)
  }catch(e){console.error(e,errors);app.exit(1)}
}
require('../desktop/main.cjs')
