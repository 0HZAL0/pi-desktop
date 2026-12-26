// Only matching processes created by this test are passed to the binding API.
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {fixture} from '../prototypes/freefall/opened-fixture.mjs'
import installedModules from './freefall-installed-modules.cjs'
import {fingerprint,assertCandidate} from '../prototypes/freefall/revision.mjs'
import {runDesktopAgent} from '../desktop/desktop-agent/rpc.mjs'
const root=fileURLToPath(new URL('../',import.meta.url))
const flags=process.argv.slice(2)
const live=flags.includes('--live')
const model='deepseek-v4.1-flash'
const {CUSTOM_LLM_API_KEY:key,CUSTOM_LLM_ENDPOINT:baseUrl}=process.env
if(!flags.includes('--scratch')||live&&(!key||baseUrl!=='https://api.91vip.cloud/v1'))throw Error('需要专用测试环境')
const output=path.join(root,'dist/freefall-runs')
fs.mkdirSync(output,{recursive:true})
const log=path.join(output,'opened-'+randomUUID()+'.log')
const revision=fingerprint()
console.log(log,revision)
const payload=flags.includes('--installed')?await installedModules():null
const {openedWindows,bindExisting}=await (payload?payload.load('existing.mjs'):import('../prototypes/freefall/existing.mjs'))
const kinds=flags.filter(s=>!s.startsWith('--'))
for(const kind of kinds.length?kinds:['excel','excelRow','excelGrid','excelChange','notepad','edge','chrome']){
  if(!['excel','excelRow','excelGrid','excelChange','notepad','edge','chrome'].includes(kind))throw Error('未知测试')
  const appKind=kind.startsWith('excel')?'excel':kind
  const job=new AbortController()
  const signal=AbortSignal.any([job.signal,AbortSignal.timeout(120000)])
  const row={kind,revision,installed:payload?.installed,model:live?model:null,passed:false}
  let app,binding,permit
  try{
    if(fs.existsSync(path.join(output,'stop')))throw Error('停止标记')
    app=await fixture(kind,signal,e=>job.abort(e))
    let choice,previous
    const browser=['edge','chrome'].includes(kind)
    if(browser)await wait(7000,null,{signal})
    const deadline=Date.now()+(browser?90000:18000)
    while(!choice&&Date.now()<deadline){
      await wait(750,null,{signal})
      const list=await openedWindows(signal)
      const current=list.find(w=>w.kind===appKind&&app.matches(w))
      if(current&&JSON.stringify(previous)===JSON.stringify(current))choice=current
      previous=current
    }
    assert.ok(choice,'测试窗口未就绪')
    binding=await bindExisting(choice,signal)
    const {info}=binding
    const index=info.browser?info.fields.indexOf('Text input'):0
    if(info.browser)assert.ok(!info.fields.some(label=>/password/i.test(label)))
    if(kind==='excelChange'){
      await app.shrink()
      await assert.rejects(binding.select(0,'background','X|Y|Z',signal),/changed Excel selection/)
      assert.equal(await app.read(),'')
      row.rejectChange=row.passed=true
      continue
    }
    const value=kind==='excelGrid'?'北京|25;杭州|28':kind==='excelRow'?'北京|0012|50.10':kind==='excel'?'50.10':'中文测试 '+kind+' 0123'
    permit=await binding.select(index,'background',value,signal)
    const {task,target}=permit
    if(live){
      const result=await runDesktopAgent('freefall',task,{model,key,baseUrl,
        prompt:'先 observe '+target+'，再使用返回的 ref 调用一次 fill。text 必须逐字等于以下 JSON 字符串的值，保留所有分隔符和空格，不含外层引号。回读核实后停止。\n'+JSON.stringify(value)})
      row.requests=result.requests
      row.tokens=result.usage.reduce((s,u)=>s+u.totalTokens,0)
    }else{
      const state=await task.run({target,action:'observe'})
      await task.run({target,action:'fill',text:value,ref:state.items[0].ref})
    }
    assert.ok(task.receipt?.verified)
    row.verified=true
    permit.close()
    if(app.read)assert.equal(await app.read(),value)
    const next=(await openedWindows(signal)).find(w=>w.kind===appKind&&app.matches(w))
    assert.ok(next)
    binding=await bindExisting(next,signal)
    const preview=await binding.preview(signal)
    if(info.browser)assert.match(preview,/Text input|Web form|Password/)
    else assert.equal(preview.replaceAll(' | ','|').replace(/\r?\n/g,';'),value)
    row.preview=true
    binding=await bindExisting(next,signal)
    const index2=info.browser?binding.info.fields.indexOf('Text input'):0
    await assert.rejects(binding.select(index2,'background',value,signal),/已有内容/)
    row.rejectOverwrite=true
    row.passed=true
  }catch(e){
    row.reason=e.message.slice(0,130)
    console.log(kind,e.stack?.split('\n').slice(0,4))
    if(permit?.sent&&!row.verified)row.review=true
    process.exitCode=1
  }finally{
    permit?.close()
    binding?.close()
    await app?.close()
    assertCandidate(revision)
    fs.appendFileSync(log,JSON.stringify(row)+'\n')
    console.log(kind,row.passed)
  }
  if(row.review)break
}
payload?.close()
