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
    const send=async text=>{
      const n=calls.length
      await js("input.value="+JSON.stringify(text)+";submit();void 0")
      await wait("!submitting&&!busy&&!!chat.title")
      assert.equal(calls.length,n+1)
      return calls.at(-1)
    }
    await send('SOURCE_123')
    await send('LATER_456')
    const owner=await js('chat.id')
    await js("document.querySelector('.answer [aria-label=在侧边聊天中打开]').click()")
    await wait("!!document.querySelector('.side-text')")
    const side=async(query,withContext)=>{
      await js("(()=>{const f=document.querySelector('.side-text');f.value="+JSON.stringify(query)+";f.dispatchEvent(new Event('input'));const c=document.querySelector('.local-page .work-line input');if(c.checked!=="+withContext+")c.click();document.querySelector('.side-compose button').click()})()")
      await wait("!!document.querySelector('.side-error')||document.querySelector('.side-compose button').textContent==='发送'")
      assert.equal(await js("document.querySelector('.side-error')?.textContent"),undefined)
      return JSON.stringify(calls.at(-1))
    }
    const isolated=await side('独立问题',false)
    assert.doesNotMatch(isolated,/SOURCE_123|LATER_456/)
    const scoped=await side('核对来源',true)
    assert.match(scoped,/SOURCE_123/)
    assert.doesNotMatch(scoped,/LATER_456/)
    await js("input.value='已有草稿';document.querySelector('.side-log button').click()")
    assert.ok(await js("input.value.startsWith('已有草稿')&&input.value.length>4&&!busy"))
    await js("document.querySelectorAll('.answer [aria-label=在侧边聊天中打开]')[1].click()")
    await wait("!!document.querySelector('.side-text')&&!document.querySelector('.side-message')")
    assert.ok(await js("document.querySelector('.local-page .work-line button').disabled"))
    await js("document.querySelector('.answer [aria-label=在侧边聊天中打开]').click()")
    await wait("document.querySelectorAll('.side-message').length===4")
    const count=calls.length
    await js("[...document.querySelectorAll('.local-page button')].find(b=>b.textContent==='转为分支').click()")
    await wait("ready&&!opening&&chat.id!=="+JSON.stringify(owner))
    assert.equal(await js('chat.parentChat'),owner)
    assert.ok(await js("!!chat.parentEntry&&article.innerText.includes('独立问题')&&article.innerText.includes('核对来源')&&!article.innerText.includes('LATER_456')"))
    assert.equal(calls.length,count)
    console.log('PASS side isolation, bounded source history, draft append and branch without inference')
    app.exit(0)
  }catch(e){console.error(e);console.error(await js("document.querySelector('.side-error')?.textContent"));app.exit(1)}
}
require('../desktop/main.cjs')
