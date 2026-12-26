// Model-assisted checks use only new processes, synthetic data and known outputs.
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {randomUUID,createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {fixture} from '../prototypes/freefall/opened-fixture.mjs'
import {environment,launch} from '../prototypes/freefall/runtime.mjs'
import {document} from '../prototypes/freefall/document.mjs'
import format from '../desktop/plugin-format.cjs'
import market from '../desktop/plugin-market.cjs'
import currentInstall from './freefall-current-install.cjs'
import source from '../desktop/plugin-source.cjs'
import host from '../desktop/freefall.cjs'

const args=process.argv.slice(2)
if(!args.includes('--scratch')||!args.includes('--live'))throw Error('需要 --scratch --live')
const base=fileURLToPath(new URL('../',import.meta.url))
const version=JSON.parse(fs.readFileSync(path.join(base,'package.json'))).version
const execPath=path.join(base,'node_modules/node-win-x64/bin/node.exe')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'pi-ff-transfer-'))
const feed=source(base,true)
const pkg=format.parseCatalog(JSON.parse(fs.readFileSync(path.join(feed.local,'market.json'))),
  fs.readFileSync(path.join(feed.local,'dev-key.pem'))).items.find(i=>i.id==='freefall')
const model='deepseek-v4.1-flash'
const current=currentInstall(feed,[pkg])
const store=current||market.createMarket({root,source:feed,version,execPath,approve:async()=>true})
function hostBuild(){
  const hash=createHash('sha256')
  for(const name of ['desktop/freefall.cjs','desktop/freefall-transfer.cjs','desktop/desktop-agent/rpc.mjs',
    'desktop/desktop-agent/extension.mjs','scripts/test-freefall-transfer.mjs']){
    hash.update(name).update(fs.readFileSync(path.join(base,name)))
  }
  return hash.digest('hex')
}
const build=hostBuild()
const log=path.join(base,'dist/freefall-runs','transfer-'+randomUUID()+'.log')
fs.mkdirSync(path.dirname(log),{recursive:true})
console.log(log)
const note=['notepad','按原顺序把三个值用单个空格连接，保留前导零和两位小数','杭州 0012 50.10']
const row=['excelRow','把原始记录按编号、城市、金额顺序分三列','0012|杭州|50.10']
const cell=['excel','只填编号，保留前导零','0012']
const browser=['edge','只填城市名','杭州']
const scenarios={
  distribute:{outputs:[note,row]},
  triple:{outputs:[note,row,cell]},
  collect:{from:'notepad',outputs:[row]},
  ledger:{from:'notepad',outputs:[['excelGrid','第一行两列标题分别写城市、金额，第二行填入对应值，保留两位小数','城市|金额;杭州|50.10']]},
  mixed:{outputs:[note,browser]},
  price:{outputs:[['excel','只把这笔金额的整数部分填入','50']],fragment:'50.10'},
  decline:{outputs:[note,cell],decline:2},
  changed:{outputs:[cell],change:'source'},
  moved:{outputs:[row],change:'target'},
  occupied:{outputs:[['seeded',...row.slice(1)]],change:'occupied'},
  stop:{outputs:[note,cell],stop:2},
  web:{outputs:[browser]},
  chrome:{from:'notepad',outputs:[['chrome',...browser.slice(1)]]},
  excerpt:{from:'edge',outputs:[['excel','把摘录的第一行原样写入，保留大小写','Web form']]},
  extract:{from:'edge',outputs:[['excel','提取来源中的两词英文标题，保持原文大小写','Web form']]},
}
const names=args.filter(x=>!x.startsWith('--'))
async function spreadsheet(fail){
  const shell=launch(path.join(environment.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-File',path.join(base,'prototypes/freefall/sheet.ps1'),'-Triple','-SelectRange'],fail)
  try{
    const {pid}=await shell.call()
    await shell.call({op:'fill',values:['杭州','0012','50.10']})
    return {pid,close:shell.close,shrink:()=>shell.call({op:'shrink'}),read:async()=>(await shell.call({op:'read'})).values.join('|')}
  }catch(e){await shell.close();throw e}
}
async function trial(name,pack){
  const {from='seeded',outputs,decline,stop,change,fragment}=scenarios[name]
  const report={name,model,pack,sha256:pkg.sha256,build,passed:false,requests:0,tokens:0,verified:0,trace:[]}
  if(current)report.profile='current'
  const start=Date.now(),guard=new AbortController(),apps=[],win=new EventEmitter()
  win.webContents=new EventEmitter()
  const ctx={chat:{id:'scratch'},mode:0,writable:true,model:{id:model}}
  const fail=e=>guard.abort(e)
  let api,phase=0,match=true
  async function open(kind,origin=false){
    let target
    if(kind==='seeded')target=await spreadsheet(fail)
    else if(kind==='notepad'&&origin){
      const doc=await document({},guard.signal,fail)
      target={pid:doc.pid,close:doc.close,name:doc.name,read:async()=>(await doc.observe()).text}
      apps.push({...target,kind})
      await doc.act({kind:'fill'},note[2])
      return
    }else target=await fixture(kind,guard.signal,fail)
    apps.push({...target,kind:kind==='seeded'||kind.startsWith('excel')?'excel':kind})
  }
  try{
    await open(from,true)
    for(const [kind] of outputs)await open(kind)
    for(const app of apps)assert.ok(Number.isInteger(app.pid)&&app.pid>0)
    const web=apps.some(a=>['edge','chrome'].includes(a.kind))
    const confirm=async({detail})=>{
      const n=phase++
      if(n===0)return detail.startsWith(apps[0].choice.label+'\n')
      if(n===1)return detail.endsWith('\n'+excerpt)&&outputs.every(([,goal])=>detail.includes(goal))
      const i=n-2
      match&&=!!apps[i+1]&&detail.startsWith(apps[i+1].choice.label+'\n')&&detail.endsWith('\n'+outputs[i][2])
      if(!match||decline===i+1)return false
      if(stop===i+1){void api.stop();return true}
      if(change==='source')await apps[0].shrink()
      if(change==='target')await apps[1].shrink()
      return true
    }
    api=host.createFreefall({win,store:()=>store,execPath,context:()=>!guard.signal.aborted&&ctx,
      begin:()=>new AbortController(),finish:()=>{},record:(_,id,u)=>{assert.equal(id,model);report.requests++;report.tokens+=u.totalTokens},
      confirm,indicator:async()=>()=>{},progress:n=>report.verified=n,
      trace:({target,action,reason})=>report.trace.push([target,action,reason].filter(Boolean).join('.'))})
    if(web)await wait(7000)
    const deadline=Date.now()+(web?90000:15000)
    for(;;){
      const {list,transfer}=await api.open()
      assert.ok(transfer)
      for(const app of apps){
        const found=list.filter(i=>i.kind===app.kind&&i.label.split(' · PID ').at(-1).startsWith(app.pid+' · ')&&
          (app.name?i.label.includes(app.name):app.kind==='excel'||/Web form/i.test(i.label)))
        app.choice=found.length===1?found[0]:null
      }
      if(apps.every(a=>a.choice)){
        const browser=apps.find(a=>['edge','chrome'].includes(a.kind))
        if(!browser)break
        // A new browser profile can change title or briefly show a second
        // accessibility document. Wait before any data or write grant exists.
        if(browser.previous===browser.choice.label){
          try{
            const info=await api.bind(browser.choice.id)
            assert.equal(info.label,'https://www.selenium.dev')
            if(from==='edge'||info.fields.includes('Text input'))break
          }catch(e){
            if(!/No unique visible document|Window changed|Document changed/.test(e.message))throw e
          }
        }
        browser.previous=browser.choice.label
      }
      if(Date.now()>deadline)throw Error('专用窗口未匹配')
      await api.stop()
      await wait(750)
    }
    const origin=apps[0].choice.id
    const selected=await api.bind(origin)
    const preview=await api.stage({id:origin})
    let excerpt=preview.text.trim()
    if(from==='edge'){
      assert.equal(selected.label,'https://www.selenium.dev')
      assert.ok(excerpt.includes('Web form'))
      excerpt=excerpt.slice(0,Math.max(excerpt.indexOf('Web form')+8,100))
    }else assert.equal(excerpt,from==='notepad'?note[2]:'杭州 | 0012 | 50.10')
    if(fragment){assert.ok(excerpt.includes(fragment));excerpt=fragment}
    await assert.rejects(api.bind(origin))
    for(const [i,[,instruction]] of outputs.entries()){
      const id=apps[i+1].choice.id
      const info=await api.bind(id)
      if(info.browser)assert.equal(info.label,'https://www.selenium.dev')
      const index=info.browser?info.fields.indexOf('Text input'):0
      assert.ok(index>=0)
      assert.equal((await api.stage({id,index,instruction})).count,i+1)
    }
    await assert.rejects(api.transfer('not authorized'))
    const status=await api.transfer(excerpt)
    console.log(name,status,report.trace)
    const expected=change?0:decline||stop?1:outputs.length
    assert.equal(report.verified,expected)
    assert.ok(match&&report.requests>0&&phase===2+outputs.length)
    assert.ok(!status.includes('待核对'))
    if(change)assert.match(status,change==='occupied'?/非空|拒绝覆盖/:/变化/)
    for(const [i,dest] of apps.slice(1).entries()){
      if(dest.read)assert.equal(await dest.read(),i<expected?outputs[i][2]:change==='occupied'?'杭州|0012|50.10':outputs[i][0]==='excelRow'?'||':'')
    }
    if(apps[0].read)assert.equal(await apps[0].read(),from==='notepad'?note[2]:'杭州|0012|50.10')
    assert.equal(api.active,false)
    assert.equal(hostBuild(),build)
    report.passed=true
  }catch(e){
    console.error(name,e.stack?.split('\n').slice(0,6))
    report.reason=String(e.message).slice(0,100)
    process.exitCode=1
  }finally{
    await api?.stop()
    for(const app of apps.reverse())await app.close()
    report.elapsed=Date.now()-start
    fs.appendFileSync(log,JSON.stringify(report)+'\n')
    console.log(name,report.passed,report.tokens)
  }
  return report.passed
}
try{
  if(!current){
    await store.refresh()
    await store.act('freefall','install')
    await store.act('freefall','enable')
  }
  const pack=path.basename(await store.open('freefall'))
  for(const name of names.length?names:Object.keys(scenarios)){
    assert.ok(Object.hasOwn(scenarios,name))
    if(!await trial(name,pack))break
  }
}finally{fs.rmSync(root,{recursive:true,force:true,maxRetries:4})}
