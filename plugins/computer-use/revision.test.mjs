import {documentGate} from './load-guard.mjs'
import {formatReply} from '../../desktop/cu/format.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {structuredLine} from './fields.mjs'
import {firstDocument} from './navigation.mjs'

test('字段保留原文，不用同名后项覆盖前项',()=>{
  const line='物料信息 供货商 恒丰 批次 65 库存 100'
  assert.equal(structuredLine(line),line+'\n可能的字段和值，请与原文核对\n供货商 = 恒丰\n批次 = 65\n库存 = 100')
  for(const s of ['产品 名称','地区 一区 地区 二区','单位 2 124 5'])assert.equal(structuredLine(s),s)
})
function trial(error,options={}){
  const stop=new AbortController()
  let calls=0
  const run=()=>firstDocument({go:async()=>{if(++calls<3)throw Error(error);return 'ok'},
    signal:stop.signal,url:'https://fixture.invalid/',withinScope:()=>true,canRetry:true,
    sleep:async()=>{},...options})
  return {run,stop,count:()=>calls}
}
test('仅在初次公开 GET 遭遇明确断连时限次重试',async()=>{
  const message='page.goto: net::ERR_CONNECTION_CLOSED'
  const stable=trial(message)
  assert.equal(await stable.run(),'ok')
  assert.equal(stable.count(),3)
  for(const item of [trial('提交超时'),trial('page.goto: net::ERR_ABORTED'),trial(message,{canRetry:false}),
    trial(message,{withinScope:()=>false})]){
    await assert.rejects(item.run())
    assert.equal(item.count(),1)
  }
})
test('等待期间停止后不会再导航',async()=>{
  const t=trial('page.goto: net::ERR_CONNECTION_RESET',{sleep:async()=>t.stop.abort()})
  await assert.rejects(t.run(),/abort/i)
  assert.equal(t.count(),1)
})
test('真实 Edge 的第二标签断连后首次加载有界恢复，不刷新第一页',{skip:process.platform!=='win32'},async()=>{
  const {chromium}=await import('playwright-core')
  const browser=await chromium.launch({channel:'msedge',env:Object.fromEntries(
    ['SystemRoot','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)']
      .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))})
  const first='https://fixture.invalid/first',second='https://fixture.invalid/second'
  try{
    const context=await browser.newContext()
    const gate=documentGate()
    const a=await context.newPage(),b=await context.newPage()
    let visits=0,attempts=0
    await context.route('**/*',route=>{
      if(!gate.allow(route.request()))return route.abort()
      const dest=route.request().url()
      if(dest===first)visits++
      if(dest===second&&++attempts<3)return route.abort('connectionclosed')
      return route.fulfill({contentType:'text/html; charset=utf-8',body:'<main>合成资料</main>'})
    })
    await gate.load(a,first)
    const res=await firstDocument({go:()=>gate.load(b,second),url:second,signal:AbortSignal.timeout(15000),
      canRetry:true,withinScope:()=>a.url()===first&&!b.isClosed()&&
        ['about:blank','chrome-error://chromewebdata/',second].includes(b.url())})
    assert.ok(res.ok())
    assert.equal(visits,1)
    assert.equal(attempts,3)
    assert.equal(await b.locator('main').innerText(),'合成资料')
  }finally{await browser.close()}
})
test('仅显式分隔符请求收紧分隔处的空白，不改值内部空格或引号数据',()=>{
  assert.equal(formatReply('ABC D | E F','用竖线分隔'),'ABC D|E F')
  assert.equal(formatReply('X | Y','这是什么命令'),'X | Y')
  assert.equal(formatReply('"X | Y"','用竖线分隔'),'"X | Y"')
  assert.equal(formatReply('X | Y','用竖线分隔，两边加空格'),'X | Y')
})
