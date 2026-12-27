const assert=require('node:assert/strict')
const {app}=require('electron')
const {randomUUID}=require('node:crypto')
const fs=require('node:fs'),path=require('node:path')
module.exports=async({library,db,win,js,act,wait,snap,close,dark,sleep,wc})=>{
  const dir=app.getPath('userData'),root=process.cwd(),id=randomUUID()
  assert.match(path.basename(dir),/^pi-test-/)
  const c={id,folder:root,mode:0,title:'代码示例与用量核对',assistantId:''}
  const folder=path.join(dir,'sessions',id)
  fs.mkdirSync(folder,{recursive:true})
  const stamp=Date.now()-4000,timestamp=new Date(stamp).toISOString()
  const entries=[{type:'session',version:3,timestamp}]
  const prices=[{id:'qa',models:[{id:'alpha',price:{input:10000,output:0}},{id:'beta',price:{input:0,output:112500}}]}]
  for(const [i,text] of ['示例一','示例二'].entries()){
    const a=i?'b':'a'
    entries.push({type:'message',timestamp,id:'q'+a,parentId:i?'a':null,message:{role:'user',timestamp:stamp,content:[{type:'text',text:'请给我一个 JavaScript '+text+'。'}]}})
    const message={role:'assistant',timestamp:stamp,provider:'desktop-qa',model:i?'beta':'alpha',api:'openai-completions',
      content:[{type:'summary_text',text:'用简短的代码演示'+(i?'数组排序':'求和方法')+'。'},
        {type:'text',text:i?'可以使用以下方式进行数组排序。\n\n~~~js\nconst sorted = values.toSorted((a, b) => a - b)\n~~~':'使用 reduce 计算总和。\n\n~~~js\nconst sum = values.reduce((s, n) => s + n, 0)\n~~~'}],
      usage:{input:i?92:25,output:i?8:5,cacheRead:0,cacheWrite:0,totalTokens:i?100:30},stopReason:'stop'}
    entries.push({type:'message',id:a,parentId:'q'+a,timestamp,message})
    db.record(c,message,{liveId:randomUUID(),first:100,duration:1100,summaryMs:i?900:250},'assistant',prices)
  }
  library.chats.unshift(c)
  fs.writeFileSync(path.join(folder,'test.jsonl'),require('../desktop/backup-chats.cjs').writeSession(entries,root))
  const open=()=>js("openChat('"+id+"')")
  await act("for(const k of ['tokens','speed','cost'])features.set(k,true);applyFeatures()")
  const check=async()=>{
    await js('insights.refresh()')
    const labels=await js("Array.from(document.querySelectorAll('.answer-metrics'),n=>n.innerText)")
    console.log('per-event',labels,await js("Array.from(article.querySelectorAll('.answer'),a=>a.dataset.messageKey)"),await js("call('contextStats',chat.id).then(s=>s?.rows.map(({stamp,cost,entryId,speed})=>({stamp,cost,entryId,speed})))"),await js("model?.id"))
    assert.match(labels[0],/30 Token.*5 Token\/s.*\$0.25/)
    assert.match(labels[1],/100 Token.*8 Token\/s.*\$0.9/)
    assert.equal(await js("new Set(Array.from(article.querySelectorAll('[data-message-key]'),n=>n.dataset.messageKey)).size"),4)
  }
  await open();await check()
  await snap('同毫秒两条回复用量',"input.blur();bottom()")
  if(process.env.PI_QA){
    await js("call('newWindow',chat.id)")
    const peer=require('electron').BrowserWindow.getAllWindows().find(w=>w!==win)
    assert.ok(peer)
    const other=s=>peer.webContents.executeJavaScript(s)
    for(let i=0;i<180&&!await other("typeof ready!=='undefined'&&ready");i++)await sleep(60)
    assert.equal(await other('chat.id'),id)
    await other("for(const k of ['tokens','speed','cost'])features.set(k,true);applyFeatures();insights.refresh()")
    assert.deepEqual(await other("Array.from(article.querySelectorAll('.answer-metrics'),a=>a.textContent)"),
      await js("Array.from(article.querySelectorAll('.answer-metrics'),a=>a.textContent)"))
    peer.close()
    console.log('PASS second window per-message usage')
  }
  await act("$('.answer [aria-label=收藏与标签]').click();by('notice').querySelector('button').click();$('.bookmark-dialog input').value='数组求和';$('.bookmark-dialog .primary').click()")
  await sleep(300)
  await js('openChat()');await open();await check()
  assert.deepEqual(await js("Array.from(article.querySelectorAll('.answer [aria-label=收藏与标签]'),b=>b.ariaPressed)"),['true','false'])
  await snap('同毫秒独立收藏',"by('directory').click();$('.directory-dialog [value=saved]').click()")
  await close()
  await snap('搜索会话空状态',"by('search').click()")
  await act("by('filter').value='数组排序';by('filter').oninput()")
  await wait("!!$('#list mark')")
  await snap('搜索会话命中内容')
  await act("$('#list .row button').click()")
  await wait("!!CSS.highlights.get('search-hit')?.size")
  assert.ok(await js("[...CSS.highlights.get('search-hit')].every(r=>document.querySelectorAll('.answer')[1].contains(r.startContainer))"))
  await snap('第二条消息搜索高亮')
  await act("$('.answer .code-fold').click();document.querySelectorAll('.code-wrap')[1].click()")
  await sleep(350)
  await js("call('history').then(ms=>render(ms,true,el('div','answer')))")
  assert.deepEqual(await js("Array.from(article.querySelectorAll('.code-fold'),b=>b.ariaExpanded)"),['false','true'])
  assert.ok(await js("document.querySelectorAll('.code-wrap')[0].ariaPressed!==document.querySelectorAll('.code-wrap')[1].ariaPressed"))
  await snap('代码独立折叠换行')
  await snap('编辑第二条回答',"document.querySelectorAll('.answer [aria-label=编辑回答]')[1].click()")
  assert.ok(await js("$('.message-editor textarea').value.includes('数组排序')"))
  await act("$('.message-editor textarea').value='第二版使用数组排序，保留原数组。';$('.message-editor textarea').oninput();$('.message-editor').requestSubmit()")
  await wait("!opening&&ready&&article.innerText.includes('第二版')")
  await check()
  await act("document.querySelectorAll('.answer [aria-label=比较回答版本]')[1].click()")
  await wait("!!$('.compare-answers')")
  assert.ok(await js("$('.compare-answers').innerText.includes('第二版')&&!$('.compare-answers').innerText.includes('reduce')"))
  await snap('第二条回答分支版本')
  await close()
  await js("call('statistics')")
  assert.equal(db.read().filter(r=>r.stamp===stamp).length,2)
  await act("features.reset();applyFeatures()")
}
