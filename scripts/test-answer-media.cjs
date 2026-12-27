const {app}=require('electron')
const assert=require('node:assert/strict')
const path=require('node:path')
if(!process.argv.includes('--smoke'))throw Error('需要隔离测试环境')
const smoke=require('../desktop/smoke.cjs')
smoke.check=async win=>{
  const js=code=>win.webContents.executeJavaScript(code)
  async function until(expression){
    for(let i=0;i<150;i++){
      if(await js(expression))return
      await new Promise(r=>setTimeout(r,60))
    }
    throw Error('等待超时 '+expression+' '+await js("by('notice').textContent"))
  }
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    win.setContentSize(1390,870)
    await until('ready&&!!window.piWorkspace')
    await js("openChat(null,0,info.root)")
    await js("input.value='测试作品';submit();void 0")
    await until("!!chat.title&&!busy&&!submitting")
    await assert.rejects(js("answerMedia.draw('mermaid','a'.repeat(16001))"))
    const result=await js(`(async()=>{
      const [math]=await Promise.all(Array.from({length:4},()=>answerMedia.draw('math','x^2+1')))
      if(!math.mml?.includes('math')||!math.source.includes('svg'))throw Error('math')
      const graph=await answerMedia.draw('mermaid','graph LR; A-->B')
      if(!graph.source.includes('svg'))throw Error('graph')
      const node=el('div','answer')
      article.append(node)
      markdown(node,'价格 $30 和 $50。公式 $x^2$。')
      await new Promise(r=>setTimeout(r,500))
      if(node.querySelectorAll('.media-inline').length!==1)throw Error('currency')
      markdown(node,'$$a*b*c$$ 和 '+String.fromCharCode(92)+'$x'+String.fromCharCode(92)+'$')
      await new Promise(r=>setTimeout(r,300))
      if(node.querySelectorAll('.media-block').length!==1||node.querySelector('.media-inline'))throw Error('escaped math')
      const saved={live,stream,output}
      try{
        live=node;stream='行内公式 $x^2$'
        node.replaceChildren()
        output=streamOutput(node,true)
        output.finish()
        await new Promise(r=>setTimeout(r,400))
        if(!node.querySelector('.media-inline'))throw Error('formula after last delta')
      }finally{live=saved.live;stream=saved.stream;output=saved.output}
      await answerMedia.editor('test','html','<h1>hello</h1><script>parent.postMessage({check:typeof window.pi},"*")</script>')
      return true
    })()`)
    assert.ok(result)
    await until("!!document.querySelector('.media-editor iframe')")
    await new Promise(r=>setTimeout(r,800))
    const frame=win.webContents.mainFrame.frames.find(f=>f.url.endsWith('/artifact-frame.html'))
    assert.ok(frame)
    assert.equal(await frame.executeJavaScript("document.body.querySelector('h1')?.textContent+' '+typeof window.pi"),'hello undefined')
    await js(`(()=>{
      const page=document.querySelector('.media-editor')
      const field=page.querySelector('textarea')
      field.value='<h1>新版本</h1>'
      field.dispatchEvent(new Event('input'))
      Array.from(page.querySelectorAll('button')).find(b=>b.textContent==='保存版本').click()
    })()`)
    await until("document.querySelector('.media-editor select[aria-label=历史版本]').length===2")
    await js("document.querySelector('.media-editor select[aria-label=历史版本]').selectedIndex=0;Array.from(document.querySelectorAll('.media-editor button')).find(b=>b.textContent==='比较').click()")
    await until("document.querySelector('.media-output pre')?.textContent.includes('hello')")
    await js("Array.from(document.querySelectorAll('.media-editor button')).find(b=>b.textContent==='预览').click()")
    await until("!!document.querySelector('.media-output iframe')")
    console.log('PASS math, Mermaid, currency, workspace and isolated artifact')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
