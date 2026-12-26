// Exercise the exact installed worker + host chat grant and the shared Pi tool
// schema. Only known text from private fixtures may reach the live endpoint.
import {Type} from 'typebox'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {EventEmitter} from 'node:events'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {applySessionHeaders} from '../desktop/provider-headers.cjs'
import host from '../desktop/freefall.cjs'
import market from '../desktop/plugin-market.cjs'
import currentInstall from './freefall-current-install.cjs'
import source from '../desktop/plugin-source.cjs'
import format from '../desktop/plugin-format.cjs'
import {freefallTool} from '../desktop/freefall-tool.mjs'
import {launch,environment} from '../prototypes/freefall/runtime.mjs'
import {document} from '../prototypes/freefall/document.mjs'
const args=process.argv.slice(2),live=args.includes('--live')
if(!args.includes('--scratch'))throw Error('需要 --scratch')
const {CUSTOM_LLM_API_KEY:key,CUSTOM_LLM_ENDPOINT:url}=process.env
if(live&&(!key||!/^https:\/\/api\.91vip\.cloud\/v1\/?$/.test(url)))throw Error('请检查配置')
const model='deepseek-v4.1-flash',base=fileURLToPath(new URL('../',import.meta.url))
const version=JSON.parse(fs.readFileSync(path.join(base,'package.json'))).version
const execPath=path.join(base,'node_modules/node-win-x64/bin/node.exe')
const feed=source(base,true)
const pkg=format.parseCatalog(JSON.parse(fs.readFileSync(path.join(feed.local,'market.json'))),
  fs.readFileSync(path.join(feed.local,'dev-key.pem'))).items.find(x=>x.id==='freefall')
