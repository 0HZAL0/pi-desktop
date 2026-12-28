// Local Electron exercise. Inject a planner failure after the server has committed.
// No provider, external website, existing user profile or OS input is involved.
const {app,BrowserWindow}=require('electron')
const http=require('node:http'),path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const {randomUUID}=require('node:crypto')
const assert=require('node:assert/strict')
require('../desktop/browser/startup.cjs')
if(!process.argv.includes('--scratch'))throw Error('Requires --scratch')
const count=Number(process.argv.find(a=>a.startsWith('--count='))?.slice(8)??100)
if(!Number.isInteger(count)||count<2||count%2||count>1000)throw Error('Expected even count 2–1000')
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pi-recovery-')))
const commits=new Map()
const faults=['HTTP 429','HTTP 503','ECONNRESET','connect timeout','response timeout','invalid JSON']
const server=http.createServer((req,res)=>{
  res.setHeader('content-type','text/html;charset=utf-8')
  res.setHeader('Cache-Control','no-store')
  if(req.method==='POST'){
    commits.set(req.url,(commits.get(req.url)||0)+1)
    return res.end('完成 '+req.url.slice(1))
  }
  res.end(`<!doctype html><button onclick="fetch(location.pathname,{method:'POST'}).then(r=>r.text()).then(s=>this.textContent=s)">登记</button>`)
})
app.whenReady().then(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const url='http://127.0.0.1:'+server.address().port
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true}})
  await win.loadURL('about:blank')
  const h=require('../desktop/browser/host.cjs').host(win)
  for(const type of ['read','private','write'])await h.ui({op:'access',cmd:'rule',url,type,value:'allow'},'test',2)
  async function run(i){
    const owner=randomUUID(),key=randomUUID().slice(0,8),mode=i%2?2:0
    const fault=faults[Math.floor(i/2)%faults.length]
    let plans=0
    const plan=async msg=>{
      const state=JSON.parse(JSON.parse(msg).untrusted)
      if(++plans===1)return JSON.stringify({action:'click',ref:state.elements.find(e=>e.label==='登记').ref,until:'text',text:'完成'})
      assert.ok(state.text.includes('完成 '+key))
      if(plans===2){
        if(fault==='invalid JSON')return '{'
        throw Error(fault)
      }
      return JSON.stringify({summary:'完成 '+key})
    }
    const call=async a=>JSON.parse((await h.request(a,{owner,mode,run:owner,call:randomUUID(),valid:()=>true,snapshot:()=>({model:'local-fixture',plan})})).text)
    try{
      const task=await call({action:'agent',url:url+'/'+key,text:'仅登记一次并验证回执',identity:'private'})
      const [r]=(await call({action:'wait_tasks',refs:[task.id],timeout:20000})).tasks
      const hits=commits.get('/'+key),steps=r.evidence.map(e=>e.action)
      const passed=r.status==='已完成'&&r.summary==='完成 '+key&&plans===3&&hits===1&&steps.join(',')==='open,click,observe'
      console.log(JSON.stringify({i,mode,fault,plans,hits,steps,status:r.status,passed}))
      assert.ok(passed)
    }finally{h.end(owner);h.forget(owner)}
  }
  for(let i=0;i<count;i+=2)await Promise.all([run(i),run(i+1)])
  assert.equal(commits.size,count)
  assert.ok([...commits.values()].every(n=>n===1))
  console.log(JSON.stringify({completed:count,commits:commits.size,duplicates:0}))
  app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
