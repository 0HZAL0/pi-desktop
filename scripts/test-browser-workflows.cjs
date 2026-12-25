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
  if(req.url==='/upload')return res.end('<title>授权测试</title><input type="file">')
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
  const file=path.join(app.getPath('userData'),'attachment.txt')
  fs.writeFileSync(file,'sample')
  host.attach('test',[file])
  const preset=value=>host.ui({op:'access',cmd:'preset',value},'test',2)
  await preset('read')
  await assert.rejects(call('click',{tab,ref}),/仅浏览/)
  await preset('full')
  await host.ui({op:'access',cmd:'remove',key:url+' write'},'test',2)
  const clickPlan=async message=>{
    const page=JSON.parse(JSON.parse(message).untrusted)
    const button=page.elements.find(e=>e.label==='执行')
    return JSON.stringify(button?{action:'click',ref:button.ref,until:'text',text:'完成'}:{summary:'完成'})
  }
  const auto=await host.request({action:'agent',url,text:'点击执行'},{...ctx,call:randomUUID(),
    snapshot:()=>({...snapshot(),plan:clickPlan})})
  const finished=await call('wait_tasks',{refs:[JSON.parse(auto.text).id],timeout:10000})
  assert.equal(finished.tasks[0].status,'已完成')
  assert.equal(submits,2)
  console.log('PASS full access agent click without a pending write grant')
  await preset('ask')
  const uploadPlan=async message=>{
    const state=JSON.parse(JSON.parse(message).untrusted)
    if(state.selected===1)return JSON.stringify({summary:'文件已选定'})
    return JSON.stringify({action:'attach_files',ref:state.elements.find(x=>x.type==='file').ref,refs:[state.files[0].ref]})
  }
  const startUpload=async()=>{
    const result=await host.request({action:'agent',url:url+'/upload',text:'选择附件'},
      {...ctx,call:randomUUID(),snapshot:()=>({...snapshot(),plan:uploadPlan})})
    return JSON.parse(result.text).id
  }
  const progress=async id=>(await call('wait_tasks',{refs:[id],timeout:10000})).tasks[0]
  const approve=ref=>host.ui({op:'job',cmd:'approve',ref,scope:'once'},'test',2)
  const id=await startUpload()
  assert.equal((await progress(id)).permission?.type,'write')
  await approve(id)
  assert.equal((await progress(id)).permission?.type,'upload')
  await approve(id)
  assert.equal((await progress(id)).status,'已完成')
  const other=await startUpload()
  assert.equal((await progress(other)).permission?.type,'write')
  await call('stop_task',{ref:other})
  assert.equal((await progress(other)).status,'已取消')
  win.destroy()
  console.log('浏览器隔离、等待、回放、设备验证与独立任务检查通过')
}).then(()=>{server.close();app.exit(0)},e=>{console.error(e);server.close();app.exit(1)})
