// Exercise actual renderer -> provider store -> Pi RPC -> local SSE -> conversation.
const {app,safeStorage}=require('electron')
const http=require('node:http'),assert=require('node:assert/strict'),path=require('node:path')
if(!process.argv.includes('--smoke'))throw Error('Requires --smoke')
const smoke=require('../desktop/smoke.cjs'),setup=smoke.setup
const routes=[],models=['chat','responses','claude','gemini']
const server=http.createServer(async(req,res)=>{
  let raw=''
  for await(const chunk of req)raw+=chunk
  const doc=JSON.parse(raw),url=req.url.split('?')[0]
  routes.push(url)
  const name=url.endsWith('/chat/completions')?'chat':url.endsWith('/responses')?'responses':url.endsWith('/messages')?'claude':'gemini'
  const text='OK-'+name
  if(!raw.includes('loopback'))return res.writeHead(400).end()
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const event=(type,data)=>res.write((type?'event: '+type+'\n':'')+'data: '+JSON.stringify(type?{type,...data}:data)+'\n\n')
  const model=doc.model,usage={input_tokens:20,output_tokens:5,total_tokens:25}
  if(name==='chat'){
    event('',{id:'c',object:'chat.completion.chunk',model,choices:[{index:0,delta:{role:'assistant',content:text},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:5,total_tokens:25}})
    res.write('data: [DONE]\n\n')
  }else if(name==='claude'){
    event('message_start',{message:{id:'msg',type:'message',role:'assistant',model,content:[],usage}})
    event('content_block_start',{index:0,content_block:{type:'text',text:''}})
    event('content_block_delta',{index:0,delta:{type:'text_delta',text}})
    event('content_block_stop',{index:0})
    event('message_delta',{delta:{stop_reason:'end_turn'},usage})
    event('message_stop',{})
  }else if(name==='gemini'){
    event('',{candidates:[{index:0,content:{role:'model',parts:[{text}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:20,candidatesTokenCount:5,totalTokenCount:25}})
  }else{
    const response={id:'r',model,object:'response',status:'in_progress',output:[]},item={id:'m',role:'assistant',type:'message',content:[]}
    event('response.created',{response})
    event('response.output_item.added',{output_index:0,item})
    event('response.content_part.added',{output_index:0,content_index:0,part:{type:'output_text',text:'',annotations:[]}})
    event('response.output_text.delta',{item_id:'m',output_index:0,content_index:0,delta:text})
    item.content.push({type:'output_text',text,annotations:[]})
    event('response.output_item.done',{output_index:0,item})
    event('response.completed',{response:{...response,output:[item],status:'completed',usage}})
  }
  res.end()
})
smoke.setup=async dir=>{
  await setup(dir)
  assert.match(path.basename(dir),/^pi-test-/)
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const store=require('../desktop/providers.cjs').createProviders(dir,safeStorage,()=>{throw Error('unexpected discovery')})
  for(const id of models)await store.save({protocol:['chat','responses'].includes(id)?'gpt':id,api:id,name:id,url:'http://127.0.0.1:'+server.address().port,key:'sample-local-only',models:[{id:'local-'+id,supportedLevels:['off']}]})
  // Smoke runs permit only the fixture provider. Route its individual models
  // through the actual store's per-protocol definitions on our loopback port.
  const fs=require('node:fs'),file=path.join(dir,'models.json')
  const docs=JSON.parse(fs.readFileSync(file))
  const fixture=docs.providers.fixture
  fixture.baseUrl='http://127.0.0.1:'+server.address().port
  for(const {config} of await store.runtime()){
    assert.ok(config.baseUrl.startsWith(fixture.baseUrl))
    fixture.models.push(...config.models.map(m=>({...m,baseUrl:config.baseUrl})))
  }
  fs.writeFileSync(file,JSON.stringify(docs))
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  async function wait(expr){
    for(let i=0;i<180;i++){
      if(await js(expr))return
      await new Promise(r=>setTimeout(r,80))
    }
    throw Error('timeout '+expr)
  }
  try{
    await wait('typeof ready!=="undefined"&&ready')
    for(const id of models){
      await js("openChat(null,0,info.root)")
      await js("chooseModel(models.find(m=>m.id==='local-"+id+"'))")
      assert.equal(await js('model.id'),'local-'+id)
      await js("input.value='loopback';submit();void 0")
      await wait("!busy&&article.innerText.includes('OK-"+id+"')")
      console.log('PASS',id,routes.at(-1))
    }
    assert.equal(routes.length,4);app.exit(0)
  }catch(e){console.error(e,routes,await js("article.innerText.slice(-240)"));app.exit(1)}
}
require('../desktop/main.cjs')
