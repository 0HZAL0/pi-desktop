// Run with electron scripts/test-task-queue.cjs --smoke
const {app}=require('electron')
const assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('需要隔离环境')
process.env.NO_PROXY='127.0.0.1,localhost'
const smoke=require('../desktop/smoke.cjs')
const calls=[]
smoke.onRequest=request=>{calls.push(request)}
smoke.check=async win=>{
  const js=code=>win.webContents.executeJavaScript(code)
  const wait=async code=>{
    for(let i=0;i<240;i++){
      if(await js(code))return
      await new Promise(r=>setTimeout(r,50))
    }
    throw Error('等待超时 '+code)
  }
  try{
    await wait('ready&&!!model')
    await js("input.value='先前对话内容 A019';submit();void 0")
    await wait("!busy&&!submitting&&!!chat.title")
    const path=require('node:path'),fs=require('node:fs')
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    app.setPath('downloads',app.getPath('userData'))
    const server=require('node:http').createServer((req,res)=>{
      if(req.url==='/')return res.end('<title>测试站点</title>')
      res.setHeader('Content-Type','text/plain')
      res.end('selected-data-Q813 '+req.url)
    })
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    const url='http://127.0.0.1:'+server.address().port
    await js("openChat(null,0,info.root)")
    await js("input.value='旧问题 Z989';submit();void 0")
    await wait("!busy&&!submitting&&!!chat.title")
    await js("window.siteTest='"+url+"';Promise.all(['private','read','download'].map(type=>call('browser',{op:'access',cmd:'rule',url:siteTest,type,value:'allow'})))")
    console.log('local permissions ready')
    await js("piWorkspace.url(siteTest)")
    console.log('site ready')
    await js("document.querySelector('#pi-browser [data-op=settings]').click()")
    await wait("!!document.querySelector('.wb-settings .wb-sections button')")
    await js("Array.from(document.querySelectorAll('.wb-settings .wb-sections button')).find(b=>b.textContent==='文件').click()")
    await wait("!!document.querySelector('textarea[aria-label=下载链接]')")
    await js("document.querySelector('textarea[aria-label=下载链接]').value=siteTest+'/preview.txt';Array.from(document.querySelectorAll('.wb-center button')).find(b=>b.textContent==='核对清单').click()")
    assert.ok(await js("document.querySelector('.wb-batch-review').textContent.includes('仅通知')"))
    await js("document.querySelector('.wb-batch-review button').click()")
    await wait("!!document.querySelector('.wb-batch-row button')")
    await js("Array.from(document.querySelectorAll('.wb-batch-row button')).find(b=>b.textContent==='预览').click()")
    await wait("document.querySelector('.wb-batch-row pre')?.textContent.includes('preview.txt')")
    console.log('PASS review, notice default, status and preview')
    assert.equal(await js("call('browser',{op:'center'}).then(r=>r.files.some(f=>f.name==='preview.txt'))"),false)
    await js("document.querySelector('#pi-browser [data-op=hide]').click()")
    await wait("by('pi-browser').hidden")
    await js("preferencesUI.save(0,{fallback:true,fallbacks:[{provider:'fixture',id:'alternate'}]})")
    calls.length=0
    smoke.onRequest=(r,res)=>{
      calls.push(r)
      res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'主模型不可用'}}))
      return true
    }
    await js("window.batchRequest=(op,extra={})=>call('browser',{op:'batch-'+op,owner:chat.id,...extra});batchRequest('start',{links:[siteTest+'/one.txt',siteTest+'/two.txt'],origin:siteTest,after:'analyze',model:JSON.stringify([model.provider,model.id])})")
    console.log('batch started')
    await wait("batchRequest('list').then(r=>!r[0]?.running)")
    console.log(await js("batchRequest('list').then(r=>r[0].rows)"))
    await wait("batchRequest('list').then(r=>r[0]?.rows.every(x=>x.status==='已保存'))")
    await wait("batchRequest('list').then(r=>r[0]?.delivered&&!busy&&!submitting)")
    assert.ok(calls.length)
    assert.deepEqual([...new Set(calls.map(r=>r.model))],['fixture'])
    assert.ok(calls.every(r=>!r.tools?.length))
    assert.match(JSON.stringify(calls),/selected-data-Q813/)
    assert.doesNotMatch(JSON.stringify(calls),/Z989|A019|preview.txt/)
    assert.equal(fs.readFileSync(path.join(app.getPath('downloads'),'one.txt'),'utf8'),'selected-data-Q813 /one.txt')
    console.log('PASS two authorized local downloads, history isolation, tools and fallback disabled')
    smoke.onRequest=undefined
    await js("input.value='保留已有提问';batchRequest('start',{links:[siteTest+'/draft.txt'],origin:siteTest,after:'draft'})")
    await wait("files.some(f=>f.name==='draft.txt'&&!f.pending)")
    assert.equal(await js("files.find(f=>f.name==='draft.txt').body"),'selected-data-Q813 /draft.txt')
    assert.equal(await js('input.value'),'保留已有提问')
    console.log('PASS download to draft without sending')
    server.close()
    app.exit(0)
  }catch(e){console.error(e);console.error(await js("by('notice').textContent+' '+article.innerText.slice(-220)"));app.exit(1)}
}
require('../desktop/main.cjs')
