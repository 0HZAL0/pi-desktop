const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {spawn}=require('node:child_process')
const {createProviders}=require('./providers.cjs')

test('discover, save, select and stream from all three protocols', {timeout:30000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-protocols-'))
  const server=require('node:http').createServer((req,res)=>{
    req.resume()
    const pathname=new URL(req.url,'http://localhost').pathname
    const key=req.headers['x-api-key']||req.headers['x-goog-api-key']||req.headers.authorization?.slice(7)
    if(req.method==='GET'){
      const pages={
        '/v1/models':{data:[{id:key}]},
        '/v1beta/models':{models:[{name:'models/'+key},{name:'models/embed',supportedGenerationMethods:['embedContent']}]}
      }
      return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(pages[pathname]))
    }
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    const send=data=>res.write((data.type?'event: '+data.type+'\n':'')+'data: '+JSON.stringify(data)+'\n\n')
    if(pathname==='/v1/messages'){
      send({type:'message_start',message:{id:'a',role:'assistant',content:[],usage:{input_tokens:1,output_tokens:0}}})
      send({type:'content_block_start',index:0,content_block:{type:'text',text:''}})
      send({type:'content_block_delta',index:0,delta:{type:'text_delta',text:key}})
      send({type:'content_block_stop',index:0})
      send({type:'message_delta',delta:{stop_reason:'end_turn'},usage:{output_tokens:1}})
      send({type:'message_stop'})
    }else if(pathname==='/v1beta/models/demo:streamGenerateContent'){
      send({candidates:[{index:0,content:{role:'model',parts:[{text:key}]},finishReason:'STOP'}]})
    }else if(pathname==='/v1/chat/completions'){
      send({id:'a',model:'demo',object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',content:key},finish_reason:'stop'}]})
      res.write('data: [DONE]\n\n')
    }
    res.end()
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})})
  const store=createProviders(dir,{
    encryptStringAsync:async s=>Buffer.from(s),decryptStringAsync:async b=>({result:b.toString()}),
    isAsyncEncryptionAvailable:async()=>true
  },fetch)
  const ids=['gpt','claude','gemini'],url='http://127.0.0.1:'+server.address().port
  for(const id of ids){
    await store.save({id,key:id+'-test',url,models:['demo']})
    assert.deepEqual(await store.discover({id,url}),[id+'-test'])
    await assert.rejects(store.discover({id,url:url+'/changed'}),/密钥/)
  }
  const providers=await store.runtime()
  const child=spawn('node_modules/node-win-x64/bin/node.exe',[
    'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js','--mode','rpc',
    '--no-extensions','--no-tools','--no-context-files','--no-mcp','--no-skills','--no-session',
    '-e',path.resolve('desktop/provider-extension.mjs')
  ],{stdio:['pipe','pipe','inherit','ipc'],env:{...process.env,PI_CODING_AGENT_DIR:dir}})
  t.after(()=>child.kill())
  child.once('message',()=>child.send(providers))
  const events=require('node:readline').createInterface({input:child.stdout})[Symbol.asyncIterator]()
  async function until(type){
    for(;;){
      const {value,done}=await events.next()
      assert.ok(!done)
      const e=JSON.parse(value)
      if(e.type==='response')assert.ok(e.success,e.error)
      if(e.type===type)return e
    }
  }
  for(const id of ids){
    child.stdin.write(JSON.stringify({type:'set_model',provider:'desktop-'+id,modelId:'demo'})+'\n')
    await until('response')
    child.stdin.write(JSON.stringify({type:'prompt',message:'Hello'})+'\n')
    let e
    do{e=await until('message_end')}while(e.message.role!=='assistant')
    assert.equal(e.message.content[0]?.text,id+'-test',e.message.errorMessage)
    await until('agent_settled')
  }
})
