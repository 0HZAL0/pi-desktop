// Use the shipped extension in a disposable browser profile and a loopback-only site.
const {chromium}=require('../plugins/computer-use/node_modules/playwright-core')
const {EventEmitter}=require('node:events'),http=require('node:http')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const assert=require('node:assert/strict'),{setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--scratch'))throw Error('Requires --scratch')
const chrome=process.argv.includes('--chrome-for-testing')
const stable=process.argv.includes('--chrome-stable')
if(stable&&chrome)throw Error('Choose one Chrome channel')
const executablePath=chrome&&process.env.PI_CHROME_FOR_TESTING
if(chrome&&(!executablePath||!fs.existsSync(executablePath)))throw Error('Set PI_CHROME_FOR_TESTING to the Chrome for Testing executable')
const root=path.resolve(process.env.PI_GATE_APP||path.join(__dirname,'..'))
const {bridge}=require(path.join(root,'desktop/browser/external.cjs'))
const ext=path.join(root,'desktop/browser/companion')
async function main(){
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'pi-companion-'))
  const owner='sample',server=http.createServer((req,res)=>res.end('<title>fixture</title><p>sample text</p>'))
  const calls=[],api=bridge(new EventEmitter(),{ask:async(_,action)=>{calls.push(action)}})
  let ctx
  try{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
    // localhost isn't covered by the 127.0.0.1 bridge permission. The stable
    // channel therefore requires a real gesture on the toolbar action.
    const url='http://'+(stable?'localhost':'127.0.0.1')+':'+server.address().port+'/sample'
    ctx=await chromium.launchPersistentContext(profile,stable?{
      headless:false,channel:'chrome',ignoreDefaultArgs:['--disable-extensions'],
      args:['--disable-background-networking','--no-default-browser-check']
    }:{headless:true,channel:chrome?undefined:'msedge',executablePath:executablePath||undefined,args:['--load-extension='+ext,'--disable-extensions-except='+ext,'--disable-background-networking']})
    if(stable){
      const manager=ctx.pages()[0]||await ctx.newPage()
      await manager.goto('chrome://extensions/')
      console.log('Load unpacked in the disposable profile within 15 minutes:',ext,ctx.browser().version())
    }
    const match=w=>/^chrome-extension:\/\/[a-p]{32}\/worker\.js$/.test(w.url())
    const w=ctx.serviceWorkers().find(match)||await ctx.waitForEvent('serviceworker',{timeout:stable?900000:12000,predicate:match})
    assert.deepEqual(await w.evaluate(()=>[chrome.runtime.getManifest().name,chrome.runtime.getManifest().version]),['Pi 标签授权助手','1.2.0'])
    const popup=await ctx.newPage()
    await popup.goto(new URL('pair.html',w.url()).href)
    await popup.getByPlaceholder('粘贴 Pi 配对码').fill(await api.ui(owner,{cmd:'pair'}))
    await popup.getByRole('button',{name:'连接到 Pi'}).click()
    const page=await ctx.newPage()
    await page.goto(url)
    const find=async (fn,tries=60)=>{
      for(let i=0;i<tries;i++){
        const row=api.ui(owner,{}).find(x=>x.url===url)
        if(row&&fn(row))return row
        await delay(150)
      }
      throw Error('Companion state timeout')
    }
    await delay(1200)
    assert.deepEqual(api.ui(owner,{}),[])
    const share=async()=>{
      if(!stable)return popup.getByRole('button',{name:'授权当前标签'}).click()
      await page.bringToFront()
      await page.locator('p').evaluate(n=>n.textContent='sample text · 请从 Chrome 工具栏打开 Pi 标签授权助手，点击「授权当前标签」')
      console.log('Open the toolbar popup on localhost and share this tab.')
    }
    await share()
    const {id:tab,grantId}=await find(t=>t.granted,stable?1200:60)
    const read=()=>api.run({action:'external_read',tab},{owner,mode:1,valid:()=>true})
    await assert.rejects(read(),/未授权/)
    api.ui(owner,{cmd:'grant',tab,url,grantId,readOnly:true})
    const value=await read()
    assert.match(value.untrusted.text,/sample text/)
    assert.deepEqual(calls,['external','read'])
    await assert.rejects(api.run({action:'external_action',tab},{owner,mode:1,valid:()=>true}),/仅允许读取/)
    api.ui(owner,{cmd:'revoke',tab})
    await assert.rejects(read(),/未授权/)
    api.ui(owner,{cmd:'grant',tab,url,grantId,readOnly:true})
    await popup.getByRole('button',{name:'授权当前标签'}).click()
    await find(t=>t.granted&&t.grantId!==grantId&&!t.allowed)
    await assert.rejects(read(),/未授权/)
    await page.reload()
    for(let i=0;i<40&&api.ui(owner,{}).length;i++)await delay(100)
    assert.deepEqual(api.ui(owner,{}),[])
    await assert.rejects(read(),/未授权/)
    await share()
    const last=await find(t=>t.granted,stable?1200:60)
    api.ui(owner,{cmd:'grant',tab,url,grantId:last.grantId,readOnly:true})
    assert.equal(api.canRead(owner),true)
    await popup.getByRole('button',{name:'断开'}).click()
    await popup.getByText('已断开',{exact:true}).waitFor({timeout:5000})
    assert.deepEqual(api.ui(owner,{}),[])
    assert.equal(api.canRead(owner),false)
    await assert.rejects(read(),/连接/)
    await assert.rejects(api.quote(owner,{tab,url,grantId:last.grantId,kind:'link'},()=>true),/重新授权/)
    console.log('PASS',stable?'Chrome stable':chrome?'Chrome for Testing':'Edge',ctx.browser().version(),'pairing, permission, read-only, revoke, navigation and disconnect')
  }finally{
    api.stop();server.close();await ctx?.close()
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
