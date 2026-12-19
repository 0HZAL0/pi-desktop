const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const usage=require('./usage.cjs')
function context(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-review-'))
  const library={chats:[],trash:[],assistants:[{id:'A',name:'same'},{id:'B',name:'same'}],projectsByMode:{},insights:{}}
  const db=usage.openUsage(dir,library,dir,{list:()=>['x','y'].map(id=>({id,name:'same',models:[]}))})
  t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})})
  return {db,dir,library}
}
const msg={timestamp:Date.now()-60000,provider:'desktop-x',model:'m',usage:{input:30,output:10,cacheRead:0,cacheWrite:0},stopReason:'stop'}
test('independent same-millisecond requests survive; inherited events and repeated imports do not duplicate',t=>{
  const {db,dir}=context(t)
  for(const id of ['a','b'])db.record({id,folder:dir},{...msg,content:'private-'+id},{eventId:'e1'})
  assert.equal(db.read().length,2)
  db.record({id:'a',folder:dir},msg,{eventId:'e2'})
  db.record({id:'a',folder:dir},msg,{eventId:'e2'})
  db.record({id:'c',parentChat:'a',folder:dir},msg,{eventId:'e1'})
  assert.equal(db.read().length,3)
  assert.doesNotMatch(JSON.stringify(db.read()),/private-/)
})
test('same display labels retain distinct group IDs after renaming and deletion',t=>{
  const {db,dir,library}=context(t)
  library.projectsByMode={0:{folders:['x','y'],projectMeta:{x:{title:'same'},y:{title:'same'}}}}
  for(const [i,id] of ['x','y'].entries())db.record({id,mode:0,folder:id,assistantId:i?'B':'A'},{...msg,provider:'desktop-'+id})
  for(const field of ['assistantId','projectId','modelId','providerId']){
    const keys=db.read().map(r=>r[field]);assert.equal(new Set(keys).size,2,field)
    library.assistants=[];assert.deepEqual(db.read().map(r=>r[field]),keys)
    assert.ok(usage.csv(db.read()).includes(keys[0]))
  }
})
test('partial totals include known zero, missing count and unknown totals',()=>{
  assert.deepEqual(usage.aggregate([{n:null},{n:0},{n:7}],'n'),{value:7,missing:1})
  assert.deepEqual(usage.aggregate([{n:null}],'n'),{value:null,missing:1})
  assert.deepEqual(usage.aggregate([{n:0}],'n'),{value:0,missing:0})
})
test('queue survives abort and requeue failure without silent resend',async()=>{
  const {journal}=require('./queue.cjs')
  const store={},pending={steering:['first'],followUp:['second','third']}
  const create=()=>journal(store,()=>{},()=>true)
  let q=create()
  q.update('a',pending)
  await q.stop('a',async k=>k==='clear_queue'?pending:undefined)
  q=create()
  assert.deepEqual(q.saved('a'),pending)
  assert.deepEqual(q.saved('b'),{steering:[],followUp:[]})
  q.clear('a')
  q.update('a',pending)
  await assert.rejects(q.replace('a',pending,{...pending,followUp:['new','third']},async k=>{
    if(k==='clear_queue')return pending
    throw Error('disconnect')
  }))
  assert.deepEqual(create().saved('a').followUp,['new','third'])
})
test('final step indicates overspending and unknown metering',async()=>{
  for(const cost of [.9,null]){
    const engine=require('./workflows.cjs').workflows({library:{},save(){},locked:()=>false,pool:()=>({runSingle:async()=>({cost,text:'ok'})})})
    const {tasks}=await engine.action({op:'add',entry:{name:'test',budget:.5,steps:[{model:{provider:'p',id:'m'},message:'x'}]}})
    const result=(await engine.action({op:'run',key:tasks[0].id})).runs[0]
    assert.match(result.status,cost==null?/未计量/:/超预算/)
    assert.equal(result.budget,.5)
    assert.equal(result.over,cost==null?null:.4)
  }
})
test('legacy v1 rows bind to original JSONL events; duplicate history, branch and clear watermark',t=>{
  const {dir,db,library}=context(t)
  const {DatabaseSync}=require('node:sqlite'),{createHash,randomUUID}=require('node:crypto')
  const raw=new DatabaseSync(path.join(dir,'usage.sqlite'))
  const a={id:randomUUID(),mode:0,folder:dir},b={...a,id:randomUUID(),parentChat:a.id}
  const oldKey=createHash('sha256').update(JSON.stringify(['assistant',msg.timestamp,msg.provider,msg.model,null,msg.usage,'stop'])).digest('hex')
  raw.prepare('INSERT INTO requests VALUES(?,?,?,?)').run(oldKey,a.id,msg.timestamp,JSON.stringify({...msg.usage,model:msg.model,provider:msg.provider,first:20}))
  raw.close()
  for(const c of [a,b]){
    const folder=path.join(dir,'sessions',c.id)
    fs.mkdirSync(folder,{recursive:true})
    const timestamp=new Date(msg.timestamp).toISOString()
    const entries=[{type:'session',id:randomUUID(),cwd:dir,timestamp,version:3},
      ...['event-01','event-02'].map(id=>({type:'message',id,timestamp,message:{...msg,role:'assistant',content:[{type:'text',text:'sensitive'}]}}))]
    fs.writeFileSync(path.join(folder,'test.jsonl'),entries.map(e=>JSON.stringify(e)).join('\n')+'\n')
    library.chats.unshift(c)
  }
  assert.equal(db.importHistory(),0)
  db.importHistory()
  assert.equal(db.read().length,2)
  assert.equal(db.read()[0].first,20)
  db.clear()
  db.importHistory()
  assert.equal(db.read().length,0)
})
test('rates match exact IDs and include cache tokens in tier selection',()=>{
  const prices=require('./prices.js')
  assert.equal(prices.automatic('gpt-6.3-astra',{input:272000}).input,8)
  assert.equal(prices.automatic('gpt-6.3-astra',{input:272000,cacheRead:1}).input,16)
  assert.equal(prices.automatic('claude-haiku-5-5',{input:100001}).output,2.5)
  assert.equal(prices.automatic('gemini-4-carbon').input,4)
  assert.equal(prices.automatic('gemini-4-carbon-vendor'),null)
  assert.equal(prices.automatic('gpt-6.3-astra',{}, {tier:'fast'}),null)
})
test('custom protocol fields stay encrypted, host-bound and hidden from UI',()=>{
  const {encode,decode}=require('./parameters.cjs')
  const m={id:'standard',provider:'test',baseUrl:'https://example.org',api:'openai-completions'}
  const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}
  const value=encode({headers:'{"x-demo":"sample-value"}',topK:3,frequency:.2},m,null,storage)
  assert.equal(value.topK,undefined)
  assert.equal(decode(value,m,storage).headers['x-demo'],'sample-value')
  assert.equal(decode(value,m,storage,true).headers,undefined)
  assert.throws(()=>decode(value,{...m,baseUrl:'https://example.com'},storage))
  assert.throws(()=>encode({headers:'{"Host":"invalid"}'},m,null,storage))
})
test('Office import, code scope and sparse vector source ranking',async t=>{
  const {zipSync,strToU8}=require('fflate'),{pages,rank,directory}=require('./knowledge.cjs')
  const doc=await pages({name:'notes.docx',bytes:zipSync({'word/document.xml':strToU8('<w:document><w:body><w:p><w:r><w:t>会议纪要</w:t></w:r></w:p></w:body></w:document>')})})
  assert.equal(doc[0][1],'会议纪要')
  const excel=await pages({name:'book.xlsx',bytes:zipSync({'xl/worksheets/sheet1.xml':strToU8('<worksheet><sheetData><row r="8"><c><v>78</v></c></row></sheetData></worksheet>')})})
  assert.equal(excel[0][1],'78')
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pi-code-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  fs.writeFileSync(path.join(root,'example.js'),'queueBackup()')
  fs.writeFileSync(path.join(root,'.secret.js'),'hidden')
  const files=await directory(root)
  assert.equal(files.length,1)
  const result=rank([{on:true,doc:true,title:'本地',sections:await pages(files[0])}],'queue',200)
  assert.match(result[0].text,/行 1/)
})
test('stop before next step and resume once after restart, never replay uncertain requests',async()=>{
  const library={},sent=[]
  const {workflows}=require('./workflows.cjs')
  const opts={library,save(){},locked:()=>false,previousText:()=> 'result',pool:()=>({runSingle:async a=>{sent.push(a.message);return {id:'1',cost:0,text:'result'}}})}
  const engine=workflows(opts),step={model:{provider:'p',id:'m'},message:'start'}
  const key=(await engine.action({op:'add',entry:{name:'two',budget:1,steps:[step,{...step,message:'finish'}]}})).tasks[0].id
  const running=engine.action({op:'run',key})
  await engine.action({op:'pause',key})
  await running
  assert.equal(library.executions[0].status,'已暂停')
  const next=workflows(opts)
  await next.action({op:'resume',key})
  assert.equal(sent.length,2)
  assert.match(sent[1],/result/)
  const r=library.executions[0]
  r.status='运行中';r.inflight=true;next.recover()
  await assert.rejects(next.action({op:'resume',key}))
  assert.equal(sent.length,2)
})
test('MCP stdio sends JSON-RPC to an isolated child and shuts it down',async t=>{
  const {stdio}=require('./mcp-local.cjs'),{mcp}=require('./studio.cjs')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-local-tool-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const file=path.join(dir,'fixture.cjs')
  fs.writeFileSync(file,`require('node:readline').createInterface({input:process.stdin}).on('line',s=>{const m=JSON.parse(s);if(m.id)console.log(JSON.stringify({id:m.id,result:m.id===1?{protocolVersion:m.params.protocolVersion}:{tools:[{name:'sample',inputSchema:{}}]}}))})`)
  const result=await stdio({command:process.execPath,args:[file]},send=>mcp('local',null,null,send))
  assert.equal(result[0].title,'sample')
})

