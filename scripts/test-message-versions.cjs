const {app,ipcMain}=require('electron')
const assert=require('node:assert/strict'),path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('仅允许隔离配置和本地模拟模型')
const smoke=require('../desktop/smoke.cjs')
const requests=[]
let rejectNext=false,failNext=false,invalidEdit=false
const handle=ipcMain.handle.bind(ipcMain)
ipcMain.handle=(channel,fn)=>handle(channel,(e,action,...args)=>{
  if(channel==='pi'&&action==='prompt'&&rejectNext){rejectNext=false;throw Error('模拟派发前失败')}
  if(channel==='pi'&&action==='messageVersion'&&invalidEdit){
    invalidEdit=false
    args[0].attachmentLayout={v:0}
  }
  return fn(e,action,...args)
})
smoke.onRequest=(r,res)=>{
  requests.push(r)
  if(!failNext)return
  failNext=false
  res.writeHead(401,{'content-type':'application/json'})
  res.end(JSON.stringify({error:{message:'模拟服务拒绝',code:'invalid_api_key'}}))
  return true
}
smoke.check=async win=>{
  const wc=win.webContents,js=s=>wc.executeJavaScript(s)
  wc.on('console-message',e=>{if(e.level==='error')console.log(e.message,e.lineNumber)})
  const wait=async s=>{
    for(let i=0;i<200;i++){if(await js(s))return;await delay(60)}
    throw Error('timeout '+s)
  }
  const done=()=>wait("ready&&!busy&&!opening&&!submitting&&!$('.message-editor')")
  const click=async label=>{await js("article.querySelector('button[aria-label="+label+"]:enabled').click()");await done()}
  const send=async s=>{await js("input.value="+JSON.stringify(s)+";submit()");await done()}
  const edit=async (label,text)=>{
    await js("article.querySelector('button[aria-label="+label+"]').click();{const f=$('.message-editor textarea');f.value="+JSON.stringify(text)+";f.oninput();f.form.requestSubmit()}")
    await done()
  }
  const questions=()=>js("Array.from(article.querySelectorAll('.question'),q=>q.textContent)")
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    await wait("typeof ready!=='undefined'&&ready&&model?.provider==='fixture'")
    if(process.argv.includes('--interrupted-only')){
      await js("openChat(null,2,info.root)")
      await send('中止工具调用回归')
      const original=await js("$('.complete-answer p').textContent")
      smoke.onRequest=(r,res)=>{
        requests.push(r)
        res.writeHead(200,{'content-type':'text/event-stream'})
        for(const delta of [{role:'assistant',content:'正在核对记录'},
          {tool_calls:[{index:0,id:'partial_read',type:'function',function:{name:'read',arguments:'{"path":"'}}]}]){
          res.write('data: '+JSON.stringify({id:'partial',object:'chat.completion.chunk',model:'fixture',
            choices:[{index:0,delta,finish_reason:null}]})+'\n\n')
        }
        return true
      }
      await js("article.querySelector('button[aria-label=重新生成]').click()")
      await wait("busy&&stream.includes('正在核对记录')")
      await js("by('send').click()")
      await done()
      const last=(await js("call('history')")).findLast(m=>m.role==='assistant')
      assert.equal(last.stopReason,'aborted')
      assert.ok(last.content.some(p=>p.type==='text'&&p.text.includes('正在核对记录')))
      assert.ok(last.content.some(p=>p.type==='toolCall'))
      const pager="article.querySelectorAll('.error-actions button[aria-label=上一版回答]:enabled').length===1"
      await wait(pager)
      await js('openChat(chat.id)')
      await wait(pager)
      const count=requests.length
      await click('上一版回答')
      assert.equal(await js("$('.complete-answer p').textContent"),original)
      assert.equal(requests.length,count)
      console.log('PASS 中止工具调用后即时和重开均可切换回答，恢复原文且没有再次请求模型')
      return app.exit(0)
    }
    for(const mode of [0,2]){
      await js("openChat(null,"+mode+",info.root)")
      await send('问题甲');await send('问题乙')
      const owner=await js('chat.id'),size=await js('info.library.chats.length')
      const count=requests.length
      const billed=()=>js("call('contextStats',chat.id).then(s=>s.rows.filter(r=>r.kind==='assistant').length)")
      const prior=await billed()
      await js("input.value='草稿';input.dispatchEvent(new Event('input'))")
      await edit('编辑回答','手动回答')
      assert.equal(requests.length,count)
      assert.equal(await billed(),prior)
      assert.ok(await js("call('search','手动回答').then(rows=>rows.some(([id])=>id===chat.id))"))
      assert.deepEqual(await questions(),['问题甲'])
      await send('再问')
      assert.match(JSON.stringify(requests.at(-1)),/手动回答/)
      await js("article.querySelector('button[aria-label=比较回答版本]').click()")
      await wait("!!$('.compare-answers')")
      assert.equal(await js("$('.compare-answers select').options.length"),2)
      assert.deepEqual(await js("Array.from($('.compare-answers select').options,o=>o.text)"),['版本 2 · 当前','版本 1'])
      assert.equal(await js("$('.compare-answers .version-viewport').textContent.trim()"),'手动回答')
      assert.deepEqual(await js("Array.from(document.querySelectorAll('.version-actions button:last-child'),b=>b.disabled)"),[true,false])
      await js("document.querySelectorAll('.version-actions button:last-child')[1].click()")
      await done()
      assert.equal(await js('chat.id'),owner)
      assert.equal(requests.length,count+1)
      assert.deepEqual(await questions(),['问题甲','问题乙'])
      assert.ok(await js("call('search','手动回答').then(rows=>!rows.some(([id])=>id===chat.id))"))
      await js("input.value='保留草稿';input.dispatchEvent(new Event('input'));chooseModel(models.find(m=>m.id==='alternate'))")
      await click('重新生成')
      assert.equal(await js('input.value'),'保留草稿')
      assert.equal(requests.at(-1).model,'alternate')
      if(mode===2)assert.match(JSON.stringify(requests.at(-1).messages),/coding assistant running inside pi/)
      assert.equal(requests.length,count+2)
      assert.doesNotMatch(JSON.stringify(requests.at(-1)),/问题乙|手动回答|再问|pi-desktop.message-version/)
      assert.deepEqual(await questions(),['问题甲'])
      await click('上一版回答')
      assert.deepEqual(await questions(),['问题甲','再问'])
      await js('openChat(chat.id)')
      assert.deepEqual(await questions(),['问题甲','再问'])
      await click('上一版回答')
      await edit('编辑消息','新问题')
      assert.deepEqual(await questions(),['新问题'])
      await click('上一版问题')
      assert.deepEqual(await questions(),['问题甲','问题乙'])
      await click('重新发送')
      assert.equal(await js('chat.id'),owner)
      assert.equal(await js('info.library.chats.length'),size)
      assert.deepEqual(await questions(),['问题甲'])
      rejectNext=true
      await click('重新发送')
      assert.equal(rejectNext,false)
      assert.deepEqual(await questions(),['问题甲'])
      await click('上一版回答')
      assert.equal(await js("$('.final-answer .version-count').textContent"),'3 / 4')
      assert.equal(await billed(),prior+4)
      failNext=true
      await click('重新生成')
      assert.equal(failNext,false)
      assert.ok(await js("!!$('.request-error')"))
      await click('上一版回答')
      assert.ok(await js("!!$('.complete-answer')"))
      await click('创建分支')
      assert.equal(await js('chat.parentChat'),owner)
      assert.equal(await js("!!$('.version-count')"),false)
      await edit('编辑回答','分支只带这版')
      const fork=await js('chat.id')
      await js('openChat('+JSON.stringify(owner)+')')
      await js("article.querySelector('button[aria-label=比较回答版本]').click()")
      await wait("!!$('.compare-answers')")
      await js(`{const s=document.querySelectorAll('.compare-answers select')[1]
        s.selectedIndex=Array.from(s.options).findIndex(o=>o.text.startsWith('分支 · '))
        s.onchange()
        document.querySelectorAll('.version-actions button:last-child')[1].click()}`)
      await done()
      assert.equal(await js('chat.id'),fork)
      await js("call('branch',chat.id).then(id=>openChat(id))")
      assert.equal(await js("$('.final-answer p').textContent"),'分支只带这版')
      assert.equal(await js("!!$('.version-count')"),false)
      await js("addFiles([new File(['甲'],'甲.txt'),new File(['乙'],'乙.txt')]).then(()=>true)")
      await send('有附件')
      invalidEdit=true
      await js(`[...article.querySelectorAll('.user-actions .edit-message')].at(-1).click()
        window.savedForm=$('.message-editor')
        $('.edit-file button:last-child').click()
        {const draftField=savedForm.querySelector('textarea')
        draftField.value='保留编辑';draftField.oninput();savedForm.requestSubmit()}`)
      await wait("ready&&!opening&&by('notice').textContent.length>0")
      assert.equal(invalidEdit,false)
      assert.ok(await js("savedForm.isConnected&&savedForm.querySelector('textarea').value==='保留编辑'&&savedForm.querySelectorAll('.edit-file').length===1"))
      await js('savedForm.requestSubmit()')
      await done()
      assert.ok(await js("article.innerText.includes('保留编辑')&&article.querySelectorAll('.sent-file').length===1"))
      console.log('PASS mode',mode,'versions, model, context, drafts, rejection recovery, explicit branch')
    }
    app.exit(0)
  }catch(e){
    console.error(e,await js("({ready,busy,opening,text:article.innerText.slice(-450),notice:by('notice').innerText})"))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
