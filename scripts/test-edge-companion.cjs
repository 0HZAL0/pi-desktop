// Use the shipped extension in a disposable browser profile and a loopback-only site.
const {chromium}=require('../plugins/computer-use/node_modules/playwright-core')
const {EventEmitter}=require('node:events'),http=require('node:http')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const assert=require('node:assert/strict'),{setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--scratch'))throw Error('Requires --scratch')
const chrome=process.argv.includes('--chrome-for-testing')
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
    const url='http://127.0.0.1:'+server.address().port+'/sample'
    ctx=await chromium.launchPersistentContext(profile,{headless:true,channel:chrome?undefined:'msedge',executablePath:executablePath||undefined,args:['--load-extension='+ext,'--disable-extensions-except='+ext,'--disable-background-networking']})
    const match=w=>w.url().endsWith('/worker.js')
    const w=ctx.serviceWorkers().find(match)||await ctx.waitForEvent('serviceworker',{timeout:12000,predicate:match})
    const popup=await ctx.newPage()
    await popup.goto(new URL('pair.html',w.url()).href)
    await popup.getByPlaceholder('粘贴 Pi 配对码').fill(await api.ui(owner,{cmd:'pair'}))
    await popup.getByRole('button',{name:'连接并列出标签'}).click()
    const page=await ctx.newPage()
    await page.goto(url)
    const find=async fn=>{
      for(let i=0;i<60;i++){
        const row=api.ui(owner,{}).find(x=>x.url===url)
        if(row&&fn(row))return row
        await delay(150)
      }
      throw Error('Companion state timeout')
    }
    const {id:tab}=await find(t=>!t.granted)
    const read=()=>api.run({action:'external_read',tab},{owner,mode:1,valid:()=>true})
    await assert.rejects(read(),/未授权/)
    await popup.getByRole('button',{name:'授权当前标签'}).click()
    const {grantId}=await find(t=>t.granted)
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
    await find(t=>!t.granted&&!t.allowed)
    await assert.rejects(read(),/未授权/)
    await popup.getByRole('button',{name:'断开'}).click()
    await popup.getByText('已断开',{exact:true}).waitFor({timeout:5000})
    console.log('PASS',chrome?'Chrome for Testing':'Edge',ctx.browser().version(),'pairing, permission, read-only, revoke, navigation and disconnect')
  }finally{
    api.stop();server.close();await ctx?.close()
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
