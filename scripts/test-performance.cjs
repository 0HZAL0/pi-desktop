// Structural assertions rather than absolute timings, so these regressions
// also run on slower PCs. Always use the fixture provider and an empty profile.
const {app}=require('electron')
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('需要隔离测试环境')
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
      perfTest.long='const a = "<img onerror=alert(1)>";\n'.repeat(300)
      render([{role:'assistant',content:'~~~js\n'+perfTest.long+'~~~'}])
      perfTest.code=article.querySelector('pre code')
      if(perfTest.code.querySelector('span.hljs-keyword'))throw Error('长代码同步高亮')
      setCodeWrap(article.querySelector('.code-wrap'),true)
      true`)
    await until("perfTest.code.querySelectorAll('.hljs-keyword').length===300")
    assert.ok(await js("perfTest.code.textContent===perfTest.long&&!perfTest.code.querySelector('img')&&perfTest.code.querySelectorAll('.line-start').length===300"))
    await js(String.raw`
      const staleAnswer=article.querySelector('.answer')
      markdown(staleAnswer,'~~~js\n'+perfTest.long+'const b = true;\n~~~')
      markdown(staleAnswer,'~~~txt\n新的内容\n~~~')
      true`)
    await wait(400)
    assert.ok(await js("article.querySelector('pre').textContent.trim()==='新的内容'&&!article.querySelector('pre .hljs-keyword')"))
    console.log('PASS 长代码异步着色、保留原文与行号、丢弃过期任务')
    assert.deepEqual(errors,[])
    app.exit(0)
  }catch(e){console.error(e,errors);app.exit(1)}
}
require('../desktop/main.cjs')