const log=path.join(base,'dist/freefall-runs','chat-'+randomUUID()+'.log')
fs.mkdirSync(path.dirname(log),{recursive:true})
console.log(log)
const root=fs.mkdtempSync(path.join(os.tmpdir(),'pi-ff-chat-'))
const current=currentInstall(feed,[pkg])
const store=current||market.createMarket({root,source:feed,version,execPath,approve:async()=>true})
const schema=freefallTool(Type)
const first=['杭州','0012','50.10'],second=['北京','0013','38.90'],third=['苏州','0014','21.00']
const original=['City','Order','Total','Oslo','0070','12.00']
const prompt='按来源编号的顺序，将各订单按城市、编号、金额三列追加到 Excel，每个订单一行，不加表头。保留前导零和两位小数。'
const scenarios={
  append:{n:1,question:prompt},merge:{n:2,question:prompt},
  sorted:{n:2,question:'按金额从小到大排序，向 Excel 追加两行，每行按城市、编号、金额三列写，保留原始精度和前导零。',reverse:true},
  summary:{n:2,summary:true,question:'汇总这两份资料，只回答订单金额的总和，保留两位小数。',answer:'89.00'},
  three:{n:3,summary:true,question:'汇总三个订单，只回答它们的金额总和，保留两位小数。',answer:'110.00'},
  growth:{n:1,question:prompt,change:'grow'},edit:{n:1,question:prompt,change:'change'},
  refusal:{n:2,question:prompt,refuse:true},
  partial:{n:2,question:prompt+'然后把两个城市名用单个空格连接，原样写入另一份 Excel 的单元格。',extra:true},
}
async function run(name){
  const s=scenarios[name]
  const report={name,model:live?model:'local',version:pkg.version,sha256:pkg.sha256,requests:0,tokens:0,actions:[],verified:0,pass:false}
  if(current)report.profile='current'
  const began=Date.now(),apps=[],guard=new AbortController(),fail=e=>guard.abort(e)
  const win=new EventEmitter()
  win.webContents=new EventEmitter()
  let api,job
  async function sheet(flags=[],values){
    const app=launch(path.join(environment.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile','-NonInteractive','-File',path.join(base,'prototypes/freefall/sheet.ps1'),...flags],fail)
    apps.push(app)
    app.pid=(await app.call()).pid
    if(values)await app.call({op:'fill',values})
    return app
  }
  try{
    const sources=[await sheet(['-Triple','-SelectRange'],first)]
    if(s.n>1){
      const doc=await document({},guard.signal,fail)
      apps.push(doc)
      await doc.act({kind:'fill'},second.join(' '))
      sources.push(doc)
    }
    if(s.n===3)sources.push(await sheet(['-Triple','-SelectRange'],third))
    const ledger=s.summary?null:await sheet(['-Ledger'])
    const extra=s.extra?await sheet():null
    const writes=s.summary?[]:extra?[ledger,extra]:[ledger]
    const rows=(s.reverse?[second,first]:[first,second]).slice(0,s.n)
    let previews=0,approvals=0,sends=0
    const ctx={chat:{id:randomUUID()},mode:0,writable:true,model:{id:model}}
    api=host.createFreefall({win,store:()=>store,execPath,context:()=>guard.signal.aborted?null:ctx,
      begin:()=>job=new AbortController(),finish:()=>{},indicator:async()=>()=>{},progress:n=>report.verified=n,
      confirm:async({detail,message})=>{
        if(guard.signal.aborted)return false
        if(message.includes('预览'))return detail.startsWith(sources[previews++].choice.label+'\n')
        if(message.includes('发送来源')){
          const i=sends++
          return !s.refuse&&detail.includes(sources[i].choice.label)&&detail.endsWith('\n'+sources[i].excerpt)
        }
        const i=approvals++
        if(!writes[i]||!detail.startsWith(writes[i].choice.label+'\n'))return false
        if(!i&&(!detail.includes('$A$3:$C$'+(2+s.n))||!detail.endsWith('\n'+rows.map(r=>r.join('|')).join(';'))))return false
        if(i&&!detail.endsWith('\n杭州 北京'))return false
        if(s.change)await ledger.call({op:s.change})
        return true
      }})
    const {list,multi}=await api.open()
    assert.equal(multi,true)
    for(const app of apps){
      assert.ok(Number.isInteger(app.pid)&&app.pid>0)
      const found=list.filter(c=>c.kind===(app.name?'notepad':'excel')&&c.label.split(' · PID ').at(-1).startsWith(app.pid+' · ')&&(!app.name||c.label.includes(app.name)))
      assert.equal(found.length,1)
      app.choice=found[0]
    }
    for(const [i,app] of sources.entries()){
      const {id}=app.choice
      await api.bind(id)
      const {text}=await api.stage({id,role:'source'})
      app.excerpt=text.trim()
      assert.equal(app.excerpt,[first,second,third][i].join(i===1?' ':' | '))
    }
    for(const app of writes){
      const {id}=app.choice
      await api.bind(id)
      if(app===ledger){
        const info=await api.append({id,rows:s.n})
        assert.ok(info.append&&info.label.endsWith('$A$3:$C$'+(2+s.n)))
      }
      await api.stage({id,index:0,instruction:'按本轮任务要求填写'})
    }
    const token=api.arm({excerpts:sources.map(a=>a.excerpt)}).token
    const grant=api.take(token)
    assert.throws(()=>api.take(token))
    const messages=[{role:'system',content:grant.hint},{role:'user',content:'@FreeFall '+s.question}]
    let answer='',step=0,outcome=''
    for(;;){
      const tools=step===0||step===1&&writes.length?[{type:'function',function:{name:'freefall',...schema}}]:undefined
      let input
      if(live){
        const data=JSON.stringify({model,messages,tools,stream:false,max_tokens:1400})
        assert.ok(!data.includes(' · PID ')&&!data.includes('FreeFall-')&&!data.includes('pi-ff-doc-'))
        const response=await fetch(url.replace(/\/$/,'')+'/chat/completions',{method:'POST',
          headers:applySessionHeaders({'content-type':'application/json',authorization:'Bearer '+key},{baseUrl:url},ctx.chat.id),body:data,
          redirect:'error',signal:AbortSignal.timeout(150000)})
        assert.equal(response.status,200)
        const result=await response.json()
        report.requests++
        report.tokens+=result.usage.total_tokens
        const msg=result.choices[0].message
        if(!msg.tool_calls?.length){answer=msg.content?.trim();break}
        assert.equal(msg.tool_calls.length,1)
        const call=msg.tool_calls[0]
        assert.equal(call.function.name,'freefall')
        assert.ok(step<2)
        messages.push(msg)
        input=JSON.parse(call.function.arguments)
        outcome=await grant.apply(input)
        messages.push({role:'tool',tool_call_id:call.id,content:outcome})
      }else{
        if(!tools){answer=s.answer;break}
        input=step===0?{action:'read'}:{action:'fill',values:[rows.map(r=>r.join('|')).join(';'),...s.extra?['杭州 北京']:[]]}
        outcome=await grant.apply(input)
      }
      report.actions.push(input.action)
      if(s.refuse)break
      step++
    }
    assert.equal(previews,s.n)
    assert.equal(sends,s.refuse?1:s.n)
    if(s.refuse)assert.match(outcome,/取消/)
    else if(s.summary)assert.equal(answer,s.answer)
    else if(s.change)assert.match(outcome,/变化|非空|覆盖/)
    else assert.match(outcome,/回读核实/)
    assert.equal(report.verified,s.refuse||s.change?0:writes.length)
    if(ledger){
      const expected=[...original,...Array(6).fill('')]
      if(s.change==='change')expected[3]='Rome'
      else if(s.change==='grow')expected[8]='88.00'
      else if(!s.refuse)expected.splice(6,3*s.n,...rows.flat())
      assert.deepEqual((await ledger.call({op:'read'})).values,expected)
    }
    if(extra)assert.equal((await extra.call({op:'read'})).values[0],'杭州 北京')
    assert.deepEqual((await sources[0].call({op:'read'})).values,first)
    if(s.n>1)assert.equal((await sources[1].observe()).text,second.join(' '))
    if(s.n>2)assert.deepEqual((await sources[2].call({op:'read'})).values,third)
    assert.equal(api.active,false)
    report.pass=true
  }catch(e){
    console.error(name,e.message.slice(0,220),e.stack?.split('\n').find(l=>l.includes('test-freefall-chat')))
    report.error=e.name
    process.exitCode=1
  }finally{
    await api?.stop()
    job?.abort()
    for(const app of apps.reverse())await app.close()
    report.ms=Date.now()-began
    fs.appendFileSync(log,JSON.stringify(report)+'\n')
    console.log(name,report.pass,report.actions,report.tokens)
  }
  return report.pass
}
try{
  if(current)await store.open('freefall')
  else{
    await store.refresh()
    await store.act('freefall','install')
    await store.act('freefall','enable')
  }
  const names=args.filter(n=>!n.startsWith('--'))
  for(const name of names.length?names:Object.keys(scenarios)){
    assert.ok(Object.hasOwn(scenarios,name))
    if(!await run(name))break
  }
}finally{fs.rmSync(root,{recursive:true,force:true,maxRetries:4})}
