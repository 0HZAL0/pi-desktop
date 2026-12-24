const {test}=require('node:test')
const assert=require('node:assert/strict')
const {withRecovery}=require('./cu/recover.cjs')
const url='https://fixture.invalid/v1/chat/completions'
const tool={type:'function',function:{name:'computer_use'}}
const data={tools:[tool],messages:[{role:'assistant',tool_calls:[{...tool,id:'call'}]},
  {role:'tool',tool_call_id:'call',content:'Applied'}]}
const request={method:'POST',body:JSON.stringify(data)}
test('截图工具结果后的响应中断只补发模型请求，保留原图',async()=>{
  const messages=[...data.messages,{role:'user',content:[{type:'text',text:'Attached image(s) from tool result:'},
    {type:'image_url',image_url:{url:'data:image/png;base64,AAAA'}}]}]
  const body=JSON.stringify({...data,messages}),calls=[]
  const send=wrap(async(_,init)=>{
    calls.push(init.body)
    return sse(calls.length===1?'data: {"partial":true}\n\n':done)
  })
  assert.equal(await (await send(url,{...request,body})).text(),done)
  assert.deepEqual(calls,[body,body])
})
const sse=text=>new Response(text,{headers:{'content-type':'text/event-stream'}})
const done='data: {"choices":[{"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
function wrap(send,notify=()=>{},run={computer:true}){
  return withRecovery(send,()=>run,notify,{timeout:40,pause:1})
}
test('CU only retries the same request on interrupted stream and gateway timeouts',async()=>{
  for(const failed of [()=>sse('data: {"partial":true}\n\n'),()=>new Response('',{status:504}),
    ()=>new Response(new ReadableStream({start(c){c.enqueue(Buffer.from('data: '))}}),{headers:{'content-type':'text/event-stream'}})]){
    const calls=[]
    let notifications=0
    const fetch=wrap(async(_,init)=>{
      calls.push(init.body)
      return calls.length===1?failed():sse(done)
    },()=>notifications++)
    const hold=setTimeout(()=>{},300)
    try{
      assert.equal(await (await fetch(url,request)).text(),done)
      assert.deepEqual(calls,[request.body,request.body])
      assert.equal(notifications,1)
    }finally{clearTimeout(hold)}
  }
})
test('CU retry is bounded and cannot continue after cancellation',async()=>{
  let count=0
  const send=async()=>{count++;return new Response('',{status:504})}
  const c=new AbortController()
  await assert.rejects(wrap(send,()=>c.abort())(url,{...request,signal:c.signal}),/abort/i)
  assert.equal(count,1)
  assert.equal((await wrap(send)(url,request)).status,504)
  assert.equal(count,3)
  await wrap(send,undefined,{computer:true,automated:true})(url,request)
  await wrap(send)(url,{...request,body:'{}'})
  assert.equal(count,5)
})
test('CU keeps a complete reply even if the gateway hangs after the DONE event',async()=>{
  let closed=false
  const stream=new ReadableStream({start(c){c.enqueue(Buffer.from(done))},cancel(){closed=true}})
  const response=await wrap(async()=>sse(stream))(url,request)
  assert.equal(await response.text(),done)
  assert.equal(closed,true)
})
