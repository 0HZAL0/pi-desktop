// Disposable Edge profiles. Supply all fixture content locally, without network access.
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const path=require('node:path')
const {chromium}=require('../plugins/computer-use/node_modules/playwright-core')
const {session}=require('../desktop/cu/web.cjs')
if(!process.argv.includes('--scratch'))throw Error('Requires --scratch')
const url='https://cu-fixture.invalid/'
const html='<title>CU order</title><label>Order<input id="order"></label>'+
  '<select id="size"><option>Small</option><option>Large</option></select>'+
  '<button onclick="document.querySelector(\'output\').textContent=document.querySelector(\'input\').value+\' \'+document.querySelector(\'select\').value">Apply</button><output></output>'
async function main(){
  const isolated={async launch(options){
    const browser=await chromium.launch({...options,headless:true})
    return {close:()=>browser.close(),async newContext(config){
      const context=await browser.newContext({...config,offline:true})
      context.on('page',page=>page.route('**/*',route=>{
        const target=route.request().url()
        if(![url,url+'other'].includes(target))return route.abort()
        return route.fulfill({contentType:'text/html',body:target===url?html:'<title>Other</title>Second tab'})
      }))
      return context
    }}
  }}
  const task=session(isolated,()=>{})
  async function run(action,args={}){
    const result=await task.run({action,...args})
    assert.ok(!result.error,action+' '+result.error)
    return result
  }
  const ref=(page,action)=>page.items.find(item=>item.actions.includes(action))?.ref
  try{
    const first=await run('web_open',{url})
    const original=ref(first,'web_fill')
    const filled=await run('web_fill',{ref:original,text:'ORD-730'})
    const chosen=await run('web_select',{ref:ref(filled,'web_select'),text:'Large'})
    const saved=await run('web_click',{ref:ref(chosen,'web_click')})
    assert.match(saved.text,/ORD-730 Large/)
    assert.equal((await task.run({action:'web_fill',ref:original,text:'unexpected'})).dispatched,false)
    await run('web_open',{url:url+'other'})
    assert.equal((await run('web_tabs')).tabs.length,2)
    const back=await run('web_switch',{ref:first.tab})
    assert.match(back.text,/ORD-730 Large/)
    assert.ok((await run('web_screenshot')).image)
    console.log('PASS isolated Edge DOM fill/select/click, stale reference, tab switching and screenshot')
  }finally{await task.close()}
}
// Create the pages with Playwright, then use only the Windows worker to read
// and switch the foreground tabs. Never select an existing user browser.
async function nativeTabs(){
  const {startWorker}=require('../desktop/cu/host.cjs')
  const {env}=require('./cu-office-real.cjs')
  const server=await chromium.launchServer({channel:'msedge',headless:false,chromiumSandbox:true,
    host:'127.0.0.1',args:['--force-renderer-accessibility'],env})
  let browser,worker
  try{
    browser=await chromium.connect(server.wsEndpoint())
    const context=await browser.newContext({offline:true})
    const marker='CU-'+randomUUID().slice(0,8)
    for(const name of ['Alpha','Beta']){
      const page=await context.newPage()
      await page.setContent('<title>'+marker+' '+name+'</title><button>Check '+name+'</button>')
      await page.bringToFront()
    }
    const stop=new AbortController()
    const signal=AbortSignal.any([stop.signal,AbortSignal.timeout(60000)])
    worker=await startWorker({dir:path.resolve('plugins/computer-use'),execPath:process.execPath,
      scenario:{live:true,full:true,admin:'off'},mode:'confirm',signal,
      onPause:(active,reason)=>{if(active)stop.abort(Error(reason))}})
    const run=(action,params={})=>worker.run({target:'window',action,...params})
    let row
    for(let i=0;i<30&&!row;i++){
      await delay(200,undefined,{signal})
      row=(await run('list')).find(w=>w.pid===server.process().pid&&w.title.includes(marker+' Beta'))
    }
    assert.ok(row,'missing isolated Edge window')
    await run('bind',{index:row.index})
    const tabs=await run('tabs')
    const alpha=tabs.items.find(item=>item.name.includes(marker+' Alpha'))
    assert.ok(alpha?.ref,tabs.error||tabs.hint)
    const selected=await run('tab_switch',{ref:alpha.ref})
    assert.ok(selected.activeTitle.includes(marker+' Alpha'),selected.error||selected.activeTitle)
    const view=await run('page')
    assert.ok(view.items.some(item=>item.name==='Check Alpha'),view.error||'missing selected page button')
    assert.ok(!view.items.some(item=>item.name==='Check Beta'))
    const beta=(await run('tabs')).items.find(item=>item.name.includes(marker+' Beta'))
    assert.ok(beta?.ref)
    await run('tab_switch',{ref:beta.ref})
    const returned=await run('page')
    assert.ok(returned.items.some(item=>item.name==='Check Beta'),returned.error||'missing second page button')
    assert.ok(!returned.items.some(item=>item.name==='Check Alpha'))
    console.log('PASS native Edge tab enumeration, switching, title and active page readback')
  }finally{
    await worker?.close()
    await browser?.close().catch(()=>{})
    await server.close()
  }
}
main().then(()=>process.argv.includes('--native')&&nativeTabs()).catch(e=>{console.error(e);process.exitCode=1})
