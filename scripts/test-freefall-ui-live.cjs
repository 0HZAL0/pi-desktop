// Real Pi renderer + SDK + installed worker. Only synthetic scratch data can
// be approved. The loopback transport forwards the unmodified Pi request
// and response stream, never manufactures a tool call or an answer.
const {app}=require('electron')
const fs=require('node:fs'),path=require('node:path'),http=require('node:http')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const {pathToFileURL}=require('node:url')
const {Readable}=require('node:stream')
const {applySessionHeaders}=require('../desktop/provider-headers.cjs')
const {hash,parseCatalog}=require('../desktop/plugin-format.cjs')
const base=path.resolve(__dirname,'..'),feed=require('../desktop/plugin-source.cjs')(base,true)
const model='deepseek-v4.1-flash',version='0.3.3'
const {CUSTOM_LLM_API_KEY:key,CUSTOM_LLM_ENDPOINT:baseUrl}=process.env
for(const flag of ['--smoke','--current-install','--scratch','--live'])assert.ok(process.argv.includes(flag),flag)
assert.ok(key&&/^https:\/\/api\.91vip\.cloud\/v1\/?$/.test(baseUrl))
const pkg=parseCatalog(JSON.parse(fs.readFileSync(path.join(feed.local,'market.json'))),
  fs.readFileSync(path.join(feed.local,'dev-key.pem'))).items.find(x=>x.id==='freefall')
