import test from 'node:test'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {runDesktopAgent} from '../../desktop/desktop-agent/rpc.mjs'
import {openUsage} from '../../desktop/usage.cjs'
import totals from '../../desktop/totals.js'
import {environment} from './runtime.mjs'

test('FreeFall 独立模型按请求记账，区分成功、失败和流式中止',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-freefall-meter-'))
  const chat={id:'meter',folder:dir},model='deepseek-v4.1-flash'
  const ledger=openUsage(dir,{chats:[chat],projectsByMode:{},insights:{currency:'USD'}},dir,{list:()=>[]})
  t.after(()=>{ledger.close();fs.rmSync(dir,{recursive:true,force:true})})
  const reasons=[]
  const onUsage=(usage,stopReason)=>{
    reasons.push(stopReason)
    ledger.record(chat,{provider:'91vip',model,usage,stopReason,timestamp:Date.now()},{},'freefall')
  }
  const controller=new AbortController()
  let mode='ok'
  const server=http.createServer((req,res)=>{
    req.resume()
    if(mode==='error')return res.writeHead(400,{'content-type':'application/json'}).end(JSON.stringify({error:{message:'fixture'}}))
    res.writeHead(200,{'content-type':'text/event-stream'})
    const chunk=(delta,finish_reason,usage)=>res.write('data: '+JSON.stringify({
      id:'meter',object:'chat.completion.chunk',model,choices:[{index:0,delta,finish_reason}],usage
    })+'\n\n')
    chunk({role:'assistant',content:'核实'},null)
    if(mode==='abort')return setTimeout(()=>controller.abort(),350)
    chunk({},'stop',{prompt_tokens:120,completion_tokens:8,total_tokens:128})
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();server.closeAllConnections()})
  const run=()=>runDesktopAgent('freefall',{targets:new Map([['web',{}]]),
    signal:AbortSignal.any([controller.signal,AbortSignal.timeout(25000)])},
    {model,prompt:'核实',key:'fixture',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',onUsage})
  await run()
  mode='error'
  await assert.rejects(run(),/模型请求失败/)
  mode='abort'
  await assert.rejects(run(),{name:'AbortError'})
  assert.deepEqual(reasons,['stop','error','aborted'])
  const rows=totals.modelRequests(ledger.read().filter(r=>r.modelId==='91vip/'+model))
  assert.deepEqual(rows.map(r=>r.outcome),['成功','失败','中止'])
  assert.equal(totals.tokens(rows).value,128)
  assert.ok(rows[0].cost>0)
  assert.equal(rows[2].input,null)
  assert.equal(rows[2].cost,null)
})

test('FreeFall 的 Pi RPC 只公开一个工具，目标列表限本次授权',async()=>{
  const sent=[]
  const server=http.createServer(async(req,res)=>{
    let data=''
    for await(const part of req)data+=part
    sent.push(JSON.parse(data))
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    for(const [delta,finish_reason] of [[{role:'assistant',content:'检查完成'},null],[{},'stop']]){
      res.write('data: '+JSON.stringify({id:'test',object:'chat.completion.chunk',model:'fixture',
        choices:[{index:0,delta,finish_reason}]})+'\n\n')
    }
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  try{
    await runDesktopAgent('freefall',{targets:new Map([['web',{}],['excel',{}]]),signal:AbortSignal.timeout(25000)},
      {model:'fixture',prompt:'检查授权',key:'test',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1'})
    assert.equal(sent.length,1)
    assert.ok(sent[0].messages.some(m=>m.role==='system'&&m.content.includes('Omit currency symbols')))
    assert.deepEqual(sent[0].tools.map(t=>t.function.name),['freefall'])
    assert.deepEqual(sent[0].tools[0].function.parameters.properties.target.enum,['web','excel'])
    for(const key of ['CUSTOM_LLM_API_KEY','CUSTOM_LLM_ENDPOINT','PI_DESKTOP_KEY','NODE_OPTIONS','ELECTRON_RUN_AS_NODE'])
      assert.ok(!Object.hasOwn(environment,key))
  }finally{server.close();server.closeAllConnections()}
})

test('模型在同一轮请求两个只读标签时，Pi 串行观察并保留各自返回值',async()=>{
  const observed=[],reasons=[]
  let busy=false,requests=0,delivered=false
  const server=http.createServer(async(req,res)=>{
    let body=''
    for await(const chunk of req)body+=chunk
    const payload=JSON.parse(body)
    const first=++requests===1
    const calls=['web','other'].map((target,index)=>({
      index,id:'request_'+index,type:'function',
      function:{name:'freefall',arguments:JSON.stringify({target,action:'observe'})}
    }))
    if(!first)delivered=['result_web','result_other'].every(v=>JSON.stringify(payload.messages).includes(v))
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    const delta=first?{role:'assistant',tool_calls:calls}:{role:'assistant',content:'完成'}
    for(const [part,finish_reason] of [[delta,null],[{},first?'tool_calls':'stop']]){
      res.write('data: '+JSON.stringify({id:'test',object:'chat.completion.chunk',model:'fixture',
        choices:[{index:0,delta:part,finish_reason}]})+'\n\n')
    }
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  try{
    const task={targets:new Map([['web',{}],['other',{}]]),signal:AbortSignal.timeout(25000),
      async run({target}){
        if(busy)throw Error('并发访问')
        busy=true
        await new Promise(resolve=>setTimeout(resolve,80))
        observed.push(target)
        busy=false
        return {text:'result_'+target,items:[]}
      }}
    await runDesktopAgent('freefall',task,{model:'fixture',prompt:'核对两页',key:'fake',
      onUsage:(_,reason)=>reasons.push(reason),
      baseUrl:'http://127.0.0.1:'+server.address().port+'/v1'})
    assert.deepEqual(reasons,['toolUse','stop'])
    assert.deepEqual(observed,['web','other'])
    assert.ok(delivered)
    assert.equal(requests,2)
  }finally{server.close();server.closeAllConnections()}
})
