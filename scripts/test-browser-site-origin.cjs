// Electron, two permitted loopback sites, no model or external network.
const {app,BrowserWindow}=require('electron')
const assert=require('node:assert/strict')
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {checkLocalTarget}=require('../desktop/browser/tool.cjs')
if(!process.argv.includes('--scratch'))throw Error('仅允许使用 --scratch 临时配置')
require('../desktop/browser/startup.cjs')
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pi-browser-site-')))
app.setPath('downloads',app.getPath('userData'))
const hits=[]
const other=http.createServer((req,res)=>{
  hits.push(req.url)
  res.end('<title>Other</title>outside')
})
const listen=async server=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  return 'http://127.0.0.1:'+server.address().port
}
app.whenReady().then(async()=>{
  const outside=await listen(other)
  const site=await listen(http.createServer((req,res)=>{
    if(req.url==='/redirect')return res.writeHead(302,{location:outside+'/blocked-redirect'}).end()
    if(req.url==='/local')return res.writeHead(302,{location:'/ok'}).end()
    res.setHeader('content-type','text/html;charset=utf-8')
    res.end(`<title>Inside</title><button onclick="window.open('${outside}/blocked-popup')">外站</button>
      <button onclick="window.open('/ok')">本站</button>`)
  }))
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true}})
  await win.loadURL('about:blank')
  const host=require('../desktop/browser/host.cjs').host(win)
  for(const url of [site,outside])for(const type of ['private','read','write'])
    await host.ui({op:'access',cmd:'rule',url,type,value:'allow'},'test',2)
  const call=async(action,args={},run='limited')=>{
    const a={action,...args}
    const siteOrigin=checkLocalTarget(run==='limited'?'仅访问这个本地站点 '+site:'普通任务',a)
    const result=await host.request(a,{owner:'test',mode:2,run,siteOrigin,call:randomUUID(),valid:()=>true})
    return JSON.parse(result.text)
  }
  const prior=await call('open',{url:outside+'/prior'},'before')
  host.end('before')
  assert.ok(hits.includes('/prior'))
  const page=await call('open',{url:site+'/local'})
  assert.equal(page.title,'Inside')
  assert.deepEqual((await call('tabs')).tabs.map(t=>t.tab),[page.tab])
  const denied=/限定的本地站点/
  await assert.rejects(call('observe',{tab:prior.tab}),denied)
  await assert.rejects(call('new_tab',{tab:prior.tab,url:site}),denied)
  assert.match((await call('extract',{tabs:[prior.tab]})).pages[0].error,denied)
  const click=(p,label)=>call('click',{tab:page.tab,ref:p.elements.find(e=>e.label===label).ref,until:'popup',timeout:3000})
  const blocked=await click(page,'外站')
  assert.equal(blocked.newTabURL,undefined)
  await assert.rejects(call('popup',{tab:page.tab}),denied)
  await click(blocked,'本站')
  assert.equal((await call('popup',{tab:page.tab})).title,'Inside')
  await assert.rejects(call('open',{url:site+'/redirect'}),/ERR_BLOCKED_BY_CLIENT|ERR_FAILED|ERR_ABORTED|限定的本地站点/)
  assert.deepEqual(hits.filter(s=>s.startsWith('/blocked')),[])
  host.end('limited')
  const after=await call('navigate',{tab:page.tab,url:outside+'/after'},'after')
  assert.equal(after.title,'Other')
  assert.ok(hits.includes('/after'))
  console.log('PASS 直控限制覆盖已有标签、提取、新标签、弹窗和 302，同站和下一轮正常')
  win.destroy()
}).then(()=>app.exit(0),error=>{console.error(error);app.exit(1)})
