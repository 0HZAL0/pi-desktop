// Local Pi SDK comparison. Both arms use the same bundled CLI, model,
// tools, generated files, one user input, usage meter and loopback service.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {spawn}=require('node:child_process'),readline=require('node:readline')
const {once}=require('node:events'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const limits=require('../desktop/context-budget.cjs')
const root=path.resolve(__dirname,'..')
const node=path.join(root,'node_modules','node-win-'+process.arch,'bin','node.exe')
const cli=path.join(root,'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js')
const extension=path.join(root,'desktop/provider-extension.mjs')
const model={id:'fixture',name:'Local',contextWindow:32768,maxTokens:8192,input:['text'],reasoning:false,provider:'fixture'}
const seed='CONTRACT_934 exit=23'
const file=i=>'step-'+i+'.txt'
const data=i=>String(i).repeat(10300)
async function run(arm,scenario){
  const local=arm==='desktop',dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-comparison-'))
  const sessions=path.join(dir,'sessions')
  fs.mkdirSync(sessions)
  for(const n of [1,2])fs.writeFileSync(path.join(dir,'in'+n+'.txt'),'PROOF-'+n+' '+'x'.repeat(34000)+' TAIL-'+n)
  const events=[],errors=[],requests=[],pending=new Map()
  let step=0,serial=0,completed=false,refused=false,lost=false,missing=[],child
  const server=http.createServer(async(req,res)=>{
    try{
      let raw=''
      for await(const chunk of req)raw+=chunk
      const body=JSON.parse(raw),text=JSON.stringify(body.messages),summary=!body.tools?.length
      const input=limits.estimatePayload(body),kind=summary?'summary':'work'
      requests.push({kind,input,hasReader:body.tools?.some(t=>t.function.name==='desktop_context_read')})
      if(requests.length>35||input>32768){
        refused=true
        return res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'local input limit exceeded'}}))
      }
      const calls=[]
      let answer=''
      if(summary){
        // Same lossy summarizer in both arms, or same faithful one as a control.
        answer='Work in progress.'
        if(scenario==='faithful'){
          if(text.includes(seed))answer+=' '+seed
          for(let i=1;i<=9;i++)if(text.includes(file(i)))answer+=' '+file(i)
        }
      }else{
        if(!text.includes(seed))lost=true
        if(scenario==='read'){
          if(!step){
            for(const i of [1,2])calls.push(['read',{path:'in'+i+'.txt'}])
            step++
          }else{
            for(const proof of ['PROOF-1','PROOF-2','TAIL-1','TAIL-2'])if(!text.includes(proof))missing.push(proof)
          }
        }else if(scenario!=='short'){
          for(let i=1;i<=step;i++)if(!text.includes(file(i)))missing.push(file(i))
          if(!lost&&!missing.length&&step<9){
            step++
            calls.push(['write',{path:file(step),content:data(step)}])
          }
        }
        if(!calls.length){
          completed=!lost&&!missing.length
          answer=completed?'DONE exit=23':'INCOMPLETE'
        }
      }
      const delta=calls.length?{role:'assistant',tool_calls:calls.map(([name,args],index)=>({index,
        id:'c'+requests.length+'_'+index,type:'function',function:{name,arguments:JSON.stringify(args)}}))}:{role:'assistant',content:answer}
      const output=limits.estimatePayload(delta)
      if(input+output>32768){
        refused=true
        return res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'local total limit exceeded'}}))
      }
      requests.at(-1).output=output
      res.writeHead(200,{'Content-Type':'text/event-stream',Connection:'close'})
      const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'sample-'+requests.length,
        object:'chat.completion.chunk',model:body.model,choices:[{index:0,delta,finish_reason}],
        ...(finish_reason?{usage:{prompt_tokens:input,completion_tokens:output,total_tokens:input+output}}:{})})+'\n\n')
      chunk(delta)
      chunk({},calls.length?'tool_calls':'stop')
      res.end('data: [DONE]\n\n')
    }catch(e){errors.push(e.message);res.destroy()}
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try{
    fs.writeFileSync(path.join(dir,'models.json'),JSON.stringify({providers:{fixture:{
      baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',api:'openai-completions',apiKey:'fixture',models:[model]}}}))
    fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({retry:{enabled:false},...(arm==='pi-tuned'?{compaction:{keepRecentTokens:4096}}:{})}))
    const args=[cli,'--mode','rpc','--session-dir',sessions,'--no-extensions','--no-mcp','--no-approve',
      '--no-skills','--no-context-files','--no-prompt-templates','--system-prompt','Fixed local task.',
      '--tools',local?'read,write,desktop_context_read':'read,write','--provider','fixture','--model','fixture']
    if(local)args.push('-e',extension)
    child=spawn(node,args,{cwd:dir,env:{...process.env,PI_CODING_AGENT_DIR:dir,PI_SKIP_VERSION_CHECK:'1'},
      stdio:['pipe','pipe','pipe','ipc'],windowsHide:true})
    const respond=m=>{
      const job=pending.get(m.id)
      if(job){pending.delete(m.id);job(m)}
    }
    child.stderr.resume()
    child.on('message',m=>{
      if(m==='providers')return child.send([])
      if(m.type==='prompt-response')return respond(m)
      if(m.type==='authorize')return child.send({type:'authorization',id:m.id,prompt:m.name==='write'&&/^step-[1-9]\.txt$/.test(m.input?.path)})
      if(m.type==='budget-error')refused=true
    })
    readline.createInterface({input:child.stdout}).on('line',line=>{
      let m
      try{m=JSON.parse(line)}catch{return}
      if(m.type==='response')respond(m)
      else events.push(m)
    })
    const call=(type,data={},control=false)=>new Promise((resolve,reject)=>{
      const id='q'+(++serial)
      const timeout=setTimeout(()=>reject(Error('timeout '+type)),15000)
      pending.set(id,m=>{clearTimeout(timeout);if(m.success===false)reject(Error(m.error));else resolve(m.data??m.value)})
      if(control)child.send({id,type,prompt:data})
      else child.stdin.write(JSON.stringify({id,type,...data})+'\n')
    })
    const current=await call('get_state')
    assert.equal(current.model.contextWindow,32768)
    if(local){
      const stats=await call('context-stats',{modelKey:JSON.stringify(['fixture','fixture'])},true)
      const budget={...limits.budget({},2,model),enabled:true,mode:2,policy:'custom',threshold:60,
        continuity:true,clean:true,runId:randomUUID(),sessionId:stats.sessionId,leafId:stats.leafId}
      await call('compaction-policy',false,true)
      await call('generation',{budget},true)
      await call('set',null,true)
    }
    const start=Date.now()
    await call('prompt',{message:seed+' '+scenario+' Follow the file task and report once.'})
    while(!events.some(e=>e.type==='agent_settled')){
      if(Date.now()-start>35000||child.exitCode!=null)throw Error('settlement timeout')
      await delay(30)
    }
    const rows=fs.readdirSync(sessions).filter(f=>f.endsWith('.jsonl')).flatMap(f=>
      fs.readFileSync(path.join(sessions,f),'utf8').trim().split('\n').map(s=>JSON.parse(s)))
    const count=kind=>requests.filter(r=>r.kind===kind).length
    const sum=kind=>requests.filter(r=>r.kind===kind&&r.output).reduce((n,r)=>n+r.input,0)
    const calls=events.filter(e=>e.type==='tool_execution_start')
    const writes=calls.filter(e=>e.toolName==='write')
    const valid=['short','read'].includes(scenario)||Array.from({length:9},(_,i)=>path.join(dir,file(i+1)))
      .every((f,i)=>fs.existsSync(f)&&fs.readFileSync(f,'utf8')===data(i+1))
    if(local&&scenario==='read')assert.ok(requests.find(r=>r.kind==='work'&&r.hasReader),'missing read tool')
    const report={arm,scenario,success:completed&&valid&&!refused,work:count('work'),summary:count('summary'),
      checkpoints:rows.filter(e=>e.type==='compaction').length,edits:rows.filter(e=>e.type==='context_edit').length,
      workInput:sum('work'),summaryInput:sum('summary'),output:requests.reduce((n,r)=>n+(r.output||0),0),peak:Math.max(...requests.map(r=>r.input)),tools:calls.length,
      writes:writes.length,duplicates:writes.length-new Set(writes.map(e=>e.args?.path)).size,
      lost,missing:[...new Set(missing)],refused,settled:events.filter(e=>e.type==='agent_settled').length,ms:Date.now()-start}
    assert.deepEqual(errors,[])
    assert.equal(report.settled,1)
    assert.equal(rows.filter(e=>e.message?.role==='user').length,1)
    if(!refused&&!lost&&!missing.length&&!report.success)throw Error('unexplained failure '+JSON.stringify(report))
    return report
  }finally{
    if(child?.exitCode===null){const exit=once(child,'exit');child.kill();await exit}
    server.closeAllConnections()
    server.close()
    if(path.dirname(dir)===os.tmpdir()&&path.basename(dir).startsWith('pi-comparison-'))
      fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  }
}
async function main(){
  const output=[]
  for(const scenario of ['short','read','lossy','faithful'])for(const arm of ['pi','pi-tuned','desktop']){
    const report=await run(arm,scenario)
    output.push(report)
    console.log(JSON.stringify(report))
  }
  fs.mkdirSync('dist',{recursive:true})
  fs.writeFileSync('dist/context-comparison.json',JSON.stringify(output,null,2)+'\n')
  assert.ok(output.filter(r=>r.arm==='desktop').every(r=>r.success&&r.duplicates===0))
}
main().catch(e=>{console.error(e);process.exitCode=1})
