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
    await js("document.querySelector('.directory-dialog').close();render([]);true")
    console.log('PASS 百轮历史按需挂载、滚动锚点、手动换行、旧消息定位与完整目录')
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
    assert.deepEqual(errors,[])
    app.exit(0)
  }catch(e){console.error(e,errors);app.exit(1)}
}
require('../desktop/main.cjs')
