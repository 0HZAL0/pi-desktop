// Opt-in installed-worker check. Only a new, private workbook can be selected.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {fixture} from '../prototypes/freefall/opened-fixture.mjs'
import {setTimeout as wait} from 'node:timers/promises'
import {EventEmitter} from 'node:events'
import {launch,environment} from '../prototypes/freefall/runtime.mjs'
import market from '../desktop/plugin-market.cjs'
import source from '../desktop/plugin-source.cjs'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const children=require('node:child_process')
const fork=children.fork
let checked=false
children.fork=(file,args,opts)=>{
  for(const key of ['PI_DESKTOP_KEY','CUSTOM_LLM_API_KEY','CUSTOM_LLM_ENDPOINT','NODE_OPTIONS','ELECTRON_RUN_AS_NODE']){
    assert.ok(!Object.hasOwn(opts.env,key))
  }
  checked=true
  return fork(file,args,opts)
}
const host=require('../desktop/freefall.cjs')
children.fork=fork

if(!process.argv.includes('--scratch'))throw Error('需要 --scratch')
const live=process.argv.includes('--live')
const app=fileURLToPath(new URL('../',import.meta.url))
const root=fs.mkdtempSync(path.join(os.tmpdir(),'pi-freefall-installed-'))
const version=JSON.parse(fs.readFileSync(path.join(app,'package.json'))).version
const execPath=path.join(app,'node_modules/node-win-x64/bin/node.exe')
const store=market.createMarket({root,source:source(app,true),version,execPath,approve:async()=>true})
async function checkWindows(){
  const kinds=process.argv.includes('--browsers')?['edge','chrome']:['excelRow','excelGrid','excelChange','notepad','edge','chrome']
  for(const kind of kinds){
    const guard=new AbortController()
    const {signal}=guard
    const target=await fixture(kind,signal,e=>guard.abort(e))
    const win=new EventEmitter()
    win.webContents=new EventEmitter()
    const ctx={chat:{id:'scratch'},mode:0,writable:true,model:{id:'deepseek-v4.1-flash'}}
    const value=kind==='excelGrid'?'北京|25;杭州|28':kind.startsWith('excel')?'北京|0012|50.10':'中文测试 '+kind+' 0123'
    let selected,field,usage=0
    const api=host.createFreefall({win,store:()=>store,execPath,context:()=>!signal.aborted&&ctx,
      begin:()=>new AbortController(),finish:()=>{},record:(_,model,u)=>{assert.equal(model,ctx.model.id);usage+=u.totalTokens},
      confirm:async({detail})=>!signal.aborted&&detail.startsWith(selected.label+'\n')&&detail.endsWith(value)&&
        (!field||detail.includes(' · '+field+'\n')),indicator:async()=>()=>{}})
    try{
      assert.ok(Number.isInteger(target.pid)&&target.pid>0)
      const appKind=kind.startsWith('excel')?'excel':kind
      // Edge can rename its new profile during startup. Allow a slow test page to load before binding.
      const browser=['edge','chrome'].includes(kind)
      if(browser)await wait(7000,null,{signal})
      let previous,seen=false
      const deadline=Date.now()+(browser?90000:20000)
      while(!selected&&Date.now()<deadline){
        await wait(750,null,{signal})
        const {list}=await api.open()
        const own=list.filter(item=>item.kind===appKind&&item.label.split(' · PID ').at(-1).startsWith(target.pid+' · '))
        seen||=own.length>0
        const matches=own.filter(item=>target.name?item.label.includes(target.name):appKind==='excel'||/Web form/i.test(item.label))
        if(matches.length===1&&previous===matches[0].label)selected=matches[0]
        else{
          previous=matches.length===1?matches[0].label:undefined
          await api.stop()
        }
      }
      assert.ok(selected,kind+(seen?' 专用窗口标题未稳定或未匹配':' 专用窗口未就绪'))
      const {id}=selected
      const info=await api.bind(id)
      if(info.browser){
        field='Text input'
        assert.equal(info.fields.filter(f=>f===field).length,1)
        assert.ok(!info.fields.some(f=>/password/i.test(f)))
      }
      const index=field?info.fields.indexOf(field):0
      const chat=()=>api.take(api.arm({id,index}).token).apply(value)
      if(kind==='excelChange'){
        await target.shrink()
        await assert.rejects(chat(),/changed Excel selection/)
        assert.equal(await target.read(),'')
      }else{
        const result=await (live?api.run({id,index,action:'background',text:value}):chat())
        assert.match(result,/已填写并回读核实/)
        if(live)assert.ok(usage>0)
        if(target.read)assert.equal(await target.read(),value)
      }
      console.log('PASS installed',kind,usage?'DeepSeek tokens '+usage:'local')
    }finally{
      await api.stop()
      await target.close()
    }
  }
}
let sheet,job,usage=0,api
try{
  const {items}=await store.refresh()
  assert.ok(items.some(i=>i.id==='freefall'))
  const act=(op,id='freefall')=>store.act(id,op)
  await act('install')
  await act('enable')
  const dir=await store.open('freefall')
  assert.ok(!fs.existsSync(path.join(root,'plugins','computer-use')))
  if(!process.argv.includes('--browsers')){
    sheet=launch(path.join(environment.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile','-NonInteractive','-File',path.join(app,'prototypes/freefall/sheet.ps1')],()=>job?.abort())
    const {pid}=await sheet.call()
    const value='FreeFall 0012'
    if(live){
      const win=new EventEmitter()
      win.webContents=new EventEmitter()
      const chat={id:'scratch'}
      api=host.createFreefall({win,store:()=>store,execPath,context:()=>({chat,mode:0,writable:true}),
        begin:()=>job=new AbortController(),finish:()=>{},record:(_,model,u)=>{assert.equal(model,'deepseek-v4.1-flash');usage+=u.totalTokens},
        confirm:async({detail})=>detail.includes('PID '+pid+' ·')&&detail.includes('$A$1')&&detail.endsWith(value),
        indicator:async()=>()=>{}})
      const {list}=await api.open()
      const {id}=list.find(i=>i.kind==='excel'&&i.label.includes('PID '+pid+' ·'))
      const bound=await api.bind(id)
      assert.equal(bound.kind,'excel')
      assert.match(await api.run({id,index:0,action:'background',text:value}),/已填写并回读核实/)
      assert.ok(usage>0)
    }else{
      job=new AbortController()
      const io=host.connect(dir,execPath,job)
      try{
        const list=await io.call({op:'list'})
        const {id}=list.find(i=>i.kind==='excel'&&i.label.includes('PID '+pid+' ·'))
        const info=await io.call({op:'bind',id})
        assert.equal(info.label.endsWith('$A$1'),true)
        const select={op:'select',id,index:0,action:'background',text:value}
        const {target}=await io.call(select)
        const {state}=await io.call({op:'step',input:{target,action:'observe'}})
        const step={op:'step',input:{target,action:'fill',text:value,ref:state.items[0].ref}}
        assert.equal((await io.call(step)).verified,true)
        await assert.rejects(io.call(step))
        await assert.rejects(io.call(select))
      }finally{job.abort();await io.exited}
    }
    assert.equal((await sheet.call({op:'read'})).values[0],value)
    await sheet.close();sheet=null
    console.log('PASS installed FreeFall Excel readback',live?'DeepSeek tokens '+usage:'offline')
  }
  if(process.argv.includes('--windows')||process.argv.includes('--browsers')){
    await checkWindows()
  }
  assert.ok(checked)
  if(items.some(i=>i.id==='computer-use')){
    await act('install','computer-use')
    await act('enable','computer-use')
    await act('uninstall')
    await store.open('computer-use')
    console.log('PASS CU survives FreeFall removal')
  }
}finally{
  await api?.stop()
  job?.abort()
  await sheet?.close()
  fs.rmSync(root,{recursive:true,force:true,maxRetries:4})
}
