// Run with electron scripts/test-task-queue.cjs --smoke
const {app}=require('electron')
const assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('需要隔离环境')
process.env.NO_PROXY='127.0.0.1,localhost'
const smoke=require('../desktop/smoke.cjs')
let unblock
const calls=[]
smoke.onRequest=(r,res)=>{
  const text=JSON.stringify(r.messages.at(-1).content)
  calls.push(text)
  if(!text.includes('hold-slot'))return
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  res.write(': waiting\n\n')
  unblock=()=>res.end('data: '+JSON.stringify({id:'x',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta:{role:'assistant',content:'完成'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n')
  return true
}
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
    await js("call('setConcurrency',1)")
    await js("input.value='hold-slot';submit();void 0")
    await wait("busy&&!submitting&&navigation.state.tasks.length===1")
    const first=await js('chat.id')
    await js("openChat(null,0,info.root)")
    await wait('ready&&!busy&&!chat.title')
    assert.notEqual(await js('chat.id'),first)
    await js("input.value='我的草稿';submit();void 0")
    await wait("!!by('pending-slot')")
    assert.ok(!calls.some(t=>t.includes('我的草稿')))
    await js("openChat('00000000-0000-4000-8000-000000000000')")
    assert.ok(await js("ready&&busy&&submitting&&!!by('pending-slot')"))
    await js("by('pending-slot').querySelector('button').click()")
    await wait("!busy&&!submitting&&!by('pending-slot')")
    assert.deepEqual(await js("[input.value,!!chat.title]"),['我的草稿',false])
    await js("submit();void 0")
    await wait("!!by('pending-slot')")
    assert.ok(!calls.some(t=>t.includes('我的草稿')))
    const second=await js('chat.id')
    await js("openChat("+JSON.stringify(first)+")")
    assert.equal(await js("chat.id"),first)
    assert.equal(await js("navigation.state.tasks.some(t=>!!t.queueId)"),true)
    unblock()
    await wait("!busy&&!submitting&&!navigation.state.tasks.length")
    assert.equal(await js('chat.id'),first)
    await js("openChat("+JSON.stringify(second)+")")
    await wait("!busy&&!submitting&&!by('pending-slot')&&article.innerText.includes('Hello Pi')")
    assert.equal(calls.filter(t=>t.includes('我的草稿')).length,1)
    console.log('PASS cancellation restores draft and releasing a background slot starts the next task once')
    app.exit(0)
  }catch(e){
    console.error(e,await js("[busy,submitting,by('notice').innerText,navigation.state.tasks]"))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
