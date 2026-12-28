const test=require('node:test')
const assert=require('node:assert/strict')
const {attempt}=require('./summary-route.cjs')
const target={id:'summary'},primary={id:'chat'}
test('摘要明确拒绝重试一次，只切换至已授权的会话模型',async()=>{
  const calls=[]
  const result=await attempt({target,primary,delay:0,send(m){
    calls.push(m.id)
    if(m===target)return {stopReason:'error',errorMessage:'429 too many requests',content:[]}
    return {stopReason:'stop'}
  }})
  assert.deepEqual(calls,['summary','summary','chat'])
  assert.equal(result.model,primary)
  assert.match(result.routeReason,/会话模型/)
})
test('摘要计费状态不明、已输出、配额不足、容量不足、鉴权及用户取消均不重发',async()=>{
  for(const failure of [{status:401},{status:400},{status:429,message:'quota'},{code:'ECONNRESET'},
    {status:503,usage:{input:12}},{status:503,content:[{}]},{errorMessage:'timeout'}]){
    let n=0
    await attempt({target,primary,delay:0,send(){n++;return {...failure,stopReason:'error'}}})
    assert.equal(n,1)
  }
  let n=0
  const controller=new AbortController()
  await assert.rejects(attempt({target,primary,signal:controller.signal,send(){n++;controller.abort();return {status:503}}}),/abort/i)
  assert.equal(n,1)
})
test('连接明确未建立时只重试一次相同模型',async()=>{
  let n=0
  await assert.rejects(attempt({target,primary:target,delay:0,send(){n++;throw Object.assign(Error('拒绝'),{code:'ECONNREFUSED'})}}),/拒绝/)
  assert.equal(n,2)
})