test('PDF local text extraction keeps the page reference',async()=>{
  const {pages}=require('./knowledge.cjs')
  let file='%PDF-1.4\n'
  const offsets=[]
  const text='BT /F1 12 Tf 50 100 Td (Preview note) Tj ET\n'
  for(const block of ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+text.length+' >>\nstream\n'+text+'endstream']){
    offsets.push(file.length)
    file+=offsets.length+' 0 obj\n'+block+'\nendobj\n'
  }
  const xref=file.length
  file+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'
  const out=await pages({name:'text.pdf',bytes:Buffer.from(file)})
  assert.equal(out[0][0],'第 1 页')
  assert.match(out[0][1],/Preview note/)
})
test('web requests are explicit and stale approvals cannot cross sessions',async()=>{
  const {studio}=require('./studio.cjs')
  let c={id:'chat',mode:0,assistantId:'demo'}
  const actions=studio({library:{},owner:()=>c,save(){},test:true})
  const enable=op=>actions.resources({id:c.id,op,value:true})
  const read={operation:'read',argument:'https://example.org/news'}
  await enable('read')
  await assert.rejects(actions.internal.invoke(read,()=>true))
  await enable('auto')
  await assert.rejects(actions.internal.invoke(read,()=>false))
  assert.match(await actions.internal.invoke(read,()=>true),/example.org\/news/)
  await assert.rejects(actions.internal.invoke(read,()=>{c={id:'next',mode:0};return true}))
})
