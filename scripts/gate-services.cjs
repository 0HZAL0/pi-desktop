// Exercise the shipped network module against a loopback-only HTTPS endpoint.
// Trust is scoped to a disposable child process. No system certificate changes.
const fs=require('node:fs'),path=require('node:path'),https=require('node:https')
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process')
const parent=path.resolve('dist/release-gate')
if(!process.argv.includes('--local')){
  fs.mkdirSync(parent,{recursive:true})
  const dir=fs.mkdtempSync(path.join(parent,'tls-'))
  const key=path.join(dir,'localhost.key'),cert=path.join(dir,'localhost.pem')
  const openssl=path.join(process.env.ProgramFiles,'Git/usr/bin/openssl.exe')
  try{
    execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-noenc','-days','1','-keyout',key,'-out',cert,'-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],{windowsHide:true,stdio:'pipe'})
    execFileSync(process.execPath,[__filename,'--local',dir],{stdio:'inherit',windowsHide:true,timeout:50000,env:{...process.env,NODE_EXTRA_CA_CERTS:cert,NO_PROXY:'127.0.0.1',NODE_USE_ENV_PROXY:'0'}})
  }finally{
    for(const f of [key,cert])if(fs.existsSync(f))fs.unlinkSync(f)
    fs.rmdirSync(dir)
  }
  return
}
const dir=process.argv.at(-1)
assert.equal(path.dirname(dir),parent)
const appDir=path.resolve(process.env.PI_GATE_APP||'dist/preflight-build/x64/win-unpacked/resources/app')
const {studio}=require(path.join(appDir,'desktop','studio.cjs'))
const events=[]
let malformed=false
let onInitialize
const received=[]
const server=https.createServer({cert:fs.readFileSync(path.join(dir,'localhost.pem')),key:fs.readFileSync(path.join(dir,'localhost.key'))},async(req,res)=>{
  const endpoint=new URL(req.url,'https://127.0.0.1')
  events.push(endpoint.pathname)
  const reply=body=>res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(body))
  if(endpoint.pathname==='/search'){
    if(endpoint.searchParams.get('q')!=='隔离验收'||endpoint.searchParams.get('format')!=='json')return res.writeHead(400).end()
    return reply({results:[{url:'https://example.invalid/result',title:'Local fixture',content:'matched'},{url:'file:///skip',title:'discarded'}]})
  }
  if(endpoint.pathname==='/page')return res.end('<h1>Test article</h1><script>discardThis()</script><p>local content</p>')
  if(endpoint.pathname==='/redirect')return res.writeHead(302,{Location:'/page'}).end()
  if(endpoint.pathname==='/huge')return res.end('a'.repeat(2097153))
  if(endpoint.pathname!=='/mcp')return res.writeHead(404).end()
  if(req.headers.authorization!=='Bearer local-only-key')return res.writeHead(401).end()
  let raw=''
  for await(const chunk of req)raw+=chunk
  const {method,id,params}=JSON.parse(raw)
  received.push(method)
  if(method==='initialize'){
    if(onInitialize)await onInitialize()
    res.setHeader('Mcp-Session-Id','temporary')
    return reply({id,jsonrpc:'2.0',result:{protocolVersion:'2025-06-18',capabilities:{tools:{}}}})
  }
  if(req.headers['mcp-session-id']!=='temporary'||req.headers['mcp-protocol-version']!=='2025-06-18')return res.writeHead(400).end()
  if(method==='notifications/initialized')return res.writeHead(202).end()
  if(method==='tools/list')return reply({id,jsonrpc:'2.0',result:{tools:[{name:'echo',inputSchema:{type:'object'}}]}})
  if(method!=='tools/call'||params.name!=='echo')return res.writeHead(400).end()
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  if(malformed)return res.end('data: {\n\n')
  const result={content:[{type:'text',text:'回环 '+params.arguments.q}]}
  res.write('data: {"id":99}\r\n\r\n')
  const line=Buffer.from('data: '+JSON.stringify({id,jsonrpc:'2.0',result})+'\r\n\r\n')
  const split=line.indexOf('回')+1
  res.write(line.subarray(0,split))
  setTimeout(()=>res.end(line.subarray(split)),15)
})
async function run(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const origin='https://127.0.0.1:'+server.address().port
  let current={id:'A',mode:0}
  const library={},storage={encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}
  const api=studio({library,owner:()=>current,save(){},storage,root:dir,test:false})
  const call=(op,params={})=>api.resources({id:current.id,op,...params})
  await call('search',{value:origin+'/search'})
  await call('read',{value:true})
  await call('auto',{value:true})
  const ask=(operation,argument,allow=true)=>api.internal.invoke({operation,argument},async()=>allow)
  await assert.rejects(ask('search','隔离验收',false),/拒绝/)
  assert.equal(events.length,0)
  const result=await ask('search','隔离验收')
  assert.match(result,/matched/);assert.doesNotMatch(result,/discarded/)
  const page=await ask('read',origin+'/page')
  assert.match(page,/local content/);assert.doesNotMatch(page,/discardThis/)
  await assert.rejects(ask('read',origin+'/redirect'))
  assert.equal(events.filter(n=>n==='/page').length,1)
  await assert.rejects(ask('read',origin+'/huge'),/2 MB/)
  console.log('PASS TLS loopback search, source filtering, read approval, HTML, redirect, 2 MiB')
  const config=await call('add',{key:'mcp',url:origin+'/mcp'})
  const id=config.mcp[0].id
  const execute=()=>call('tools',{server:id,url:config.mcp[0].url})
  await assert.rejects(execute(),/授权/)
  await call('toggle',{key:'mcp',value:id})
  await assert.rejects(execute(),/401/)
  await call('auth',{server:id,url:config.mcp[0].url,token:'local-only-key'})
  assert.equal((await execute())[0].title,'echo')
  const invoke=()=>ask('mcp/'+id+'/echo','{"q":"测试"}')
  await assert.rejects(invoke(),/授权/)
  await call('permission',{server:id,url:config.mcp[0].url,tool:'echo',value:true})
  assert.match(await invoke(),/回环 测试/)
  malformed=true
  await assert.rejects(invoke())
  malformed=false
  assert.match(await invoke(),/回环 测试/)
  const count=received.length
  await assert.rejects(call('tools',{server:id,url:origin+'/stale'}),/授权/)
  await assert.rejects(call('permission',{server:id,url:origin+'/stale',tool:'echo',value:true}),/变化/)
  onInitialize=()=>call('permission',{server:id,url:config.mcp[0].url,tool:'echo',value:false})
  await assert.rejects(invoke(),/已变化/)
  onInitialize=null
  assert.deepEqual(received.slice(count),['initialize'])
  console.log('PASS stale target and revocation during MCP initialization prevent all follow-up requests')
  await assert.rejects(invoke(),/授权/)
  assert.doesNotMatch(JSON.stringify(await call('get')),/local-only-key/)
  current={id:'B',mode:1}
  assert.equal(api.internal.available().length,0)
  await assert.rejects(invoke(),/授权/)
  console.log('PASS MCP 401, Bearer, session, list, permission, split UTF-8 SSE, invalid frame, recovery, revoke, mode isolation')
}
run().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>{server.close();server.closeAllConnections()})
