// node scripts/gate-profiles.cjs launches independent Electron processes. All
// userData, test models and folder selections live in one fresh working tree.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const source=process.env.PI_GATE_SOURCE==='1'
const base=path.resolve(__dirname,source?'../dist/audit-qa/profiles':'../dist/release-gate')
if(!process.versions.electron){
  fs.mkdirSync(base,{recursive:true})
  const work=fs.mkdtempSync(path.join(base,'profiles-'))
  fs.mkdirSync(path.join(work,'share'))
  for(const phase of ['legacy','upgrade','peer','restart','verify']){
    const result=require('node:child_process').spawnSync(require('electron'),[__filename,'--smoke','--disable-background-timer-throttling','--disable-renderer-backgrounding',work,phase],{windowsHide:true,stdio:'inherit',timeout:60000})
    if(result.status!==0)throw Error(phase+' failed '+(result.error||result.status))
  }
  console.log('PASS five independent launches, v1.6.0 to v'+(source?require('../package.json').version:'2.0.0')+', local two-profile round trip')
  return
}
const {app,safeStorage}=require('electron')
const [work,phase]=process.argv.slice(-2)
assert.ok(process.argv.includes('--smoke')&&path.dirname(work)===base&&/^profiles-\w+$/.test(path.basename(work)))
const legacy=phase==='legacy',peer=['peer','verify'].includes(phase)
const target=path.join(work,peer?'B':'A'),share=path.join(work,'share')
const desktop=source&&!legacy?path.resolve(__dirname,'../desktop'):path.resolve('dist',legacy?'v1.6.0':'preflight-build/x64','win-unpacked/resources/app/desktop')
const release=JSON.parse(fs.readFileSync(path.join(desktop,'../package.json'))).version
assert.equal(release,legacy?'1.6.0':source?require('../package.json').version:'2.0.0')
fs.mkdirSync(target,{recursive:true})
const set=app.setPath.bind(app)
app.setPath=(key,v)=>set(key,key==='userData'?target:v)
app.setPath('userData',target)
const from=name=>path.join(desktop,name+'.cjs')
require(from('picker'))
require.cache[from('picker')].exports=async(_,kind)=>{assert.equal(kind,'folder');return share}
const smoke=require(from('smoke')),setup=smoke.setup
smoke.setup=async dir=>{assert.equal(dir,target);await setup(dir)}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const sleep=n=>new Promise(r=>setTimeout(r,n))
  async function wait(s){
    for(let i=0;i<150;i++){if(await js(s))return;await sleep(80)}
    throw Error('timeout '+s)
  }
  const send=async value=>{
    await js("input.value="+JSON.stringify(value)+";submit();void 0")
    await wait("!busy&&article.innerText.includes("+JSON.stringify(value)+")&&[...article.querySelectorAll('.answer')].at(-1)?.innerText.includes('Hello Pi')")
  }
  const exchange=op=>js("(async()=>{const args={op:'"+op+"',ui:backupUI()};const plan=await call('exchange',{...args,preview:true});return call('exchange',{...args,token:plan.token})})()")
  const file=path.join(share,'pi-desktop-settings-v1.json')
  const checkShare=()=>assert.doesNotMatch(fs.readFileSync(file,'utf8'),/local-key-only|sample-A|sample-B|Upgrade history|New reply|providers|apiKey|sessions|\.jsonl|fixture/i)
  const idFile=path.join(work,'sample.id')
  try{
    await wait('typeof ready!=="undefined"&&ready&&model?.provider==="fixture"')
    const info=()=>js("call('info')")
    if(legacy){
      await js("call('setAccount',{name:'sample-A'})")
      await js("call('setAttachmentLimit',27)")
      await js("theme(true);void 0")
      await send('Upgrade history 01')
      fs.writeFileSync(idFile,await js('chat.id'))
      for(const protocol of ['gpt','claude','gemini']){
        await js("call('saveProvider',"+JSON.stringify({name:protocol,protocol,url:'https://example.invalid',key:'local-key-only',enabled:false,models:[{id:'synthetic'}]})+")")
        await sleep(200)
        await wait('ready&&!busy&&!opening&&!providersChanged')
      }
      assert.equal((await info()).attachmentLimit.mb,27)
      await sleep(450)
      fs.writeFileSync(path.join(base,'legacy.png'),(await win.webContents.capturePage()).toPNG())
      console.log('PASS legacy UI created session, account, attachment setting, three encrypted provider entries')
    }else if(!peer){
      const id=fs.readFileSync(idFile,'utf8')
      assert.equal((await info()).user,'sample-A')
      assert.equal((await info()).attachmentLimit.mb,27)
      const providers=require(from('providers')).createProviders(target,safeStorage,()=>{throw Error('external call')})
      const rows=providers.list()
      assert.deepEqual(rows.map(t=>t.protocol),['gpt','claude','gemini'])
      assert.ok(rows.every(t=>t.hasKey&&!t.enabled))
      const probe=require(from('providers')).createProviders(target,safeStorage,async(url,opt)=>{
        assert.ok(JSON.stringify([url,opt.headers]).includes('local-key-only'))
        return Response.json({data:[],models:[]})
      })
      for(const p of rows)await probe.discover(p)
      await js("openChat("+JSON.stringify(id)+")")
      assert.ok(await js("article.innerText.includes('Upgrade history 01')"))
      if(phase==='upgrade'){
        await send('New reply 02')
        assert.equal(await js('chat.id'),id)
        await exchange('push');checkShare()
      }else{
        assert.ok(await js("article.innerText.includes('New reply 02')"))
        const count=await js("call('statistics').then(r=>r.rows.length)")
        assert.equal(count,2)
        assert.equal(await js("call('statistics').then(r=>r.rows.length)"),count)
        await exchange('pull')
        assert.equal((await info()).attachmentLimit.mb,41)
        assert.equal((await info()).user,'sample-A')
      }
      await sleep(350)
      fs.writeFileSync(path.join(base,phase+'.png'),(await win.webContents.capturePage()).toPNG())
      console.log('PASS',phase,'old + new messages, credential reuse in memory only, settings verified')
    }else if(phase==='peer'){
      await js("call('setAccount',{name:'sample-B'})")
      const valid=fs.readFileSync(file)
      fs.writeFileSync(file,'{')
      await assert.rejects(exchange('pull'))
      assert.equal((await info()).attachmentLimit.mb,5)
      fs.writeFileSync(file,valid)
      const {ui}=await exchange('pull')
      assert.equal(ui.theme,'dark')
      assert.equal((await info()).attachmentLimit.mb,27)
      await js("call('setAttachmentLimit',41)")
      await exchange('push');checkShare()
      console.log('PASS B rejected incomplete file, recovered, returned 41 MB')
    }else{
      assert.equal((await info()).user,'sample-B')
      assert.equal((await info()).attachmentLimit.mb,41)
      assert.equal(await js("call('providers').then(r=>r.items.length)"),0)
      assert.equal(await js("call('statistics').then(r=>r.rows.length)"),0)
      console.log('PASS B reload, no A accounts, providers or usage')
    }
    await sleep(300)
    app.quit()
  }catch(e){console.error(phase,e.stack);app.exit(1)}
}
require(from('main'))