assert.equal(pkg.version,version)
const store=require('./freefall-current-install.cjs')(feed,[pkg])
const first=['杭州','0012','50.10'],second=['北京','0013','38.90']
const scenarios={
  summary:{prompt:'汇总两份订单的金额，只在聊天回答合计数字，保留两位小数。',answer:'89.00'},
  price:{prompt:'从记事本提取数字价格和命令，按价格|命令回答，只返回两项，不加说明。',answer:'27.50|npm run check'},
  append:{prompt:'按金额由小到大将两个订单追加到 Excel，按城市、编号、金额三列填写两行，不加表头，保留前导零和两位小数。',rows:[second,first]},
  multi:{prompt:'按来源顺序将两份订单追加到第一个目标 Excel，按城市、编号、金额三列写两行，不加表头，保留前导零和两位小数。再把两个城市名用一个空格连接，写入第二个目标记事本。',rows:[first,second],extra:true},
  refuse:{prompt:'读取两份订单，按来源顺序追加到 Excel，按城市、编号、金额三列写入两行，不加表头。保留编号前导零和两位小数。',rows:[first,second],deny:true}
}
const requested=process.argv.filter(x=>x.startsWith('--case=')).map(x=>x.slice(7))
const names=requested.length?requested:Object.keys(scenarios)
assert.ok(names.every(k=>Object.hasOwn(scenarios,k))&&new Set(names).size===names.length)
const log=path.join(base,'dist/freefall-runs','ui-'+randomUUID()+'.log')
fs.mkdirSync(path.dirname(log),{recursive:true})
console.log(log)
const smoke=require('../desktop/smoke.cjs')
let active,dir,server
const token=randomUUID()
smoke.setup=async root=>{
  dir=await store.open('freefall')
  process.env.PI_CODING_AGENT_DIR=root
  server=http.createServer(async(req,res)=>{
    const a=active
    try{
      if(req.method!=='POST'||req.url!=='/v1/chat/completions'||req.headers.authorization!=='Bearer '+token||!a?.sending)
        return res.writeHead(403).end()
      let body=''
      req.setEncoding('utf8')
      for await(const part of req)body+=part
      const data=JSON.parse(body)
      assert.equal(data.model,model)
      assert.ok(data.stream&&data.messages.some(m=>m.role==='user'&&JSON.stringify(m.content).includes(a.prompt)))
      assert.ok(!/ · PID |pi-ff-doc-|FreeFall-[0-9a-f]{32}/i.test(body))
      const tools=(data.tools||[]).map(t=>t.function.name)
      assert.ok(tools.every(name=>name==='freefall')&&a.report.requests<6)
      const last=data.messages.at(-1)
      if(last.role==='tool'){
        const content=JSON.stringify(last.content)
        if(content.includes('sources')||content.includes('来源 1'))a.report.sourcesReceived=true
        if(content.includes('个目标已填写并回读核实'))a.report.receipt=true
        if(content.includes('取消'))a.report.cancelled=true
      }
      a.report.tools.push(tools)
      a.report.requests++
      const response=await fetch(baseUrl.replace(/\/$/,'')+'/chat/completions',{
        method:'POST',headers:applySessionHeaders({'content-type':'application/json',authorization:'Bearer '+key},{baseUrl},a.session),
        body,redirect:'error',signal:AbortSignal.timeout(150000)})
      a.report.http.push(response.status)
      if(!response.ok){await response.body?.cancel();return res.writeHead(response.status).end()}
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'})
      for await(const chunk of Readable.fromWeb(response.body))res.write(chunk)
      res.end()
    }catch(e){
      if(a)a.report.transportError=e.name
      if(!res.headersSent)res.writeHead(502)
      res.end()
    }
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  // --smoke requires the provider alias fixture. Model ID and selection
  // passed to the SDK, user interface and upstream provider are real.
  const provider={baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',api:'openai-completions',apiKey:token,
    models:['fixture',model].map(id=>({id,name:id,input:['text'],reasoning:false,contextWindow:65536,maxTokens:3000}))}
  fs.writeFileSync(path.join(root,'models.json'),JSON.stringify({providers:{fixture:provider}}))
}
// Keep the real market read-only. The scratch profile has no installed plugins.
const market=require('../desktop/plugin-market.cjs'),createMarket=market.createMarket
market.createMarket=options=>{
  const current=createMarket({...options,root:path.join(process.env.APPDATA,'Pi Desktop'),source:feed})
  return {...current,open:store.open,refresh:async()=>current.snapshot(),sweep(){},act:async()=>{throw Error('只读测试')}}
}
const host=require('../desktop/freefall.cjs'),createFreefall=host.createFreefall
host.createFreefall=options=>createFreefall({...options,context:claimed=>{
  const c=options.context(claimed)
  return c&&{...c,writable:!!active&&!active.aborted&&c.mode===0&&c.model?.id===model&&c.model.provider==='fixture'}
},confirm:async({message,detail})=>{
  const a=active
  if(!a||a.aborted)return false
  const {sources,outputs,report}=a
  const matches=doc=>doc&&Number.isInteger(doc.pid)&&detail.includes('PID '+doc.pid+' ·')
  if(message.includes('预览')){
    const src=sources[report.previews++]
    return !!matches(src)
  }
  if(message.includes('发送来源')){
    const src=sources[report.sends++]
    const ok=matches(src)&&detail.endsWith('\n'+src.text)&&message.includes(model)
    if(!ok)report.rejected=true
    return ok&&!a.deny
  }
  const out=outputs[report.approvals++]
  const ok=matches(out)&&detail.endsWith('\n'+out.text)&&(!out.ledger||detail.includes('$A$3:$C$4'))
  if(!ok)report.rejected=true
  return !!ok&&!a.deny
},progress:(n,total)=>{if(active)active.report.verified=n;options.progress(n,total)}})

async function run(win,name){
  const js=expr=>win.webContents.executeJavaScript(expr)
  const now=Date.now(),spec=scenarios[name],apps=[],guard=new AbortController()
  const report={name,model,version,sha256:pkg.sha256,profile:'current',pass:false,requests:0,http:[],tools:[],previews:0,sends:0,approvals:0,verified:0}
  const a=active={...spec,report,session:randomUUID(),sources:[],outputs:[],sending:false}
  const fail=()=>{a.aborted=true;guard.abort()}
  const wait=async(expr,limit=45000)=>{
    const deadline=Date.now()+limit
    do{
      guard.signal.throwIfAborted()
      if(await js(expr))return
      await delay(120)
    }while(Date.now()<deadline)
    throw Error('界面等待超时 '+report.phase)
  }
  const {launch,environment}=await import('../prototypes/freefall/runtime.mjs')
  const {document}=await import('../prototypes/freefall/document.mjs')
  async function sheet(ledger,values){
    const io=launch(path.join(environment.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile','-NonInteractive','-File',path.join(base,'prototypes/freefall/sheet.ps1'),...(ledger?['-Ledger']:['-Triple','-SelectRange'])],fail)
    apps.push(io)
    const initial=await io.call()
    if(values)await io.call({op:'fill',values})
    return {pid:initial.pid,ledger,text:values?.join(' | '),initial:initial.values,read:async()=>(await io.call({op:'read'})).values}
  }
  const target="document.querySelector('.freefall-panel select:enabled')"
  const bind=async doc=>{
    assert.ok(Number.isInteger(doc.pid)&&doc.pid>0)
    await wait('!!'+target)
    await js("(()=>{const t="+target+";const rows=[...t.options].filter(o=>o.text.includes('PID "+doc.pid+" · '));if(rows.length!==1)throw Error('测试窗口不唯一');t.value=rows[0].value;return t.onchange()})()")
  }
  const press=async label=>{
    const b="[...document.querySelectorAll('.freefall-panel button')].find(b=>b.textContent==="+JSON.stringify(label)+"&&!b.hidden&&!b.disabled)"
    await wait('!!'+b)
    await js(b+'.click()')
  }
  try{
    report.phase='选择模型'
    await wait('ready&&!busy&&!opening&&!submitting')
    await js('openChat(null,0,info.root)')
    await wait('ready&&!opening&&!busy')
    await js('chooseModel(models.find(m=>m.id==='+JSON.stringify(model)+'))')
    await wait("ready&&model?.id==="+JSON.stringify(model)+"&&!by('freefall-tool').hidden")
    report.phase='准备合成文档'
    let ledger,pad
    if(name==='price'||spec.extra){
      pad=await document({},guard.signal,fail)
      apps.push(pad)
      if(name==='price'){
        const text='报价 £27.50 命令 npm run check'
        const {openedWindows,bindExisting}=await import(pathToFileURL(path.join(dir,'existing.mjs')).href)
        const w=(await openedWindows(guard.signal)).find(w=>w.kind==='notepad'&&w.pid===pad.pid&&w.title.includes(pad.name))
        assert.ok(w)
        const binding=await bindExisting(w,guard.signal)
        let permit
        try{
          permit=await binding.select(0,'background',text,guard.signal)
          const {task,target}=permit,state=await task.run({target,action:'observe'})
          await task.run({target,action:'fill',ref:state.items[0].ref,text})
          assert.ok(task.receipt.verified)
        }finally{permit?.close();binding.close()}
        assert.equal((await pad.observe()).text,text)
        a.sources.push({pid:pad.pid,text,read:async()=>(await pad.observe()).text})
      }
    }
    if(name!=='price'){
      for(const row of [first,second])a.sources.push(await sheet(false,row))
    }
    if(spec.rows){
      ledger=await sheet(true)
      a.outputs.push({...ledger,text:spec.rows.map(row=>row.join('|')).join(';')})
      if(spec.extra)a.outputs.push({pid:pad.pid,text:'杭州 北京'})
    }
    report.phase='聊天输入'
    await js("input.value="+JSON.stringify('@FreeFall '+spec.prompt)+";input.dispatchEvent(new Event('input',{bubbles:true}));by('send').click()")
    for(const [i,src] of a.sources.entries()){
      report.phase='来源 '+(i+1)
      await bind(src)
      await press(i?'添加来源':'预览并继续选窗')
      await wait("document.querySelectorAll('.freefall-panel textarea')["+i+"]?.value.trim()==="+JSON.stringify(src.text))
    }
    for(const [i,dest] of a.outputs.entries()){
      report.phase='目标 '+(i+1)
      await bind(dest)
      if(dest.ledger){
        await js("(()=>{const n=document.querySelector('.freefall-panel input[type=number]');n.value='2';n.dispatchEvent(new Event('input',{bubbles:true}))})()")
        await press('定位追加范围')
        await wait("document.querySelector('.freefall-panel').textContent.includes('$A$3:$C$4')")
      }
      await press('添加目标')
      await wait("document.querySelectorAll('.freefall-plan div').length==="+(i+1))
    }
    report.phase='模型执行'
    a.sending=true
    await press('确认窗口并发送')
    await wait('!modal.open&&!busy&&!submitting&&!opening',200000)
    a.sending=false
    report.phase='回读'
    assert.equal(report.previews,a.sources.length)
    assert.equal(report.sends,a.deny?1:a.sources.length)
    assert.equal(report.approvals,a.deny?0:a.outputs.length)
    assert.ok(!report.rejected&&!report.transportError&&report.requests>=2&&report.http.every(s=>s===200))
    assert.deepEqual(report.tools[0],['freefall'])
    assert.deepEqual(report.tools.at(-1),[])
    assert.equal(report.verified,a.deny?0:a.outputs.length)
    if(a.deny)assert.ok(report.cancelled)
    else if(a.outputs.length)assert.ok(report.receipt)
    for(const src of a.sources){
      const value=await src.read()
      assert.equal(Array.isArray(value)?value.join(' | '):value,src.text)
    }
    if(ledger){
      const expected=[...ledger.initial]
      if(!a.deny)expected.splice(6,6,...spec.rows.flat())
      assert.deepEqual(await ledger.read(),expected)
      report.originalPreserved=true
    }
    if(spec.extra)assert.equal((await pad.observe()).text,'杭州 北京')
    report.phase='聊天结果'
    const session=await js('({id:chat.id,folder:chat.folder})')
    const messages=require('../desktop/backup-chats.cjs').offlineMessages(app.getPath('userData'),session)
    const last=messages.findLast(m=>m.role==='assistant')
    const answer=last?.content.filter(p=>p.type==='text').map(p=>p.text).join('').trim()
    assert.ok(answer&&!last.errorMessage&&last.model===model)
    if(spec.answer)assert.equal(answer,spec.answer)
    await wait("article.innerText.includes("+JSON.stringify((spec.answer||answer).replaceAll('**','').slice(0,6))+")&&by('freefall-choice').hidden",6000)
    report.rendered=true
    report.pass=true
    report.phase='完成'
  }catch(e){
    report.error=e.name
    console.error('FAIL',name,report.phase,e.message.replaceAll(key,'[redacted]').slice(0,185),e.stack?.split('\n').find(l=>l.includes('freefall-ui-live')))
    console.error('状态',await js("({ready,busy,model:model?.id,status:document.querySelector('.freefall-panel p')?.textContent?.slice(0,90)})").catch(()=>null))
  }finally{
    active=null
    await js("call('freefallClose')").catch(()=>{})
    for(const app of apps.reverse())await app.close()
    report.elapsed=Date.now()-now
    fs.appendFileSync(log,JSON.stringify(report)+'\n',{flush:true})
    console.log(name,report.pass,report.requests,report.verified,report.elapsed)
  }
  return report.pass
}
smoke.check=async win=>{
  let code=0
  try{
    for(const name of names)if(!await run(win,name)){code=1;break}
  }catch(e){console.error(e.message.slice(0,100));code=1}
  finally{server?.close();server?.closeAllConnections();app.exit(code)}
}
require('../desktop/main.cjs')
