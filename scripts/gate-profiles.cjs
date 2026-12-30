// node scripts/gate-profiles.cjs launches independent Electron processes. All
// userData, test models and folder selections live in one fresh working tree.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
// PI_GATE_RELEASE_ROOT contains v210, v220, v221 or v222 from the verified
// installer and the new x64/win-unpacked/resources/app from this build.
const releaseRoot=process.env.PI_GATE_RELEASE_ROOT
const releasePair=!!releaseRoot
const source=releasePair||process.env.PI_GATE_SOURCE==='1'
const releaseArg=process.argv.find(arg=>arg.startsWith('--from-release-'))
const previousVersion=releasePair?(releaseArg?.slice('--from-release-'.length)||'2.1.0'):'1.6.0'
if(releasePair)assert.ok(Object.hasOwn(require('./recovery-baselines.json'),previousVersion),'Unknown release baseline')
const recent=releasePair&&previousVersion!=='2.1.0'
const base=path.resolve(__dirname,source?'../dist/audit-qa/profiles':'../dist/release-gate')
if(!process.versions.electron){
  fs.mkdirSync(base,{recursive:true})
  const work=fs.mkdtempSync(path.join(base,'profiles-'))
  fs.mkdirSync(path.join(work,'share'))
  for(const phase of ['legacy','upgrade','peer','restart','verify']){
    if(source&&!recent&&phase==='upgrade'){
      const file=path.join(work,'A','library.json')
      const legacy=JSON.parse(fs.readFileSync(file,'utf8'))
      legacy.predictionModel={provider:'fixture',id:'alternate',pin:'a'.repeat(64)}
      legacy.generation={...legacy.generation,'["fixture","fixture"]':{fallback:{provider:'fixture',id:'coding'}}}
      fs.writeFileSync(file,JSON.stringify(legacy))
    }
    const result=require('node:child_process').spawnSync(require('electron'),[__filename,'--smoke','--disable-background-timer-throttling','--disable-renderer-backgrounding',...(releasePair?['--from-release-'+previousVersion]:[]),work,phase],{windowsHide:true,stdio:'inherit',timeout:60000})
    if(result.status!==0)throw Error(phase+' failed '+(result.error||result.status))
  }
  console.log('PASS five independent launches, v'+previousVersion+' to v'+(source?require('../package.json').version:'2.0.0')+', local two-profile round trip')
  return
}
const {app,safeStorage}=require('electron')
const [work,phase]=process.argv.slice(-2)
assert.ok(process.argv.includes('--smoke')&&path.dirname(work)===base&&/^profiles-\w+$/.test(path.basename(work)))
const legacy=phase==='legacy',peer=['peer','verify'].includes(phase)
const target=path.join(work,peer?'B':'A'),share=path.join(work,'share')
const priorRoot=releasePair&&(process.env.PI_GATE_PREVIOUS_ROOT||path.resolve(releaseRoot,'v'+previousVersion.replaceAll('.','')))
const desktop=releasePair
  ?path.resolve(legacy?priorRoot:path.join(releaseRoot,'x64/win-unpacked'),'resources/app/desktop')
  :source&&!legacy?path.resolve(__dirname,'../desktop')
  :path.resolve('dist',legacy?'v1.6.0':'preflight-build/x64','win-unpacked/resources/app/desktop')
