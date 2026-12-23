// Validate the self-contained comparison with a hidden local Chromium window.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {app,BrowserWindow}=require('electron')
const root=fs.mkdtempSync(path.resolve('dist','report-check-'))
app.setPath('userData',root)
const preview=process.argv.includes('--preview')
const source=preview?'dist/context-real/release-preview':'docs/context-release-h-report'
const {groups}=JSON.parse(fs.readFileSync(preview?source+'.json':'docs/context-release-h-data.json'))
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true}})
 const errors=[]
 win.webContents.on('console-message',details=>{if(details.level==='error')errors.push(details.message)})
 await win.loadFile(path.resolve(source+'.html'))
 for(const width of [390,1200]){
   win.setContentSize(width,800)
   const rows=await win.webContents.executeJavaScript('('+function(){
     const states=[]
     for(const button of document.querySelectorAll('nav button')){
       button.click()
       for(const option of document.querySelectorAll('select option')){
         const select=option.parentElement
         select.value=option.value
         select.dispatchEvent(new Event('change'))
         const count=q=>document.querySelectorAll(q).length
         states.push({key:button.dataset.key,metric:option.value,chart:count('#chart svg title'),
           summary:count('#cards article'),checks:count('#checks tbody tr'),ledger:count('#ledger tbody tr'),
           details:count('#detail tbody tr'),invalid:/NaN|Infinity|undefined/.test(document.body.innerHTML.split('<script>')[0]),
           overflow:document.documentElement.scrollWidth>innerWidth+1})
       }
     }
     return states
   }.toString()+')()')
   assert.equal(rows.length,32)
   const rounds=groups.pi.rounds.length,samples=groups.pi.rounds.filter(r=>r.check).length
   for(const r of rows){
     const n=r.key==='all'?6:2
     assert.equal(r.summary,4)
     assert.equal(r.chart,2*(['answer','code'].includes(r.metric)?samples:rounds))
     assert.equal(r.checks,samples*n)
     assert.equal(r.ledger,rounds*2)
     assert.equal(r.details,(rounds+samples)*n)
     assert.ok(!r.invalid&&!r.overflow,JSON.stringify(r))
   }
   assert.deepEqual(errors,[])
   console.log('PASS',width,rows.length,'views',rounds,'rounds',samples,'audits')
 }
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
