// Exercise real installation and IPC in an isolated Electron profile.
const {app,dialog}=require('electron')
const {setTimeout:delay}=require('node:timers/promises')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('需要 --smoke')
const feed=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pi-ff-market-'))
const {develop}=require('./pack-freefall.cjs')
const source=require.resolve('../desktop/plugin-source.cjs')
require(source)
require.cache[source].exports=()=>({local:feed,readKeys:()=>fs.readdirSync(feed)
  .filter(n=>n.endsWith('.pem')).map(n=>fs.readFileSync(path.join(feed,n))),keys:[]})
const smoke=require('../desktop/smoke.cjs')
const scratch=process.argv.includes('--scratch')
const value='FreeFall 0012'
let pid,confirmations=0,transferConfirm
if(scratch){
  // Only the isolated test process may opt into the private scratch sheet.
  const host=require('../desktop/freefall.cjs'),create=host.createFreefall
  host.createFreefall=options=>create({...options,context:claimed=>{
    const ctx=options.context(claimed)
    return ctx&&{...ctx,writable:!!pid&&ctx.model?.provider==='fixture'}
  },indicator:async()=>()=>{},confirm:async({detail})=>{
    if(transferConfirm)return transferConfirm(detail)
    confirmations++
    return confirmations===1&&!!pid&&detail.includes('PID '+pid+' ·')&&detail.includes('$A$1')&&detail.endsWith(value)
  }})
}
async function chatCheck(js,wait){
  const {launch,environment}=await import('../prototypes/freefall/runtime.mjs')
  const sheet=launch(path.join(environment.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-File',path.resolve(__dirname,'../prototypes/freefall/sheet.ps1')],()=>{pid=null})
  const requests=[]
  smoke.onRequest=(body,res)=>{
    const message=body.messages.at(-1)
    requests.push({tools:(body.tools||[]).map(t=>t.function.name),role:message.role,
      verified:JSON.stringify(message).includes('已填写并回读核实'),private:JSON.stringify(body).includes('PID '+pid+' ·')})
    if(requests.length!==1)return false
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    function chunk(delta,finish_reason=null){
      res.write('data: '+JSON.stringify({id:'x',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n')
    }
    chunk({role:'assistant',tool_calls:[{index:0,id:'ff_once',type:'function',function:{name:'freefall',arguments:JSON.stringify({text:value})}}]})
    chunk({},'tool_calls')
    res.end('data: [DONE]\n\n')
    return true
  }
  try{
    pid=(await sheet.call()).pid
    assert.ok(Number.isInteger(pid)&&pid>0)
    await js("by('freefall-tool').click()")
    const target="document.querySelector('.freefall-panel select:enabled')"
    await wait("!!"+target)
    await js("(()=>{const t="+target+";t.value=[...t.options].find(o=>o.text.includes('PID "+pid+" ·')).value;return t.onchange()})()")
    const action="document.querySelector('.freefall-panel option[value=chat]').parentElement"
    await js(action+".value='chat';"+action+".onchange();document.querySelector('.freefall-panel .primary').click()")
    await wait("!modal.open&&!by('freefall-choice').hidden")
    await js("input.value='请在已选窗口填写 FreeFall 0012';submit()")
    await wait("!busy&&!submitting")
    assert.deepEqual(requests[0]?.tools,['freefall'])
    assert.equal(confirmations,1)
    assert.equal(requests[1]?.verified,true)
    assert.deepEqual(requests[1]?.tools,[])
    assert.equal((await sheet.call({op:'read'})).values[0],value)
    assert.ok(await js("by('freefall-choice').hidden"))
    await js("input.value='普通聊天';submit()")
    await wait("!busy&&!submitting")
    assert.equal(requests.length,3)
    assert.equal(requests[2].tools.includes('freefall'),false)
    assert.equal(requests.some(x=>x.private),false)
    console.log('PASS one-shot FreeFall chat, isolated Excel readback and tool cleanup')
    if(process.argv.includes('--live')){
      const other=launch(path.join(environment.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
        ['-NoProfile','-NonInteractive','-File',path.resolve(__dirname,'../prototypes/freefall/sheet.ps1')],()=>{pid=null})
      try{
        const dest=(await other.call()).pid
        assert.ok(Number.isInteger(dest)&&dest>0&&dest!==pid)
        let phase=0
        const instruction='只填写原文中的数字，保留前导零'
        transferConfirm=detail=>{
          if(!pid)return false
          phase++
          if(phase===1)return detail.includes('PID '+pid+' ·')&&detail.includes('$A$1')
          if(phase===2)return detail.includes(instruction)&&detail.includes('PID '+pid+' ·')&&
            detail.includes('PID '+dest+' ·')&&detail.endsWith('\n0012')
          return phase===3&&detail.includes('PID '+dest+' ·')&&detail.includes('$A$1')&&detail.endsWith('\n0012')
        }
        const bind=async id=>{
          await wait('!!'+target)
          await js("(()=>{const t="+target+";t.value=[...t.options].find(o=>o.text.includes('PID "+id+" ·')).value;return t.onchange()})()")
        }
        await js("by('freefall-tool').click()")
        await bind(pid)
        const run="document.querySelector('.freefall-panel .primary')"
        const source="document.querySelector('.freefall-panel option[value=source]').parentElement"
        await js(source+".value='source';"+source+".onchange();"+run+".click()")
        await wait("document.querySelector('.freefall-panel textarea').value==='FreeFall 0012'")
        await bind(dest)
        await js("(()=>{const text=document.querySelector('.freefall-panel input:not([type=number])');text.value='"+instruction+"';text.oninput();[...document.querySelectorAll('.freefall-panel button')].find(b=>b.textContent==='添加目标').click()})()")
        await wait("!"+run+".disabled")
        assert.equal(await js("by('list').scrollWidth>by('list').clientWidth+2"),false)
        await js("document.querySelector('.freefall-panel textarea').setSelectionRange(9,13);"+run+".click()")
        for(let n=0;n<1200;n++){
          if(await js("!document.querySelector('.freefall-panel .plugin-buttons button').disabled"))break
          await delay(100)
        }
        assert.match(await js("document.querySelector('.freefall-panel p').textContent"),/1\/1 个目标已填写并回读核实/)
        assert.equal(phase,3)
        assert.equal((await other.call({op:'read'})).values[0],'0012')
        assert.equal((await sheet.call({op:'read'})).values[0],value)
        await js('modal.close()')
        console.log('PASS transfer through renderer, selected excerpt and installed worker')
        await wait("call('pluginList',false).then(x=>!x.items[0].active)")
        const ledger=launch(path.join(environment.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
          ['-NoProfile','-NonInteractive','-File',path.resolve(__dirname,'../prototypes/freefall/sheet.ps1'),'-Ledger'],()=>{pid=null})
        try{
          const before=await ledger.call(),targetPid=before.pid
          assert.ok(Number.isInteger(targetPid)&&targetPid>0&&targetPid!==pid&&targetPid!==dest)
          const result='杭州|0012|50.10'
          phase=0
          transferConfirm=detail=>{
            if(!pid)return false
            phase++
            if(phase<=2)return detail.includes('PID '+(phase===1?pid:dest)+' ·')
            if(phase<=4)return detail.includes('PID '+targetPid+' ·')&&detail.endsWith('\n'+(phase===3?value:'0012'))
            return phase===5&&detail.includes('PID '+targetPid+' ·')&&detail.includes('$A$3:$C$3')&&detail.endsWith('\n'+result)
          }
          const turns=[]
          smoke.onRequest=(body,res)=>{
            const last=JSON.stringify(body.messages.at(-1))
            turns.push({tools:(body.tools||[]).map(t=>t.function.name),sources:last.includes('sources')&&last.includes(value),
              verified:last.includes('1/1 个目标已填写并回读核实'),private:JSON.stringify(body).includes(' · PID ')})
            if(turns.length>2)return false
            const args=turns.length===1?{action:'read'}:{action:'fill',values:[result]}
            res.writeHead(200,{'Content-Type':'text/event-stream'})
            for(const [delta,finish_reason] of [[{role:'assistant',tool_calls:[{index:0,id:'route_'+turns.length,type:'function',
              function:{name:'freefall',arguments:JSON.stringify(args)}}]},null],[{},'tool_calls']]){
              res.write('data: '+JSON.stringify({id:'x',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n')
            }
            res.end('data: [DONE]\n\n')
            return true
          }
          const press=async name=>{
            const button="[...document.querySelectorAll('.freefall-panel button')].find(b=>b.textContent==="+JSON.stringify(name)+"&&!b.hidden&&!b.disabled)"
            await wait('!!'+button)
            await js(button+'.click()')
          }
          await js("input.value='@FreeFall 核对两份来源中的编号，将杭州、编号和金额 50.10 追加到目标 Excel';submit()")
          await bind(pid)
          await press('预览并继续选窗')
          await wait("document.querySelector('.freefall-panel textarea').value==='FreeFall 0012'")
          await bind(dest)
          await press('添加来源')
          await wait("document.querySelectorAll('.freefall-panel textarea').length===2")
          await bind(targetPid)
          await press('定位追加范围')
          await wait("document.querySelector('.freefall-panel').textContent.includes('$A$3:$C$3')")
          await press('添加目标')
          await press('确认窗口并发送')
          await wait("!modal.open&&!busy&&!submitting")
          assert.deepEqual(turns.map(t=>t.tools),[['freefall'],['freefall'],[]])
          assert.ok(turns[1].sources&&turns[2].verified&&!turns.some(t=>t.private))
          assert.equal(phase,5)
          const expected=[...before.values]
          expected.splice(6,3,...result.split('|'))
          assert.deepEqual((await ledger.call({op:'read'})).values,expected)
          console.log('PASS @FreeFall chat, two sources, bounded append and original rows preserved')
        }finally{await ledger.close()}
      }finally{transferConfirm=null;await other.close()}
    }
  }catch(e){
    console.error(requests,await js("article.innerText.slice(-400)"))
    throw e
  }finally{
    smoke.onRequest=undefined
    pid=null
    await sheet.close()
  }
}
const original=dialog.showMessageBox
dialog.showMessageBox=async(win,opts)=>opts?.title==='插件市场'?{response:1}:original(win,opts)
app.once('will-quit',()=>fs.rmSync(feed,{recursive:true,force:true,maxRetries:3}))
smoke.check=async win=>{
  const js=expr=>win.webContents.executeJavaScript(expr)
  async function wait(expr){
    for(let n=0;n<300;n++){if(await js(expr))return;await delay(100)}
    throw Error('等待超时 '+expr)
  }
  const act=op=>js("call('pluginAction',{id:'freefall',op:'"+op+"'})")
  try{
    const {version}=await develop(feed)
    await wait('typeof ready!=="undefined"&&ready&&!opening')
    const list=await js("call('pluginList',true)")
    assert.equal(list.items[0]?.id,'freefall',list.error)
    assert.equal((await act('install')).items[0].enabled,false)
    assert.equal((await act('enable')).items[0].enabled,true)
    await wait("!by('freefall-tool').hidden")
    await js("by('freefall-tool').click()")
    await wait("!!document.querySelector('.freefall-panel select:enabled')")
    assert.ok(await js("document.querySelector('.freefall-panel select').options.length>=1"))
    assert.equal((await js("call('pluginList',false)")).items[0].active,true)
    await assert.rejects(act('disable'))
    await js('modal.close()')
    await wait("call('pluginList',false).then(x=>!x.items[0].active)")
    await js("settings();pluginStore.open()")
    const openButton="document.querySelector('[data-plugin=freefall] [data-operation=open]')"
    await wait('!!'+openButton)
    await js(openButton+'.click()')
    await wait("!!document.querySelector('.freefall-panel select:enabled')")
    assert.equal((await js("call('pluginList',false)")).items[0].active,true)
    assert.equal(await js("by('list').scrollWidth>by('list').clientWidth+2"),false)
    await js("by('back').click()")
    await wait('!!'+openButton)
    await js('modal.close()')
    if(scratch)await chatCheck(js,wait)
    const next=version.replace(/\d+$/,patch=>String(Number(patch)+1))
    await develop(feed,next)
    await js("call('pluginList',true)")
    assert.equal((await act('install')).items[0].version,next)
    assert.equal((await act('rollback')).items[0].version,version)
    await act('disable')
    await assert.rejects(js("call('freefallOpen')"))
    assert.equal((await act('uninstall')).items[0].installed,false)
    console.log('PASS FreeFall isolated install, open, lock, update, rollback and uninstall')
    app.exit(0)
  }catch(e){
    console.error(e.stack)
    console.error(await js("document.querySelector('.freefall-panel p')?.textContent").catch(()=>null))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
