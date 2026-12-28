const {app}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('只允许隔离测试')
process.env.NO_PROXY='127.0.0.1,localhost'
const smoke=require('../desktop/smoke.cjs'),calls=[]
const deny=process.argv.includes('--deny'),browser=process.argv.includes('--browser')
smoke.onRequest=(request,res)=>{
  calls.push({tools:(request.tools||[]).map(t=>t.function.name),last:request.messages.at(-1)})
  if(request.messages.at(-1).role!=='user')return
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'x',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n')
  chunk({role:'assistant',tool_calls:[{index:0,id:'search_1',type:'function',function:{name:browser?'browser_use':'desktop_resource',arguments:JSON.stringify(browser?{action:'tabs'}:{operation:'search',argument:'测试检索'})}}]})
  chunk({},'tool_calls');res.end('data: [DONE]\n\n')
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
    await wait('ready&&!!model')
    await js('openChat(null,0,info.root)')
    await js("call('resources',{id:chat.id,op:'search',value:'https://example.org/search'})")
    await js("call('resources',{id:chat.id,op:'read',value:true})")
    await js("call('resources',{id:chat.id,op:'auto',value:true})")
    const model={provider:'fixture',id:'fixture',name:'Pi Local'}
    const steps=[{mode:0,message:'根据检索回答',model,operations:browser?[]:['search'],interactive:browser?['browser_use']:[]}]
    const run=arg=>js("call('workflows',"+JSON.stringify(arg)+")")
    const state=await run({op:'add',entry:{name:'混合模式验收',steps,budget:0}})
    const key=state.tasks[0].id
    await js("studio.open('tasks');void 0")
    await wait("!![...document.querySelectorAll('.studio[open] button')].find(b=>b.textContent==='编辑')")
    await js("[...document.querySelectorAll('.studio[open] button')].find(b=>b.textContent==='编辑').click()")
    await wait("document.querySelectorAll('.studio-step').length===1")
    assert.deepEqual(await js("document.querySelector('.studio-step').read().interactive"),browser?['browser_use']:[])
    if(!browser)assert.deepEqual(await js("document.querySelector('.studio-step').read().operations"),['search'])
    for(const on of browser?[]:[true,false]){
      assert.deepEqual(await js("(()=>{const b=document.querySelector('[data-operation=read]');b.click();return [b.ariaChecked,document.querySelector('.studio-step').read().operations]})()"),[String(on),on?['search','read']:['search']])
    }
    await js("document.querySelector('.studio[open]').close()")
    await js("window.mixedResult=null;call('workflows',{op:'run',key:"+JSON.stringify(key)+"}).then(r=>window.mixedResult=r,e=>window.mixedResult=String(e));void 0")
    await wait('window.mixedResult||navigation.state.tasks.some(t=>t.automated&&t.waiting)')
    const pending=await js('navigation.state.tasks.find(t=>t.automated&&t.waiting)')
    assert.ok(pending,JSON.stringify(await js('window.mixedResult')))
    assert.equal(pending.mode,0)
    await js("openChat("+JSON.stringify(pending.id)+",0,null,false,true,{navigate:true})")
    await wait("!!document.querySelector('.approval .primary')")
    assert.match(await js("document.querySelector('.approval').textContent"),browser?/内置浏览器/:/测试检索/)
    await js(deny?"document.querySelector('.approval .tool-actions button').click()":"document.querySelector('.approval .primary').click()")
    await wait('!!window.mixedResult')
    assert.deepEqual(calls[0].tools,[browser?'browser_use':'desktop_resource'])
    const result=JSON.stringify(calls[1].last)
    // Workflow search uses the multi-source fixture, not the legacy custom endpoint.
    for(const marker of browser?['tabs']:['https://example.org/design','布局'])
      assert.equal(result.includes(marker),!deny,marker)
    assert.equal(calls[1].last.role,'tool')
    console.log('PASS workflow '+(browser?'browser ':'search ')+(deny?'denied':'approved')+' and editor tool selection')
    app.exit(0)
  }catch(e){console.error(e,calls);app.exit(1)}
}
require('../desktop/main.cjs')
