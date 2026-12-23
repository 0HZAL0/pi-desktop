const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {app,BrowserWindow}=require('electron')
app.setPath('userData',fs.mkdtempSync(path.resolve('dist','trial-report-')))
const preview=process.argv.includes('--preview')
const name=preview?'dist/context-real/trial-preview.html':'docs/context-trial-report.html'
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true}})
 const errors=[]
 win.webContents.on('console-message',details=>{if(details.level==='error')errors.push(details.message)})
 await win.loadFile(path.resolve(name))
 for(const width of [390,1200]){
   win.setContentSize(width,800)
   const result=await win.webContents.executeJavaScript('('+function(){
     const $=s=>document.querySelector(s)
     const ok=()=>document.documentElement.scrollWidth<=innerWidth+1&&
       $('#profiles table').rows.length===($('#model').value==='-1'?4:2)&&
       $('#audit table').rows.length===9&&$('#recall table').rows.length===3&&
       $('#jobs table').rows.length===3&&$('#cards').children.length===3&&
       $('#chart').querySelectorAll('polyline').length===2&&!/NaN|Infinity|undefined/.test(document.body.innerText)
     let count=0
     for(const item of $('#model').options)for(const group of $('#type').options)for(const flag of [false,true])for(const pressure of [false,true]){
       $('#pressure').checked=pressure
       $('#model').value=item.value
       $('#type').value=group.value
       $('#paired').checked=flag
       $('#paired').onchange()
       if(!ok())return {item:item.value,group:group.value,flag,width:document.documentElement.scrollWidth}
       count++
     }
     return count
   }.toString()+')()')
   assert.equal(result,48)
   console.log('PASS',width,result)
 }
 assert.deepEqual(errors,[])
 win.destroy()
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
