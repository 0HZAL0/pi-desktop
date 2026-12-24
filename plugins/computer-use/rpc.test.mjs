import {test} from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {Task} from './session.mjs'
import {runPi} from '../../desktop/cu/rpc.mjs'

test('隔离 Pi RPC 只提供电脑工具，回读可交给下一轮模型',async()=>{
  const sent=[],headers=[]
  const server=http.createServer(async(req,res)=>{
    let data=''
    for await(const b of req)data+=b
    const body=JSON.parse(data)
    sent.push(body)
    headers.push(req.headers.authorization)
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({
      id:'fixture',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n')
    const input=sent.length===1?{action:'observe',target:'test'}:sent.length===2?
      {action:'fill',target:'test',ref:JSON.parse(body.messages.at(-1).content).items[0].ref,text:'示例'}:null
    if(input)chunk({role:'assistant',tool_calls:[{index:0,id:'tool'+sent.length,type:'function',
      function:{name:'computer_use',arguments:JSON.stringify(input)}}]})
    else chunk({role:'assistant',content:'已核实'})
    chunk({},input?'tool_calls':'stop')
    res.end('data: [DONE]\n\n')
  })
  let value=''
  const task=new Task({mode:'task',targets:{test:{
    observe:async()=>({text:value,version:value,items:[{label:'正文',kind:'fill',lowRisk:true}]}),
    act:async(_,text)=>{value=text}
  }}})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const timer=setTimeout(()=>task.stop(),25000)
  try{
    const result=await runPi(task,{key:'isolated-demo',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',
      model:'fixture',prompt:'填写测试'})
    assert.equal(result.calls,2)
    assert.equal(result.answer,'已核实')
    assert.equal(value,'示例')
    assert.equal(sent.length,3)
    assert.ok(headers.every(h=>h==='Bearer isolated-demo'))
    assert.match(sent[2].messages.at(-1).content,/示例/)
    for(const body of sent)assert.deepEqual(body.tools.map(t=>t.function.name),['computer_use'])
  }finally{clearTimeout(timer);server.close();server.closeAllConnections()}
})
