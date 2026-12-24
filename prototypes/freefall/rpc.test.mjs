import test from 'node:test'
import http from 'node:http'
import assert from 'node:assert/strict'
import {runDesktopAgent} from '../../desktop/desktop-agent/rpc.mjs'
import {environment} from './runtime.mjs'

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
    assert.deepEqual(sent[0].tools.map(t=>t.function.name),['freefall'])
    assert.deepEqual(sent[0].tools[0].function.parameters.properties.target.enum,['web','excel'])
    for(const key of ['CUSTOM_LLM_API_KEY','CUSTOM_LLM_ENDPOINT','PI_DESKTOP_KEY','NODE_OPTIONS','ELECTRON_RUN_AS_NODE'])
      assert.ok(!Object.hasOwn(environment,key))
  }finally{server.close();server.closeAllConnections()}
})
