// Run with electron scripts/test-composer-resize.cjs --smoke [--profile]
const {app}=require('electron')
const assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('仅供隔离测试')

// Compare Chromium layout time, not wall time or display latency. Avoid
// absolute timing thresholds because CI load and screen scale vary.
async function profileDrag(win,js){
  const wc=win.webContents,debug=wc.debugger
  const layout=async()=>{
    const {metrics}=await debug.sendCommand('Performance.getMetrics')
    return metrics.find(m=>m.name==='LayoutDuration').value*1000
  }
  const sample='今天天气很好，Hello world! 🎂 test. 这是一段很长的文字。'.repeat(2000).slice(0,60000)
  debug.attach('1.3')
  try{
    await debug.sendCommand('Performance.enable')
    await js("by('input-area').style.width=''")
    for(let round=1;round<=3;round++){
      for(const kind of ['plain','file','inserted','chat']){
        await js(`files=[];attachments();input.value='';input.focus()`)
        if(kind==='inserted')await wc.insertText(sample)
        else await js('input.value='+JSON.stringify(sample))
        if(kind==='file')await js("files=[{name:'sample.md',size:10,pending:true,offset:25}];attachments()")
        await js('input.focus();input.setSelectionRange(60000,60000);input.scrollTop=input.scrollHeight')
        win.setContentSize(995,780)
        if(kind==='chat')await js(`document.body.classList.add('active')
          article.replaceChildren(el('div','answer'))
          article.firstChild.append(el('p','','周末去湖边散步，沿着栈道走到码头。'.repeat(1000)))
          feed.scrollTop=1600`)
        await delay(550)
        // A dropped or coalesced resize must not look like a faster wrap.
        await js(`window.wrapWidths=new Set()
          window.wrapObserver=new ResizeObserver(([entry])=>wrapWidths.add(entry.contentRect.width))
          wrapObserver.observe(input)
          new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
            wrapWidths.clear();resolve(true)
          })))`)
        const start=await layout()
        win.setContentSize(989,780)
        await delay(55)
        const first=await layout()
        for(let i=2;i<=36;i++){
          win.setContentSize(995-6*i,780)
          await delay(20)
        }
        await delay(30)
        const last=await layout()
        await delay(170)
        const end=await layout()
        const steps=await js('wrapObserver.disconnect();wrapWidths.size')
        assert.equal(await js('input.value'),sample)
        assert.ok(await js('input.childNodes.length>50&&input.offsetWidth===by("input-area").offsetWidth'),'分段或宽度错误')
        console.log(kind,round,'布局耗时 (ms)',{
          steps,complete:steps===36,
          start:+(first-start).toFixed(2),drag:+(last-first).toFixed(2),
          release:+(end-last).toFixed(2),total:+(end-start).toFixed(2)
        })
        if(kind==='chat')await js("article.replaceChildren();document.body.classList.remove('active')")
      }
    }
  }finally{debug.detach()}
}

