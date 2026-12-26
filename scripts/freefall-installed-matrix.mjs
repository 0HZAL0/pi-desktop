// Install from the local signed catalog into a fresh, isolated Pi profile.
// All model-facing observations and mutations are dispatched to installed workers.
// Fixture APIs only create and independently inspect disposable documents.
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import market from '../desktop/plugin-market.cjs'
import currentInstall from './freefall-current-install.cjs'
import source from '../desktop/plugin-source.cjs'
import format from '../desktop/plugin-format.cjs'
import host from '../desktop/freefall.cjs'
import cu from '../desktop/cu/host.cjs'
import {fixture} from '../prototypes/freefall/opened-fixture.mjs'
import {document} from '../prototypes/freefall/document.mjs'
import {native} from '../prototypes/freefall/runtime.mjs'
const idOf=engine=>engine==='computer_use'?'computer-use':'freefall'

export async function installMatrix(root,engines){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-installed-matrix-'))
  const close=()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
  try{
    const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'))).version
    const execPath=path.join(root,'node_modules/node-win-x64/bin/node.exe')
    const feed=source(root,true)
    const {items}=format.parseCatalog(JSON.parse(fs.readFileSync(path.join(feed.local,'market.json'))),
      fs.readFileSync(path.join(feed.local,'dev-key.pem')))
    const current=currentInstall(feed,items)
    const store=current||market.createMarket({root:dir,source:feed,version,execPath,approve:async()=>true})
    if(!current){
      const state=await store.refresh()
      if(state.error)throw Error(state.error)
    }
    const records={}
    for(const engine of engines){
      const id=idOf(engine)
      const item=items.find(i=>i.id===id)
      if(!current){
        await store.act(id,'install')
        if(store.enabled(id))throw Error('插件不应默认启用')
        await store.act(id,'enable')
      }
      const folder=await store.open(id)
      const worker=path.join(folder,'worker.mjs')
      if(!current&&!fs.realpathSync(worker).startsWith(fs.realpathSync(dir)+path.sep)||path.basename(folder)!==item.version)
        throw Error('需要独立安装目录')
      records[engine]={id,version:item.version,sha256:item.sha256,worker:format.hash(fs.readFileSync(worker)),...(current&&{profile:'current'})}
    }
    return {records,close,async launch(engine,scope,signal){
      const info=records[engine]
      const folder=await store.open(info.id)
      if(format.hash(fs.readFileSync(path.join(folder,'worker.mjs')))!==info.worker)throw Error('工作进程版本变化')
      if(engine==='computer_use'){
        const scenario=scope
        return cu.startWorker({scenario,mode:'task',dir:folder,signal,execPath,approve:async()=>false})
      }
      return installedTask(folder,execPath,scope,signal)
    }}
  }catch(e){close();throw e}
}

async function installedTask(dir,execPath,scope,external){
  external.throwIfAborted()
  const job=new AbortController(),{signal}=job
  const abort=e=>job.abort(e instanceof Error?e:external.reason)
  external.addEventListener('abort',abort,{once:true})
  const io=host.connect(dir,execPath,job)
  const targets=new Map()
  const kind=scope.editor?'wordpad':scope.excel?'excel':scope.electron?'code':scope.notepad?'notepad':null
  const doc=scope.excel?'excel':'editor'
  let app,choice,ref,attempted=false,verified=false,sourceText,uncertain=false
  async function close(){
    external.removeEventListener('abort',abort)
    job.abort()
    await io.exited
    await app?.close()
  }
  const page=input=>io.call({op:'page',input})
  try{
    if(scope.url){
      const {url,second,frameUrl}=scope
      const names=await io.call({op:'pages',scope:{url,second,frameUrl}})
      for(const name of names)targets.set(name,{})
    }
    if(kind){
      if(kind==='wordpad')app=await native({editor:true},signal,abort)
      else if(kind==='code')app=await document(scope,signal,abort)
      else app=await fixture(kind,signal,abort)
      if(kind==='wordpad')await wait(1600,null,{signal})
      if(!Number.isInteger(app.pid)||app.pid<=0)throw Error('专用文档标识无效')
      let previous
      for(let n=0;n<6&&!choice;n++){
        if(n)await wait(450,null,{signal})
        const list=await io.call({op:'list'})
        const matched=list.filter(x=>x.kind===kind&&x.label.split(' · PID ').at(-1).startsWith(app.pid+' · ')&&
          (!app.name||x.label.includes(app.name)))
        if(matched.length===1){
          if(kind==='notepad'&&previous!==matched[0].label){
            previous=matched[0].label
            continue
          }
          choice=matched[0]
          if(kind==='wordpad'){
            await io.call({op:'bind',id:choice.id})
            try{
              if(!(await io.call({op:'probe',id:choice.id})).empty)throw Error('目标非空')
            }catch(e){
              if(n===5||!e.message.includes('位置已变化'))throw e
              choice=null
            }
          }
        }
      }
      if(!choice)throw Error('未匹配专用窗口')
      const info=await io.call({op:'bind',id:choice.id})
      if(info.kind!==kind||kind==='excel'&&!info.label.endsWith('$A$1'))throw Error('绑定信息不匹配')
      targets.set(doc,{})
    }
    const read=async()=>app.read?app.read():(await app.observe()).text
    return {signal,targets,close,get uncertain(){return uncertain},
      async verifyDocument(){
        if(kind!=='code'&&!verified)throw Error('未验证写入')
        return read()
      },
      async run(input){
        signal.throwIfAborted()
        const {action,target,text}=input
        if(!targets.has(target))throw Error('目标未授权')
        if(target==='web'||target==='other'){
          if(action!=='observe'&&kind)throw Error('跨窗口来源只读')
          try{
            const state=await page(input)
            if(target==='web')sourceText=state.text
            return state
          }catch(e){
            if(action!=='observe'&&(signal.aborted||e.message.includes('待核对'))){uncertain=true;abort(e)}
            throw e
          }
        }
        const id=choice.id
        if(action==='observe'){
          if(verified)return {text:'已填写并回读一致',items:[]}
          const state=await io.call({op:'probe',id})
          if(kind==='code')return {text:state.text,items:[]}
          if(!state.empty||attempted)throw Error('目标非空或已派发')
          ref=randomUUID().slice(0,10)
          return {text:'空白目标',items:[{kind:'fill',label:kind==='excel'?'空白 A1':'空白正文',ref}]}
        }
        if(action!=='fill'||kind==='code'||!ref||input.ref!==ref||attempted||
          typeof text!=='string'||!/^[\p{L}\p{N}][\p{L}\p{N} ._@-]{0,79}$/u.test(text))throw Error('请核对授权并重新观察')
        if(scope.url){
          if(!sourceText||!sourceText.includes(text))throw Error('输入与来源不匹配')
          if((await page({target:'web',action:'observe'})).text!==sourceText)throw Error('来源已发生变化')
        }
        const selected=await io.call({op:'select',id,index:0,action:'background',text})
        if(selected.target!==doc)throw Error('目标类型发生变化')
        const before=await io.call({op:'step',input:{target,action:'observe'}})
        attempted=true
        try{
          const result=await io.call({op:'step',input:{target,action:'fill',text,ref:before.state.items[0].ref}})
          if(!result.verified||await read()!==text)throw Error('独立回读不符')
          verified=true
          return result.state
        }catch{
          uncertain=true
          const err=Error('写入结果待核对，禁止重放')
          abort(err)
          throw err
        }
      }}
  }catch(e){await close();throw e}
}
