import {test} from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {PNG} from 'pngjs'
import {runPi} from '../../desktop/cu/rpc.mjs'
import {readWithVision} from '../../desktop/cu/visual.mjs'
import {Task} from './session.mjs'

test('P04 两个真实 Pi RPC 连接回环服务，标记图仅进入视觉请求，任务目录清除',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pi-vision-test-'))
  for(const key of ['TMP','TEMP','TMPDIR']){
    const old=process.env[key]
    process.env[key]=root
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old})
  }
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:2}))
  const png=new PNG({width:18,height:18})
  for(let i=0;i<png.data.length;i+=4)png.data.writeUInt32BE(i===0?0xb12654ff:0xc8da32ff,i)
  const marker=PNG.sync.write(png).toString('base64')
  const calls=[]
  const server=http.createServer(async(req,res)=>{
    let data=''
    for await(const b of req)data+=b
    const body=JSON.parse(data),model=body.model
    const first=!calls.some(c=>c.model===model)
    calls.push(body)
    const action=model==='helper'?'image':'observe'
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'fixture',model,
      object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason}]})+'\n\n')
    if(first)chunk({role:'assistant',tool_calls:[{index:0,id:'test_'+model,type:'function',
      function:{name:'computer_use',arguments:JSON.stringify({target:'web',action})}}]})
    else chunk({role:'assistant',content:model==='helper'?'仅供转述的绿色标记':'已收到文字观察'})
    chunk({},first?'tool_calls':'stop')
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.closeAllConnections();server.close()})
  const endpoint={baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',key:'fixture'}
  const task=new Task({targets:{web:{image:async()=>({image:marker,text:'原始截图独有标记'})}}})
  const timer=setTimeout(()=>task.stop(),35000)
  try{
    const result=await readWithVision(task,{helper:{...endpoint,model:'helper',vision:true},
      primary:{...endpoint,model:'primary'},prompt:'读取色块'},runPi)
    assert.equal(result.answer,'已收到文字观察')
    assert.deepEqual(calls.map(c=>c.model),['helper','helper','primary','primary'])
    assert.deepEqual(calls.map(c=>JSON.stringify(c).includes(marker)),[false,true,false,false])
    assert.doesNotMatch(JSON.stringify(calls.slice(2)),/原始截图独有标记|data:image|image_url/)
    assert.match(JSON.stringify(calls[3].messages),/仅供转述的绿色标记/)
    assert.deepEqual(fs.readdirSync(root).filter(name=>name.startsWith('pi-cu-agent-')),[])
  }finally{clearTimeout(timer);task.stop()}
})
