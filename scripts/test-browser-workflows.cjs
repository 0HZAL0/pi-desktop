// Run explicitly with Electron. No remote site, account or model is required.
const {app,BrowserWindow}=require('electron')
const http=require('node:http'),path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
if(!process.argv.includes('--scratch'))throw Error('仅允许使用 --scratch 临时配置')
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pi-browser-workflows-')))
let submits=0
const server=http.createServer((req,res)=>{
  if(req.url==='/result'){
    submits++;res.setHeader('content-type','application/json');return res.end('{"ok":true}')
  }
  res.setHeader('content-type','text/html;charset=utf-8')
  res.end('<title>Pi 浏览器验证</title><button onclick="fetch(\'/result\').then(()=>this.textContent=\'完成\')">执行</button><input type="checkbox"><div style="width:700px">宽度样本</div>')
})
app.whenReady().then(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const url='http://127.0.0.1:'+server.address().port
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true}})
  await win.loadURL('about:blank')
  const host=require('../desktop/browser/host.cjs').host(win)
  for(const type of ['private','write','debug','simulate'])await host.ui({op:'access',cmd:'rule',url,type,value:'allow'},'test',2)
  const call=async(action,options={},owner='test')=>JSON.parse((await host.request({action,...options},{owner,mode:2,run:'test',call:randomUUID(),valid:()=>true})).text)
  const {tab,elements}=await call('open',{url})
  await assert.rejects(call('observe',{tab},'other'))
  const ref=elements.find(e=>e.label==='执行').ref
  await call('click',{tab,ref})
  await call('wait',{tab,until:'response',text:'/result',status:200})
  assert.equal(submits,1)
  await call('replay',{tab,index:1})
  assert.equal(submits,1)
  const matrix=await call('responsive',{tab,devices:['phone','laptop']})
  assert.equal(matrix.devices.length,2)
  const snapshot=()=>({model:'fixture',vision:'fixture',plan:async()=>JSON.stringify({summary:'完成'})})
  const ctx={owner:'test',mode:2,snapshot,valid:()=>true,call:randomUUID(),run:'test'}
  await host.request({action:'agent',url,text:'获取标题'},ctx)
  const result=await call('wait_tasks',{timeout:15000})
  assert.equal(result.tasks[0].status,'已完成')
  assert.equal(submits,1)
  win.destroy()
  console.log('浏览器隔离、等待、回放、设备验证与独立任务检查通过')
}).then(()=>{server.close();app.exit(0)},e=>{console.error(e);server.close();app.exit(1)})
