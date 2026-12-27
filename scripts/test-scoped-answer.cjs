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
    await js(`(async()=>{
      const run=(op,extra)=>call('memory',{id:chat.id,op,...extra})
      await run('baseCreate',{title:'路线图'})
      const [base]=(await run('get')).bases
      for(const title of ['指定记录 A123','其他记录 B456'])await run('attachment',{scope:base.scope,title,body:title+' 海拔高度'})
      const doc=(await run('get')).items.find(t=>t.title.includes('A123'))
      await preferencesUI.save(0,{webPolicy:'smart'})
      attachmentUI.searchOnce.set(chat.id,'compare')
      attachmentUI.retrieval.set(chat.id,{only:true,ids:[base.id],documents:[doc.id]})
      attachmentUI.displayScope()
      if(!document.querySelector('.retrieval-scope')?.textContent.includes('仅依据所选资料'))throw Error('缺少资料限定提示')
      input.value='海拔高度？'
      await submit()
    })()`)
    await wait('!busy&&!submitting')
    assert.ok(await js("document.querySelector('.retrieval-scope').hidden"))
    const request=calls.find(r=>JSON.stringify(r).includes('A123'))
    assert.ok(request,'限定提问未发送 '+await js("by('notice').textContent+' '+article.textContent.slice(-200)"))
    assert.doesNotMatch(JSON.stringify(request),/B456|A019/)
    assert.match(JSON.stringify(request),/资料不足/)
    assert.ok(!request.tools?.length)
    await js("input.value='正常后续问题';submit();void 0")
    await wait('!busy&&!submitting')
    assert.ok(calls.at(-1).tools?.length)
    assert.doesNotMatch(JSON.stringify(calls.at(-1)),/指定记录 A123/)
    const before=calls.length
    await js("attachmentUI.retrieval.set(chat.id,{only:true,ids:['missing']});input.value='已停用的知识库';submit();void 0")
    await wait("!busy&&!submitting&&article.textContent.includes('请核对所选资料')")
    assert.equal(before,calls.length)
    assert.ok(await js("attachmentUI.retrieval.get(chat.id)?.only&&input.value==='已停用的知识库'"))
    console.log('PASS isolated retrieval, scoped request without tools, next turn restored')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
