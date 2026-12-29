const {app,dialog}=require('electron')
const revoke=process.argv.includes('--revoke')
const replaceProject=process.argv.includes('--replace-project')
const full=revoke||replaceProject||process.argv.includes('--full')
let releaseWrite
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('只允许隔离测试')
process.env.NO_PROXY='127.0.0.1,localhost'
const smoke=require('../desktop/smoke.cjs'),calls=[]
let folder
require('../desktop/picker.cjs')
require.cache[require.resolve('../desktop/picker.cjs')].exports=async(_,kind)=>{
  assert.ok(['folder','project'].includes(kind))
  return folder
}
smoke.onRequest=(request,res)=>{
  calls.push({tools:(request.tools||[]).map(t=>t.function.name),last:request.messages.at(-1).role})
  if(!JSON.stringify(request.messages.at(-1)).includes('工作流写入测试')||request.messages.at(-1).role!=='user')return
  const write=()=>{
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'x',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n')
    chunk({role:'assistant',tool_calls:[{index:0,id:'mixed_write_1',type:'function',function:{name:'write',arguments:JSON.stringify({path:'verification.txt',content:'verified'})}}]})
    chunk({},'tool_calls');res.end('data: [DONE]\n\n')
  }
  if(revoke||replaceProject)releaseWrite=write
  else write()
  return true
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const wait=async s=>{
    for(let i=0;i<500;i++){if(await js(s))return;await new Promise(resolve=>setTimeout(resolve,60))}
    throw Error('超时 '+s)
  }
  try{
    const data=app.getPath('userData')
    assert.match(path.basename(data),/^pi-test-/)
    const original=fs.mkdtempSync(path.join(data,'project-'))
    folder=original
    if(replaceProject){
      folder=path.join(data,'project-link')
      fs.symlinkSync(original,folder,'junction')
    }
    await wait('ready&&!!model')
    for(const i of [1,2]){
      await js('openChat(null,'+i+',info.root)')
      assert.equal(await js("call('folder')"),folder)
    }
    let warnings=0
    if(full){
      await js("openChat(null,2,"+JSON.stringify(folder)+")")
      await js("call('permissions',{id:chat.id,value:'full',confirmScope:true})")
      dialog.showMessageBoxSync=(_win,options)=>{
        assert.ok(options.detail.includes(folder)&&options.detail.includes('跨目录'))
        warnings++
        return 1
      }
    }
    const model={provider:'fixture',id:'fixture',name:'Pi Local'}
    const steps=[{mode:0,message:'开始工作流',model},{mode:1,folder,tools:'read',message:'阅读项目',model},{mode:2,folder,tools:full?'full':'edit',message:'工作流写入测试',model}]
    const run=arg=>js("call('workflows',"+JSON.stringify(arg)+")")
    const state=await run({op:'add',entry:{name:'混合模式验收',steps,budget:0}})
    const key=state.tasks[0].id
    await js("studio.open('tasks');void 0")
    await wait("!![...document.querySelectorAll('.studio[open] button')].find(b=>b.textContent==='编辑')")
    await js("[...document.querySelectorAll('.studio[open] button')].find(b=>b.textContent==='编辑').click()")
    await wait("document.querySelectorAll('.studio-step').length===3")
    const ui=await js("[...document.querySelectorAll('.studio-step')].map(n=>n.read()).map(({mode,tools,folder})=>[mode,tools||'none',folder||''])")
    assert.deepEqual(ui,[[0,'none',''],[1,'read',folder],[2,full?'full':'edit',folder]])
    if(process.env.PI_REVIEW_DIR){
      await new Promise(resolve=>setTimeout(resolve,400))
      fs.writeFileSync(path.join(process.env.PI_REVIEW_DIR,'mixed.png'),(await win.webContents.capturePage()).resize({width:1100}).toPNG())
    }
    if(process.argv.includes('--inline')){
      await js("window.testStep=document.querySelectorAll('.studio-step')[2];testStep.querySelector('textarea').value='工作流写入测试 · 临时草稿';[...testStep.querySelectorAll('button')].find(b=>b.textContent==='单步测试').click()")
      await wait("!!document.querySelector('dialog[open] #confirm-enter')")
      await js("document.querySelector('dialog[open] #confirm-enter').click()")
      await wait("!!testStep.querySelector('.approval .primary')")
      assert.equal(fs.existsSync(path.join(folder,'verification.txt')),false)
      await js("testStep.querySelector('.approval .primary').click()")
      await wait("!testStep.querySelector('.approval')&&!testStep.textContent.includes('测试中…')")
      assert.equal(fs.readFileSync(path.join(folder,'verification.txt'),'utf8'),'verified')
      assert.equal(await js("testStep.closest('dialog').open&&testStep.querySelector('textarea').value.includes('临时草稿')"),true)
      console.log('PASS single-step approval without leaving editor or losing draft')
      return app.exit(0)
    }
    await js("document.querySelector('.studio[open]').close()")
    await js("window.mixedResult=null;call('workflows',{op:'run',key:"+JSON.stringify(key)+"}).then(r=>window.mixedResult=r,e=>window.mixedResult=String(e));void 0")
    if(revoke||replaceProject){
      for(let i=0;i<400&&!releaseWrite;i++)await new Promise(resolve=>setTimeout(resolve,60))
      assert.ok(releaseWrite,'未收到写入步骤请求')
      if(replaceProject){
        // The RPC keeps its original working directory open on Windows.
        const other=fs.mkdtempSync(path.join(data,'replacement-'))
        assert.equal(fs.realpathSync.native(folder),fs.realpathSync.native(original))
        fs.unlinkSync(folder)
        fs.symlinkSync(other,folder,'junction')
      }else{
        await js("call('permissions',{id:chat.id,value:'read'})")
        await js("call('permissions',{id:chat.id,value:'full',confirmScope:true})")
      }
      releaseWrite()
      await wait('!!window.mixedResult')
      const result=await js('window.mixedResult')
      assert.match(result.runs[0].status,/已中止|步骤失败/)
      assert.equal(fs.existsSync(path.join(folder,'verification.txt')),false)
      assert.equal(fs.existsSync(path.join(original,'verification.txt')),false)
      console.log(replaceProject?'PASS changed project blocked during active workflow':'PASS revoked workflow remains blocked after another chat restores full access')
      return app.exit(0)
    }
    await wait('window.mixedResult||navigation.state.tasks.some(t=>t.automated&&t.waiting)')
    const pending=await js('navigation.state.tasks.find(t=>t.automated&&t.waiting)')
    if(full){
      assert.equal(warnings,1)
      assert.ok(!pending)
      const result=await js('window.mixedResult')
      assert.ok(result.runs?.[0].status.startsWith('已完成'),JSON.stringify(result))
      assert.equal(fs.readFileSync(path.join(folder,'verification.txt'),'utf8'),'verified')
      assert.ok(calls[2].tools.includes('bash'))
      console.log('PASS confirmed full access, local project write without a second approval')
      return app.exit(0)
    }
    assert.ok(pending,JSON.stringify(await js('window.mixedResult')))
    assert.equal(pending.mode,2)
    assert.ok(!fs.existsSync(path.join(folder,'verification.txt')))
    await js("openChat("+JSON.stringify(pending.id)+",2,null,false,true,{navigate:true})")
    await wait("!!document.querySelector('.approval .primary')")
    assert.equal(await js("document.querySelector('.approval strong').textContent"),'允许写入文件？')
    assert.deepEqual(await js("Array.from(document.querySelectorAll('.approval .tool-actions button'),b=>b.textContent)"),['拒绝','拒绝并补充要求','本次允许'])
    const deny=process.argv.includes('--deny')
    if(deny)await js("document.querySelector('.approval .tool-actions button:nth-child(2)').click();document.querySelector('.approval textarea').value='请先说明计划'")
    await js(deny?"document.querySelector('.approval .tool-actions button').click()":"document.querySelector('.approval .primary').click()")
    await wait('!!window.mixedResult')
    if(deny){
      assert.equal(fs.existsSync(path.join(folder,'verification.txt')),false)
      console.log('PASS workflow denial left the project unchanged')
      return app.exit(0)
    }
    const result=await js('window.mixedResult')
    assert.deepEqual(result.runs[0].steps.map(s=>s.mode),[0,1,2])
    assert.ok(result.runs[0].status.startsWith('已完成'),result.runs[0].status)
    assert.ok(result.runs[0].steps.every(s=>s.outputHash&&s.entryId))
    assert.equal(fs.readFileSync(path.join(folder,'verification.txt'),'utf8'),'verified')
    assert.deepEqual(calls[0].tools,[])
    assert.ok(calls[1].tools.includes('read')&&!calls[1].tools.includes('write'))
    assert.ok(calls[2].tools.includes('write')&&!calls[2].tools.includes('bash'))
    console.log('PASS mixed modes, isolated tools, task approval, project write and completion')
    app.exit(0)
  }catch(e){console.error(e,calls);app.exit(1)}
}
require('../desktop/main.cjs')