const release=JSON.parse(fs.readFileSync(path.join(desktop,'../package.json'))).version
assert.equal(release,legacy?previousVersion:source?require('../package.json').version:'2.0.0')
fs.mkdirSync(target,{recursive:true})
const set=app.setPath.bind(app)
app.setPath=(key,v)=>set(key,key==='userData'?target:v)
app.setPath('userData',target)
const from=name=>path.join(desktop,name+'.cjs')
require(from('picker'))
require.cache[require.resolve(from('picker'))].exports=async(_,kind)=>{assert.equal(kind,'folder');return share}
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
      if(recent){
        for(const i of [0,1,2])assert.equal(await js("preferencesUI.save("+i+",{send:'"+(i===1?'ctrl':'enter')+"',syntax:"+(i!==2)+"})"),true)
      }else if(source)await js("localStorage.setItem('pi.desktop.features.v1',JSON.stringify({codeWrap:true,enter:false,syntax:false}));void 0")
      await sleep(450)
      fs.writeFileSync(path.join(base,'legacy.png'),(await win.webContents.capturePage()).toPNG())
      console.log('PASS legacy UI created session, account, attachment setting, three encrypted provider entries')
    }else if(!peer){
      const id=fs.readFileSync(idFile,'utf8')
      assert.equal((await info()).user,'sample-A')
      assert.equal((await info()).attachmentLimit.mb,27)
      if(recent){
        const profiles=await js("call('preferences').then(p=>p.data)")
        for(const i of [0,1,2]){
          assert.equal(profiles[i].send,i===1?'ctrl':'enter')
          assert.equal(profiles[i].syntax,i!==2)
        }
        console.log('PASS preserved three independent mode preferences',phase)
      }else if(source){
        const profiles=await js("call('preferences').then(p=>p.data)")
        for(const i of [0,1,2]){
          assert.equal(profiles[i].codeWrap,'on')
          assert.equal(profiles[i].syntax,false)
          assert.equal(profiles[i].send,i===0&&phase==='restart'?'enter':'ctrl')
        }
        assert.equal(profiles[0].fallback,false)
        assert.deepEqual(profiles[0].fallbacks,[{provider:'fixture',id:'coding'}])
        const issues=await js("call('preferences').then(p=>p.predictionIssues)")
        assert.equal(issues[1],'changed')
        if(phase==='upgrade'){
          assert.equal(issues[0],'changed')
          await js("settings();by('pref-tabs').selectOption('code');[...by('feature-footer').querySelectorAll('button')].find(b=>b.textContent.includes('恢复默认')).click()")
          await wait("!!document.querySelector('.pref-transfer[open] input[data-key=prediction]')")
          await js("(()=>{const d=document.querySelector('.pref-transfer[open]');for(const b of d.querySelectorAll('input[data-key]'))b.checked=b.dataset.key==='prediction';d.querySelector('.primary').click()})()")
          await wait("!document.querySelector('.pref-transfer[open]')")
          assert.equal(await js("call('preferences').then(s=>s.data[2].prediction)"),null)
          assert.equal(await js("by('feature-footer').textContent.includes('撤销')"),false)
          await js("modal.close();preferencesUI.save(0,{predict:true})")
          await js("settings();by('pref-tabs').selectOption('chat');by('prefrail').querySelectorAll('button')[1].click()")
          await wait("by('list').textContent.includes('预测已暂停')")
          await js("[...by('list').querySelectorAll('button')].find(b=>b.textContent.includes('确认使用新配置')).click()")
          await wait("!by('list').textContent.includes('预测已暂停')")
          await js("modal.close();preferencesUI.save(0,{predict:false})")
          assert.equal(await js("preferencesUI.save(0,{send:'enter'})"),true)
          await js("localStorage.setItem('pi.desktop.features.v1',JSON.stringify({codeWrap:false,enter:false,syntax:true}));void 0")
        }
        const stored=JSON.parse(fs.readFileSync(path.join(target,'library.json'),'utf8')).modeSettings[0].prediction
        const record=path.join(work,'approved-endpoint.json')
        const endpoint=JSON.parse(fs.readFileSync(path.join(target,'models.json'),'utf8')).providers.fixture.baseUrl
        if(phase==='upgrade'){
          assert.equal(await js("call('preferences').then(p=>p.predictionIssues[0]??null)"),null)
          assert.notEqual(stored.pin,'a'.repeat(64))
          fs.writeFileSync(record,JSON.stringify({endpoint,pin:stored.pin}))
        }else{
          // Each isolated launch allocates a loopback port. A different port must pause predictions again.
          const approved=JSON.parse(fs.readFileSync(record,'utf8'))
          assert.equal(stored.pin,approved.pin)
          assert.equal(issues[0],endpoint===approved.endpoint?undefined:'changed')
        }
        console.log('PASS legacy mode preferences',phase)
      }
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
