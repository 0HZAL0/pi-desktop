const {app,dialog}=require('electron')
const assert=require('node:assert/strict')
const http=require('node:http')
if(!process.argv.includes('--smoke'))throw Error('临时配置专用')
const smoke=require('../desktop/smoke.cjs'),wire=[]
const server=http.createServer((_,res)=>res.end('<title>Sample</title><p>REVIEW_ONLY_417</p>'))
smoke.onRequest=(req,res)=>{
  wire.push(req)
  if(wire.length!==1)return
  res.writeHead(200,{'content-type':'text/event-stream'})
  const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'review',object:'chat.completion.chunk',model:req.model,choices:[{index:0,delta,finish_reason}]})+'\n\n')
  chunk({role:'assistant',tool_calls:[{index:0,id:'read1',type:'function',function:{name:'browser_use',arguments:'{"action":"observe"}'}}]})
  chunk({},'tool_calls')
  res.end('data: [DONE]\n\n')
  return true
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const wait=async s=>{
    for(let i=0;i<300;i++){
      if(await js(s))return
      await new Promise(r=>setTimeout(r,60))
    }
    throw Error(s)
  }
  try{
    await new Promise(r=>server.listen(0,'127.0.0.1',r))
    await wait('ready&&!!model')
    await js('openChat(null,1,info.root)')
    await wait('ready&&chat.mode===1')
    const url='http://127.0.0.1:'+server.address().port
    const browser=(op,rest={})=>js("call('browser',"+JSON.stringify({op,...rest})+")")
    await js("window.pi.listen(e=>{if(e.type==='browser-state')window.webReview=e});void 0")
    await browser('enter-space',{chatId:await js('chat.id')})
    for(const type of ['private','read'])await browser('access',{cmd:'rule',url,type,value:'allow'})
    await browser('set-identity',{key:'chat',value:'isolated'})
    await browser('url-tab',{url})
    await wait('window.webReview?.tabs.some(t=>t.title==="Sample")')
    const tab=await js("webReview.tabs.find(t=>t.title==='Sample')")
    await browser('people',{cmd:'allow',person:tab.profile})
    const previous=dialog.showMessageBoxSync
    dialog.showMessageBoxSync=()=>1
    try{await browser('give',{id:tab.id})}finally{dialog.showMessageBoxSync=previous}
    await js("input.value='读取本次指定正文';submit();void 0")
    await wait('!busy&&!submitting&&!!chat.title')
    const tools=wire[0].tools.map(t=>t.function)
    const spec=tools.find(t=>t.name==='browser_use')
    assert.deepEqual(spec?.parameters.properties.action.enum,['observe'])
    assert.ok(!tools.some(t=>['computer_use','bash','write','edit'].includes(t.name)))
    assert.match(JSON.stringify(wire[1].messages.at(-1)),/REVIEW_ONLY_417/)
    await js("input.value='独立下一轮';submit();void 0")
    await wait('!busy&&!submitting')
    assert.equal(wire.length,3)
    assert.ok(!wire.at(-1).tools.some(t=>t.function.name==='browser_use'))
    console.log('PASS review-only browser grant with real RPC, isolated text, no next-turn grant')
    app.exit(0)
  }catch(e){console.error(e,wire.length,await js("by('notice').innerText"));app.exit(1)}
}
require('../desktop/main.cjs')