require('../desktop/smoke.cjs').check=async win=>{
  const js=code=>win.webContents.executeJavaScript(code)
  const afterScroll=()=>js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
  const wait=async condition=>{
    for(let i=0;i<150;i++){
      if(await js(condition))return
      await delay(40)
    }
    throw Error('等待超时 '+condition)
  }
  const settled=`!document.body.classList.contains('window-resizing')&&
    !by('input-area').getAnimations().length&&input.offsetWidth===by('input-area').offsetWidth&&
    input.offsetHeight===by('input-area').offsetHeight`
  // innerWidth can change before Blink dispatches the matching resize.
  await js(`window.observedWidth=innerWidth
    window.addEventListener('resize',()=>{observedWidth=innerWidth})`)
  async function startDrag(){
    const [width,height]=win.getContentSize()
    win.setContentSize(width+12,height)
    await wait('Math.abs(observedWidth-'+(width+12)+')<2')
    assert.ok(await js("document.activeElement===input&&input.textContent===input.value"),'拖动时文字或焦点错误')
  }
  try{
    await wait('ready&&model.provider==="fixture"')
    // Measure the original glyph, not the first character of the new line.
    await js(`window.glyphAt=(view,x,y)=>{
      const p=document.caretPositionFromPoint(x,y),r=document.createRange()
      if(!p||!view.contains(p.offsetNode)||p.offsetNode.nodeType!==3)throw Error('未命中文本')
      r.setStart(p.offsetNode,p.offset)
      r.setEnd(p.offsetNode,p.offset+1)
      return r
    }
    window.glyphY=(r,view)=>r.getBoundingClientRect().top-view.getBoundingClientRect().top
    void 0`)
    // Exercise the smaller mixed-script runs at a grapheme boundary,
    // plus the ordinary single-script and line-delimited cases.
    assert.ok(await js(`(()=>{
      const cluster='👩‍💻'
      for(const value of ['a'.repeat(191)+cluster+'中英 abc '.repeat(500),
        '中文'.repeat(2000),'const x = 42; // 说明\\n'.repeat(200)]){
        input.value=value
        if(input.textContent!==value||input.selectionStart!==value.length)return false
        if(value.includes(cluster)&&!Array.from(input.childNodes).some(n=>n.data?.includes(cluster)))return false
        input.setSelectionRange(190,196)
        if(getSelection().toString()!==value.slice(190,196))return false
      }
      return true
    })()`),'混排分段、末尾光标或跨段选区错误')
    await js(`window.draftText='测'.repeat(1048)+'👩‍💻'+'测试换行和光标位置 mixed text 12345。'.repeat(600)
      input.focus()
      input.value=draftText;input.dispatchEvent(new Event('input'))`)
    await wait('input.scrollHeight>input.clientHeight&&'+settled)
    assert.ok(await js("input.childNodes.length>1&&input.textContent===draftText"),'长草稿没有分段')
    const [width,height]=win.getContentSize()
    await js('window.firstDraftNode=input.firstChild')
    win.setContentSize(width,height-32)
    await wait('Math.abs(innerHeight-'+(height-32)+')<2&&'+settled)
    assert.ok(await js('firstDraftNode===input.firstChild'),'只调整高度时重建了草稿')
    for(const refs of [false,true]){
      if(refs)await js(`files=[{name:'example.md',size:10,pending:true,offset:25}];attachments()`)
      win.setContentSize(1000,780)
      await wait('observedWidth>=990&&'+settled)
      await js('input.focus();input.setSelectionRange(90,3128)')
      assert.ok(await js(`Array.from(input.childNodes).some(n=>n.data?.includes('👩‍💻'))&&
        getSelection().toString()===draftText.slice(90,3128)`),'跨节点选区或组合字符损坏')
      // Force layout at each intermediate width, before any idle timer can run.
      assert.ok(await js(`(()=>{
        const area=by('input-area')
        let height=input.scrollHeight
        for(const width of [520,480,450]){
          area.style.width=width+'px'
          window.dispatchEvent(new Event('resize'))
          if(input.offsetWidth!==width||input.scrollHeight<=height||area.getAnimations().length)return false
          height=input.scrollHeight
        }
        return true
      })()`),'拖动期间未实时换行或触发高度动画')
      await wait(settled)
      assert.deepEqual(await js('[input.value===draftText,input.selectionStart,input.selectionEnd,input.offsetWidth]'),
        [true,90,3128,450])
      await js(`by('input-area').style.width=''
        input.setSelectionRange(input.value.length,input.value.length)
        input.scrollTop=input.scrollHeight`)
      await wait(settled)
      await afterScroll()
      await js(`window.samples=[];window.draftNodes=Array.from(input.childNodes)
        window.head=glyphAt(input,input.getBoundingClientRect().left+4.5,getSelection().getRangeAt(0).getBoundingClientRect().top+10)
        window.fromBottom=input.clientHeight-glyphY(head,input)
        window.probe=new ResizeObserver(()=>{
          samples.push([innerWidth,input.offsetWidth,by('input-area').offsetWidth,
            input.clientHeight-glyphY(head,input)-fromBottom,input.childNodes.length,input.scrollHeight])
        })
        probe.observe(input)`)
      for(const width of [992,974,971,960,952,950,948,940,910,870,830,784]){
        win.setContentSize(width,width-196)
        await delay(20)
      }
      await wait('observedWidth<800&&innerHeight<610&&'+settled)
      const samples=await js('probe.disconnect();samples')
      assert.ok(await js('draftNodes.length===input.childNodes.length&&draftNodes.every((n,i)=>n===input.childNodes[i])'),'拖动首尾不应重建文本节点')
      const segmented=samples.filter(row=>row[4]>1)
      assert.ok(segmented.length>2&&segmented.at(-1)[5]>segmented[0][5],'长文本没有分段实时换行')
      assert.equal(segmented.at(-1)[5],await js('input.scrollHeight'),'松手后行数改变')
      assert.ok(samples.length>2&&samples.every(([viewport,width,area,drift],i)=>
        width===area&&Math.abs(drift)<=2&&(!i||viewport>samples[i-1][0]||width<=samples[i-1][1]+1)),
        '拖动时文本溢出、反向跳动或原光标行首移动 '+JSON.stringify(samples))
      assert.ok(await js(`input.value===draftText&&input.selectionStart===draftText.length&&
        Math.abs(input.clientHeight-glyphY(head,input)-fromBottom)<=2&&by('box').offsetWidth<600`),'松手后光标或滚动位置异常')
      assert.equal(await js("!!$('#file-refs .att-card')"),refs)
      await js('input.scrollTop=1248')
      await afterScroll()
      await js(`window.topGlyph=glyphAt(input,input.getBoundingClientRect().left+4.5,input.getBoundingClientRect().top+14)
        window.topY=glyphY(topGlyph,input)`)
      win.setContentSize(900,710)
      await wait('observedWidth>890&&'+settled)
      assert.ok(await js('Math.abs(glyphY(topGlyph,input)-topY)<=1'),'阅读中原首行移动')
      // A caret in the middle of a paragraph need not be on the last visible line.
      await js(`input.setSelectionRange(4123,4123)
        input.scrollTop+=glyphY(getSelection().getRangeAt(0),input)-54`)
      await afterScroll()
      await js(`window.midHead=glyphAt(input,input.getBoundingClientRect().left+4.5,
          getSelection().getRangeAt(0).getBoundingClientRect().top+10)
        window.midY=glyphY(midHead,input)`)
      win.setContentSize(780,710)
      await wait('observedWidth<790&&'+settled)
      assert.ok(await js('input.selectionStart===4123&&Math.abs(glyphY(midHead,input)-midY)<=1'),'段落中间的光标行首移动')
      await js(`input.setSelectionRange(input.value.length,input.value.length)
        input.scrollTop=input.scrollHeight-input.clientHeight-24`)
      await win.webContents.insertText('续')
      assert.ok(await js(`input.value===draftText+'续'&&
        Math.abs(input.scrollHeight-input.scrollTop-input.clientHeight)<=1`),'恢复输入后未跟随末尾光标')
      win.webContents.undo()
      await wait('input.value===draftText')
      if(!refs){
        await js(`input.focus();input.select();window.dispatchEvent(new Event('resize'))`)
        await win.webContents.insertText('长文本'+await js('draftText'))
        await wait('input.childNodes.length>2')
        await js('window.pastedNodes=Array.from(input.childNodes)')
        await startDrag()
        await wait(settled)
        assert.ok(await js('pastedNodes.every((node,i)=>node===input.childNodes[i])'),'拖动重建了粘贴文本')
        await js("input.setSelectionRange('长文本'.length+1048,'长文本'.length+3100)")
        await win.webContents.insertText('替换')
        assert.ok(await js(`input.value==='长文本'+draftText.slice(0,1048)+'替换'+draftText.slice(3100)`),'粘贴后的跨段替换错误')
        win.webContents.undo()
        await wait("input.value==='长文本'+draftText&&input.childNodes.length>2")
        win.webContents.undo()
        await wait('input.value===draftText')
        win.webContents.redo()
        await wait("input.value==='长文本'+draftText&&input.childNodes.length>2")
        win.webContents.undo()
        await wait('input.value===draftText')
      }else{
        await js('input.focus();input.setSelectionRange(1048,3100)')
        await win.webContents.insertText('替换内容')
        assert.ok(await js(`input.value===draftText.slice(0,1048)+'替换内容'+draftText.slice(3100)&&
          input.selectionStart===1052&&files[0].offset===25`),'跨节点替换错误')
        win.webContents.undo()
        await wait('input.value===draftText')
        await js('files=[];attachments()')
        assert.ok(await js('input===plainInput&&input.value===draftText'),'移除附件改变了草稿')
      }
    }
    // Begin an IME transaction during a drag, then resize again before commit.
    const debug=win.webContents.debugger
    debug.attach('1.3')
    try{
      await js('input.focus();input.setSelectionRange(input.value.length,input.value.length)')
      await startDrag()
      await debug.sendCommand('Input.imeSetComposition',{text:'拼音',selectionStart:2,selectionEnd:2})
      assert.ok(await js(`window.dispatchEvent(new Event('resize'))
        slashMenu.composing&&input.value===draftText+'拼音'`),'缩放打断了拼音预编辑')
      await debug.sendCommand('Input.insertText',{text:'拼音测试'})
      assert.ok(await js(`input.value===draftText+'拼音测试'&&!slashMenu.composing&&
        document.activeElement===input`),'输入法提交或焦点错误')
      await startDrag()
      await win.webContents.insertText('输入')
      assert.ok(await js("input.value===draftText+'拼音测试输入'"),'拖动时输入丢失')
    }finally{debug.detach()}
    await js("input.value='';input.focus()")
    await win.webContents.insertText('第一行\n\n第三行\n')
    assert.deepEqual(await js('[input.value,input.selectionStart]'),['第一行\n\n第三行\n',9])
    await js('input.setSelectionRange(5,8)')
    await win.webContents.insertText('结尾')
    assert.equal(await js('input.value'),'第一行\n\n结尾\n')
    await js('input.select()')
    await win.webContents.insertText('')
    assert.ok(await js("!input.value&&!input.hasAttribute('data-has-text')&&!!input.placeholder"),'清空后缺少占位文字')
    await js("input.value='短文本'")
    await wait(settled)
    assert.ok(await js(`window.dispatchEvent(new Event('resize'))
      by('input-area').style.width='420px'
      input.offsetWidth===420&&input.offsetHeight===32`),'短文本没有实时调整')
    console.log('PASS composer resize, wrapping, selection, file reference and editing')
    await js(`by('input-area').style.width=''
      document.body.classList.add('active')
      const answer=el('div','answer')
      answer.append(el('p','','湖边散步，沿着木栈道走到码头。周末再来一起看日落。'.repeat(500)))
      article.replaceChildren(answer)
      feed.scrollTop=1600`)
    await wait(settled)
    await afterScroll()
    await js(`window.chatHead=glyphAt(feed,article.getBoundingClientRect().left+1,feed.getBoundingClientRect().top+10)
      window.chatY=glyphY(chatHead,feed)`)
    for(const width of [820,780,960]){
      win.setContentSize(width,710)
      await wait('Math.abs(observedWidth-'+width+')<2')
      await delay(45)
      assert.ok(await js('Math.abs(glyphY(chatHead,feed)-chatY)<=1'),'聊天正文原首行移动')
    }
    await wait(settled)
    await js(`article.prepend(el('div','question','请帮我整理这份周末出行计划。'.repeat(500)))
      feed.scrollTop=1200`)
    await afterScroll()
    await js(`window.bubbleHead=glyphAt(feed,article.firstChild.getBoundingClientRect().left+16.5,feed.getBoundingClientRect().top+10)
      window.bubbleY=glyphY(bubbleHead,feed)`)
    win.setContentSize(820,710)
    await wait('observedWidth<830&&'+settled)
    assert.ok(await js('Math.abs(glyphY(bubbleHead,feed)-bubbleY)<=1'),'用户消息原首行移动')
    await js('bottom()')
    await afterScroll()
    win.setContentSize(790,710)
    await wait('observedWidth<800&&'+settled)
    assert.ok(await js('Math.abs(feed.scrollHeight-feed.scrollTop-feed.clientHeight)<=1'),'聊天底部未跟随')
    await js("article.replaceChildren();document.body.classList.remove('active')")
    console.log('PASS chat reading position and bottom follow')
    if(process.argv.includes('--profile'))await profileDrag(win,js)
    app.exit(0)
  }catch(error){
    console.error(error,await js(`[input.id,input.style.width,input.offsetWidth,input.offsetHeight,
      input.scrollHeight,input.scrollTop,input.clientHeight,input.selectionStart,innerWidth,innerHeight,
      by('input-area').className,by('input-area').offsetWidth,document.activeElement.id]`))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
