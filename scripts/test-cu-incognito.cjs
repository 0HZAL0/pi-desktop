// Real Windows CU driver. Only bind windows of our disposable Chrome process.
const assert=require('node:assert/strict')
const {spawn}=require('node:child_process')
const {setTimeout:wait}=require('node:timers/promises')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {startWorker}=require('../desktop/cu/host.cjs')
const {createSession}=require('../desktop/cu/chat.cjs')
async function main(){
  assert.ok(process.argv.includes('--scratch')&&process.argv.includes('--live'),'Requires --scratch --live')
  const exe=[process.env.ProgramFiles,process.env.LOCALAPPDATA].map(dir=>path.join(dir,'Google/Chrome/Application/chrome.exe')).find(p=>fs.existsSync(p))
  assert.ok(exe,'Chrome not installed')
  const bindingOnly=process.argv.includes('--binding-only')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-cu-chrome-'))
  const chrome=spawn(exe,['--user-data-dir='+dir,'--no-first-run','--no-default-browser-check','--disable-sync',
    '--disable-extensions','--force-renderer-accessibility','about:blank'],{stdio:'ignore',windowsHide:false})
  const job=new AbortController()
  let worker,rows
  const session=createSession({level:'full',instruction:bindingOnly?'使用 Chrome 隐身模式打开新窗口':'打开chrome，使用隐身模式，打开哔哩哔哩，搜索AnthropicAI，点开他的最新动态，直接控制我的电脑',
    open:async()=>path.resolve('plugins/computer-use'),execPath:process.execPath,valid:()=>chrome.exitCode===null,
    model:{id:'local-test',input:['image']},begin:()=>job,end(){}},{
    start:async options=>{
      worker=await startWorker({...options,signal:AbortSignal.any([job.signal,AbortSignal.timeout(100000)]),
        onPause:(active,reason)=>{if(active){console.log(reason);job.abort()}}})
      return {...worker,run:async input=>{
        if(input.action==='list'){
          const first=!rows
          for(let i=0;i<60;i++){
            rows=(await worker.run(input)).filter(w=>w.pid===chrome.pid&&/^chrome\.exe$/i.test(w.app))
            if(!first||rows.some(w=>w.foreground))break
            await wait(500)
          }
          if(first)assert.ok(rows.some(w=>w.foreground),'测试窗口未在前台')
          console.log(rows.map(w=>[w.title,w.incognito,w.foreground]))
          assert.ok(rows.length)
          return rows
        }
        if(['bind','restore'].includes(input.action))assert.ok(rows.some(w=>w.index===input.index))
        return worker.run(input)
      }}
    },show:async()=>Object.assign(()=>{},{pointer(){}}),pick:()=>assert.fail('Unexpected picker'),confirm:()=>assert.fail('Unexpected confirmation')
  })
  async function run(action,args={}){
    const data=await session.run({action,...args})
    const out=JSON.parse(data.text||data)
    console.log(action,args.keys||'',out.window,out.transition||'',out.dispatched,out.error||'')
    assert.ok(!out.error)
    return out
  }
  try{
    await wait(2500)
    await run('select',{query:'chrome'})
    const incognito=await run('hotkey',{keys:'Ctrl+Shift+N'})
    assert.equal(incognito.transition,'new_window')
    assert.match(incognito.window,/无痕|隐身|incognito/i)
    assert.equal(incognito.incognito,true)
    await run('screenshot')
    assert.equal((await run('switch',{query:'chrome'})).incognito,true)
    if(bindingOnly)return console.log('PASS isolated Chrome private window binding')
    async function fill(pattern,text){
      for(let n=0;n<8;n++){
        const view=await run('observe')
        const edits=view.items.filter(i=>i.actions.includes('fill'))
        const fields=edits.filter(i=>!/地址|address/i.test(i.name))
        const target=text==='AnthropicAI'?(fields.length===1&&/bilibili/i.test(view.window)&&fields[0]):edits.find(i=>pattern.test(i.name))
        if(target){
          const result=await run('fill',{ref:target.ref,text})
          if(result.dispatched===true)return
          assert.equal(result.dispatched,false)
        }
        await wait(800)
      }
      assert.fail('Missing input')
    }
    await fill(/地址|address/i,'https://www.bilibili.com/')
    await run('hotkey',{keys:'Enter'})
    await wait(2800)
    await fill(/搜索|search|^$/i,'AnthropicAI')
    const result=await run('hotkey',{keys:'Enter'})
    assert.notEqual(result.dispatched,false)
    await wait(3000)
    await run('screenshot')
    const final=await run('observe')
    assert.match(final.window,/AnthropicAI.*哔哩哔哩/i)
    assert.ok(final.items.some(i=>/无痕|incognito/i.test(i.name)))
    async function locate(pattern){
      const view=await run('observe',{query:pattern})
      console.log('matches',view.items.filter(i=>i.role==='Hyperlink').slice(-6).map(i=>i.name.slice(0,30)))
      return view.items
    }
    const matches=await locate('AnthropicAI')
    const user=matches.find(i=>/^AnthropicAI\s*$/i.test(i.name)&&i.role==='Hyperlink'&&i.actions.includes('click'))
    assert.ok(user,'No user link')
    await run('click',{ref:user.ref})
    await wait(3000)
    const tabs=await locate('动态')
    const tab=tabs.find(i=>i.role==='Hyperlink'&&/动态$/.test(i.name)&&i.actions.includes('click'))
    assert.ok(tab)
    await run('click',{ref:tab.ref})
    await wait(3200)
    const feed=await run('observe')
    assert.match(feed.window,/AnthropicAI个人动态/)
    if(feed.items.some(i=>/好像没有东西|暂无动态/.test(i.name)))console.log('动态列表为空，未验证最新一条')
    else console.log('已到动态页，需另行确认首条公开动态')
  }finally{
    session.stop()
    await worker?.close()
    const alive=()=>chrome.exitCode===null&&chrome.signalCode===null
    if(alive())chrome.kill()
    if(alive())await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),wait(2000)])
    if(!alive()&&path.dirname(dir)===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('pi-cu-chrome-'))
      fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:300})
  }
}
main().catch(e=>{console.error(e.stack.slice(0,520));process.exitCode=1})
