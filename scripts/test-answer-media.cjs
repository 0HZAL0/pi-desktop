const {app,dialog,nativeImage}=require('electron')
const fs=require('node:fs')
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
    for(const dark of [true,false])for(const codeTheme of ['auto','light','dark']){
      await js('theme('+dark+');preferencesUI.save(0,{syntax:true,codeTheme:'+JSON.stringify(codeTheme)+'})')
      const colors=await js(`(()=>{
        const n=el('div','answer')
        article.append(n)
        try{
          markdown(n,'~~~js\\nconst get = (n) => n ?? "value" // 示例\\n~~~',answerRenderer,true)
          return ['keyword','string','comment'].map(k=>getComputedStyle(n.querySelector('.hljs-'+k)).color)
        }finally{n.remove()}
      })()`)
      const diff=await js(`(()=>{
        const root=el('div','diff-code'),pre=el('pre',''),del=el('span','del','-'),add=el('span','add','+')
        pre.append(del,add);root.append(pre);article.append(root)
        const colors=[getComputedStyle(pre).backgroundColor,getComputedStyle(del).color,getComputedStyle(add).color]
        root.remove();return colors
      })()`)
      if(codeTheme==='dark')assert.deepEqual(diff,['rgb(32, 33, 36)','rgb(255, 150, 135)','rgb(142, 213, 154)'])
      if(codeTheme==='light')assert.deepEqual(diff,['rgb(250, 249, 246)','rgb(183, 67, 54)','rgb(20, 112, 51)'])
      const dim=codeTheme==='auto'?dark:codeTheme==='dark'
      assert.deepEqual(colors,dim?['rgb(242, 154, 120)','rgb(165, 214, 156)','rgb(165, 165, 165)']:['rgb(162, 59, 32)','rgb(33, 102, 69)','rgb(105, 102, 95)'])
    }
    console.log('PASS syntax foreground follows all six app/code theme combinations')
    const result=await js(`(async()=>{
      const [math]=await Promise.all(Array.from({length:4},()=>answerMedia.draw('math','x^2+1')))
      if(!math.mml?.includes('math')||!math.source.includes('svg'))throw Error('math')
      const graph=await answerMedia.draw('mermaid','graph LR; A-->B')
      if(!graph.source.includes('svg'))throw Error('graph')
      const matrix=await answerMedia.draw('math',String.raw\`\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}\\frac{1}{\\sqrt{x}}\`)
      if(!matrix.mml?.includes('mtable')||!matrix.mml.includes('mfrac')||matrix.mml.includes('merror'))throw Error('matrix')
      for(const graphText of ['sequenceDiagram\\nAlice->>Bob: Hello','classDiagram\\nAnimal <|-- Duck','pie\\n "A": 2\\n "B": 3']){
        const diagram=await answerMedia.draw('mermaid',graphText).catch(e=>{throw Error(graphText+' '+e.message)})
        if(!diagram.source.includes('<svg')||diagram.source.includes('Syntax error'))throw Error('diagram')
      }
      const node=el('div','answer')
      article.append(node)
      const paint=value=>markdown(node,value,answerRenderer,true)
      paint('~~~js\\nconst a=1\\nconst b')
      if(node.querySelectorAll('.hljs-keyword').length!==1)throw Error('completed lines only')
      const grid='|a|b|\\n|---|---|\\n|1|2|'
      paint(grid)
      const row=node.querySelector('tbody tr')
      paint(grid+'\\n|3|4|')
      if(!row?.isConnected||node.querySelectorAll('tbody tr').length!==2)throw Error('table append')
      const partial='公式 $x^2$\\n\\n~~~mermaid\\ngraph LR; A-->B'
      paint(partial)
      if(node.querySelector('[data-live-preview]'))throw Error('unclosed diagram')
      paint(partial+'\\n~~~\\n\\n继续')
      for(let i=0;i<80&&node.querySelectorAll('.rendered-media').length<2;i++)await new Promise(r=>setTimeout(r,50))
      if(node.querySelectorAll('.rendered-media').length!==2)throw Error('stream preview')
      const pics=[...node.querySelectorAll('.rendered-media')]
      const before=pics.map(img=>img.src)
      await theme(!document.body.classList.contains('dark'))
      for(let i=0;i<100&&pics.some((img,i)=>img.src===before[i]);i++)await new Promise(r=>setTimeout(r,60))
      if(pics.some((img,i)=>!img.isConnected||img.src===before[i]))throw Error('theme refresh')
      markdown(node,partial+'\\n~~~')
      if(node.querySelector('[data-live-preview]'))throw Error('stale preview')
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
    const dir=app.getPath('userData')
    let destination,completed
    for(const api of [require('../desktop/image-export.cjs'),require('../desktop/content-export.cjs')]){
      const download=api.download
      api.download=async(...args)=>{
        const pathAtStart=destination
        const saved=await download(...args)
        if(saved)completed=pathAtStart
        return saved
      }
    }
    dialog.showSaveDialog=async(_,options)=>{
      assert.equal(path.extname(options.defaultPath),path.extname(destination))
      return {filePath:destination,canceled:false}
    }
    for(const [kind,text,ext] of [['math',String.raw`\frac{3}{4}+x^2`,'tex'],['mermaid','sequenceDiagram\nAlice->>Bob: 示例','mmd']]){
      await js('answerMedia.editor('+JSON.stringify('export-'+kind)+','+JSON.stringify(kind)+','+JSON.stringify(text)+').then(()=>true)')
      const root="Array.from(document.querySelectorAll('.media-editor')).find(n=>n.querySelector('textarea')?.value==="+JSON.stringify(text)+")"
      await until(root+"?.querySelector('.media-output img')?.naturalWidth>0")
      for(const [button,format] of [['源码',ext],['SVG','svg'],['PNG','png']]){
        destination=path.join(dir,kind+'.'+format)
        await js("Array.from("+root+".querySelectorAll('.media-bar:last-child button')).find(b=>b.textContent==="+JSON.stringify(button)+").click()")
        for(let i=0;i<100&&completed!==destination;i++)await new Promise(r=>setTimeout(r,60))
        assert.equal(completed,destination)
        const data=fs.readFileSync(destination)
        if(format==='png'){
          const decoded=nativeImage.createFromBuffer(data)
          assert.ok(!decoded.isEmpty()&&decoded.getSize().width>10&&decoded.getSize().height>10)
          assert.ok(decoded.toBitmap().some((v,i)=>i%4===3&&v>80),'transparent PNG')
        }else if(format==='svg'){
          assert.match(data.toString(),/<svg\b/)
          assert.ok(await js("(async()=>{const img=new Image();img.src="+JSON.stringify('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(data.toString()))+";await img.decode();return img.naturalWidth>0&&img.naturalHeight>0})()"))
        }else assert.equal(data.toString(),text)
      }
    }
    console.log('PASS math and diagram source, SVG decode and native PNG decode')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
