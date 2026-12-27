const {app,BrowserWindow}=require('electron')
const http=require('node:http'),path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const {randomUUID}=require('node:crypto')
require('../desktop/browser/startup.cjs')
if(!process.argv.includes('--scratch'))throw Error('Requires --scratch')
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pi-input-')))
const seen=new Map()
const server=http.createServer((req,res)=>{
  if(req.url.startsWith('/event/')){
    seen.set(req.url,(seen.get(req.url)||0)+1)
    return res.end('received')
  }
  res.end(`<!doctype html><input placeholder="value"><button onclick="fetch('/event/'+location.pathname.slice(1)+'/'+(++n)+'/'+document.querySelector('input').value).then(r=>r.text()).then(s=>document.querySelector('p').textContent=s+n)">Confirm</button><p></p><script>let n=0</script>`)
})
app.whenReady().then(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const url='http://127.0.0.1:'+server.address().port
  const win=new BrowserWindow({show:false})
  await win.loadURL('about:blank')
  const h=require('../desktop/browser/host.cjs').host(win)
  const counts={clicks:0,forms:0,verified:0,written:0,errors:0}
  const total=Number(process.argv.find(a=>a.startsWith('--count='))?.slice(8)||1000)
  const concurrency=Number(process.argv.find(a=>a.startsWith('--workers='))?.slice(10)||5)
  const tabs=Number(process.argv.find(a=>a.startsWith('--tabs='))?.slice(7)||concurrency)
  if(!Number.isInteger(concurrency)||concurrency<1||concurrency>8||
    !Number.isInteger(tabs)||tabs<concurrency||tabs>20||
    !Number.isSafeInteger(total)||total<2*tabs||total%(2*tabs))throw Error('Use 1–8 workers, workers ≤ tabs ≤ 20, count divisible by twice the tab count')
  const hours=Number(process.argv.find(a=>a.startsWith('--hours='))?.slice(8)??0)
  if(!Number.isFinite(hours)||hours<0||hours>24||hours&&tabs!==concurrency)
    throw Error('Soak mode needs one worker per tab and at most 24 hours')
  const start=Date.now()
  let last=start,gaps=0
  if(hours){
    const sample=()=>{
      const now=Date.now()
      if(now-last>90000)gaps++
      last=now
      const memoryMB=Math.round(app.getAppMetrics().reduce((s,p)=>s+p.memory.workingSetSize,0)/1024)
      console.log(JSON.stringify({...counts,seconds:(now-start)/1000,gaps,memoryMB}))
    }
    sample()
    setInterval(sample,60000).unref()
  }
  for(const type of ['private','write','read'])await h.ui({op:'access',cmd:'rule',url,type,value:'allow'},'test',2)
  const pages=[]
  for(let index=0;index<tabs;index++){
    const owner='test'+index
    const call=async(action,options)=>JSON.parse((await h.request({action,...options},{owner,mode:2,run:owner,call:randomUUID(),valid:()=>true})).text)
    const {tab,elements}=await call('open',{url:url+'/'+index})
    const ref=elements.find(e=>e.label==='Confirm').ref
    pages.push({call,tab,elements,ref,index})
  }
  let next=0
  await Promise.all(Array.from({length:concurrency},async()=>{
    while(next<pages.length)await exercise(pages[next++])
  }))
  async function exercise({call,tab,elements,ref,index}){
    let text
    const iterations=total/tabs
    const interval=hours*3600000/iterations
    for(let i=1;i<=iterations;i++){
      if(hours){
        // No catch-up bursts after a suspended machine or a delayed action.
        await new Promise(resolve=>setTimeout(resolve,Math.max(1000,start+interval*i-Date.now())))
        if(gaps)throw Error('采样中断，需要重新开始连续运行')
      }
      if(i%2){
        text=randomUUID().slice(0,8)
        counts.forms++
        const result=await call('fill',{tab,ref:elements.find(e=>e.role==='input').ref,text})
        if(result.verification?.matched)counts.written++
      }
      counts.clicks++
      try{
        const r=await call('click',{tab,ref})
        if(r.verification?.received&&r.text.includes('received'+i)&&seen.get('/event/'+index+'/'+i+'/'+text)===1)counts.verified++
        else console.log('unverified',index,i,r.verification)
      }catch(e){counts.errors++;console.log(index,i,e.message);await call('observe',{tab})}
      if(!hours&&index===0&&i%10===0)console.log(JSON.stringify(counts))
    }
  }
  const duplicate=[...seen.values()].filter(x=>x>1).length
  const passed=!gaps&&!duplicate&&!counts.errors&&seen.size===total&&counts.verified===total&&counts.written===total/2
  console.log(JSON.stringify({...counts,duplicate,events:seen.size,hours,gaps,concurrency,tabs,seconds:(Date.now()-start)/1000,passed}))
  app.exit(passed?0:1)
}).catch(e=>{console.error(e);app.exit(1)})
