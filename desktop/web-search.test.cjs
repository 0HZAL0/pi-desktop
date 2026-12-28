const test=require('node:test'),assert=require('node:assert/strict')
const {plan,search}=require('./web-search.cjs')
const rss='<rss><channel><item><title>Hello</title><link>https://example.org/?utm_source=one</link><description>first</description></item></channel></rss>'
const custom='https://example.com/search'
const second=JSON.stringify({results:[{title:'Hi',url:'https://example.org/',content:'second'}]})
test('mode policy and explicit overrides never escape a restricted answer',()=>{
  const p={webPolicy:'manual'}
  assert.equal(plan(p,null,'请上网搜索',false),null)
  assert.ok(plan(p,'search','查资料',false))
  assert.equal(plan(p,'compare','请不要联网搜索',false),null)
  p.webPolicy='off'
  assert.equal(plan(p,'compare','查资料',false),null)
  p.webPolicy='explicit'
  assert.ok(plan(p,null,'请上网搜索',false).required)
  assert.equal(plan(p,null,'不要联网搜索',false),null)
  p.webPolicy='smart'
  assert.equal(plan(p,'skip','请上网搜索',false),null)
  assert.equal(plan(p,'compare','请上网搜索',true),null)
  assert.ok(plan(p,null,'天气',false))
})
test('only approved sources get keywords; equivalent URLs retain differing excerpts',async()=>{
  const calls=[],grants=[]
  const opts={custom,check:()=>true,confirm:(url,op,q)=>{grants.push([url,op,q]);return true},
    request:u=>{calls.push(u);return {text:u.host==='example.com'?second:rss}}}
  const t=await search({primary:'bing',compare:true},'天气',opts)
  assert.match(t,/Bing · first/)
  assert.match(t,/SearXNG · second/)
  assert.equal(t.match(/https:/g).length,1)
  assert.equal(grants.length,2)
  assert.deepEqual(calls.map(u=>u.searchParams.get('q')),['天气','天气'])
  await assert.rejects(search({primary:'bing',fallback:true},'天气',{...opts,confirm:()=>false}),/授权/)
  assert.equal(calls.length,2)
})
test('no unapproved failover after error, denial, or settings changes',async()=>{
  let calls=0
  const opts={custom,check:()=>true,confirm:()=>true,request:u=>{
    calls++
    if(u.host!=='example.com')throw Error('offline')
    return {text:second}
  }}
  await assert.rejects(search({primary:'bing'},'查询',opts))
  assert.equal(calls,1)
  assert.match(await search({primary:'bing',fallback:true},'查询',opts),/second/)
  assert.equal(calls,3)
  await assert.rejects(search({primary:'bing',fallback:true},'查询',{...opts,check:()=>calls<4}))
  assert.equal(calls,4)
  await assert.rejects(search(null,'查询',opts),/未启用/)
  assert.match(await search({primary:'custom',fallback:true},'查询',{...opts,custom:'bad',request:()=>({text:rss})}),/Bing/)
})
