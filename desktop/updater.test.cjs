const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createHash}=require('node:crypto')
const {createUpdater,releaseInfo}=require('./updater.cjs')
const bytes=Buffer.from('test package')
const asset={name:'Pi-Desktop-Setup-'+process.arch+'.exe',size:bytes.length,state:'uploaded',
  digest:'sha256:'+createHash('sha256').update(bytes).digest('hex')}
const release={tag_name:'v1.10.0',assets:[asset]}

function fixture(t,options={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-update-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const calls=[],installed=[],saved=[],events=[]
  const updater=createUpdater({dir,version:'1.9.9',preferences:{autoUpdate:true},
    notify:s=>events.push(s),save:p=>saved.push(p),install:file=>installed.push(file),
    fetch:async url=>{
      calls.push(url)
      return url.endsWith('/latest')?Response.json(release):new Response(bytes)
    },...options})
  return {dir,calls,installed,saved,events,updater}
}

test('select the installed architecture and never fall back to a different installer',()=>{
  const x64={...asset,name:'Pi-Desktop-Setup-x64.exe'}
  const arm={...asset,name:'Pi-Desktop-Setup-arm64.exe',digest:'sha256:'+'b'.repeat(64)}
  const both={...release,assets:[x64,arm]}
  for(const [arch,match,other] of [['arm64',arm,x64],['x64',x64,arm]]){
    const update=releaseInfo(both,'1.6.0',arch)
    assert.ok(update.url.endsWith('/'+match.name))
    assert.equal(update.hash,match.digest.slice(7))
    assert.throws(()=>releaseInfo({...release,assets:[other]},'1.6.0',arch))
    assert.throws(()=>releaseInfo({...release,assets:[other,{...match,digest:null}]},'1.6.0',arch))
  }
  assert.throws(()=>releaseInfo(both,'1.6.0','ia32'))
})
test('only newer stable releases with a verifiable installer qualify',()=>{
  assert.equal(releaseInfo(release,'1.9.9').version,'1.10.0')
  for(const version of ['1.10.0','2.0.0'])assert.equal(releaseInfo(release,version),null)
  for(const key of ['draft','prerelease'])assert.equal(releaseInfo({...release,[key]:true},'1.0.0'),null)
  for(const tag_name of ['v1.2.0-beta','../2.0.0','v2.0.0/path'])assert.throws(()=>releaseInfo({...release,tag_name},'1.0.0'))
  for(const changes of [{digest:null},{state:'starter'},{size:0},{name:'other.exe'}]){
    assert.throws(()=>releaseInfo({...release,assets:[{...asset,...changes}]},'1.0.0'))
  }
})
test('auto update checks the fixed repository and installs only on quit',async t=>{
  const {updater,calls,installed,events}=fixture(t)
  await Promise.all([updater.check(),updater.check()])
  assert.deepEqual(calls,['https://api.github.com/repos/0HZAL0/pi-desktop/releases/latest',
    'https://github.com/0HZAL0/pi-desktop/releases/download/v1.10.0/'+asset.name])
  assert.ok(events.some(e=>e.progress===100))
  assert.equal(updater.status().phase,'ready')
  assert.equal(installed.length,0)
  updater.quit()
  assert.equal(installed.length,1)
  assert.deepEqual(fs.readFileSync(installed[0]),bytes)
})
test('manual check and explicit installation work with both preferences off',async t=>{
  const {updater,calls,installed,saved}=fixture(t)
  for(const key of ['autoCheck','autoUpdate'])updater.configure({key,value:false})
  assert.deepEqual(saved.at(-1),{autoCheck:false,autoUpdate:false,intervalDays:0,checkedAt:0})
  assert.throws(()=>updater.configure({key:'url',value:true}))
  await updater.check()
  assert.equal(calls.length,0)
  await updater.check(true)
  assert.equal(calls.length,1)
  await updater.download()
  assert.equal(updater.apply(true),true)
  updater.quit()
  assert.equal(installed.length,1)
})
test('startup checks run once per launch, even with a recent saved check',async t=>{
  const {updater,calls}=fixture(t,{preferences:{checkedAt:Date.now(),intervalDays:6}})
  assert.equal(updater.status().intervalDays,0)
  assert.throws(()=>updater.configure({key:'intervalDays',value:2}))
  assert.throws(()=>updater.configure({key:'checkedAt',value:0}))
  await updater.scheduledCheck()
  assert.equal(calls.length,0)
  await updater.scheduledCheck(true)
  await updater.scheduledCheck(true)
  await updater.scheduledCheck()
  assert.equal(calls.length,1)
})
for(const intervalDays of [1,3,7]){
  test('check every '+intervalDays+' days across restarts and manual checks',async t=>{
    let time=Date.now()
    const now=()=>time
    const first=fixture(t,{now,preferences:{intervalDays}})
    await first.updater.scheduledCheck(true)
    assert.equal(first.calls.length,1)
    const interval=intervalDays*86400000
    time+=interval-1
    const {updater,calls,saved}=fixture(t,{now,preferences:first.saved.at(-1)})
    await updater.scheduledCheck(true)
    assert.equal(calls.length,0)
    time++
    await updater.scheduledCheck()
    assert.equal(calls.length,1)
    time+=interval/2
    await updater.check(true)
    time+=interval/2
    await updater.scheduledCheck()
    assert.equal(calls.length,2)
    updater.configure({key:'autoCheck',value:false})
    time+=interval
    await updater.scheduledCheck(true)
    assert.equal(calls.length,2)
    updater.configure({key:'autoCheck',value:true})
    await updater.scheduledCheck()
    assert.equal(calls.length,3)
    assert.equal(saved.at(-1).intervalDays,intervalDays)
  })
}
test('corrupt or modified files never launch',async t=>{
  for(const tamper of [false,true]){
    const {dir,updater,installed}=fixture(t,{fetch:async url=>url.endsWith('/latest')?
      Response.json(release):new Response(tamper?bytes:Buffer.alloc(bytes.length))})
    await updater.check()
    if(tamper)fs.writeFileSync(path.join(dir,fs.readdirSync(dir)[0]),Buffer.alloc(bytes.length))
    assert.equal(updater.apply(true),false)
    assert.ok(updater.status().error)
    assert.deepEqual(fs.readdirSync(dir),[])
    assert.deepEqual(installed,[])
  }
})
test('a failed check can be retried and source builds do not install',async t=>{
  let failed=true
  const {updater}=fixture(t,{install:null,fetch:async()=>failed?new Response(null,{status:403}):Response.json(release)})
  await updater.check()
  assert.match(updater.status().error,/403/)
  failed=false
  await updater.check(true)
  assert.equal(updater.status().phase,'available')
  assert.equal(updater.apply(true),false)
})
test('turning off automatic updates prevents queued installation',async t=>{
  const {updater,installed}=fixture(t)
  await updater.check()
  updater.configure({key:'autoUpdate',value:false})
  updater.quit()
  assert.equal(installed.length,0)
})
test('cancelling a download removes partial data and allows retry',async t=>{
  let started
  const downloading=new Promise(resolve=>{started=resolve})
  const {updater,dir}=fixture(t,{fetch:async url=>{
    if(url.endsWith('/latest'))return Response.json(release)
    started()
    return new Response(new ReadableStream({start(controller){controller.enqueue(bytes.subarray(0,3))}}))
  }})
  const check=updater.check()
  await downloading
  updater.cancel()
  await check
  assert.equal(updater.status().phase,'available')
  assert.deepEqual(fs.readdirSync(dir),[])
})

const tags='https://github.com/0HZAL0/pi-desktop/releases/tag/'
test('quota exhaustion pauses API checks across restarts and resumes at reset',async t=>{
  let time=1800000000000,api=0,pages=0
  const reset=time+3600000
  const options={portable:true,now:()=>time,fetch:async()=>{
    api++
    return time<reset?new Response(null,{status:403,headers:{
      'X-RateLimit-Remaining':'0','X-RateLimit-Reset':String(reset/1000)
    }}):Response.json({tag_name:'v1.9.9'})
  },redirect:async()=>{pages++;return tags+'v1.9.9'}}
  const first=fixture(t,options)
  await first.updater.check(true)
  assert.equal(first.updater.status().phase,'current')
  assert.equal(first.updater.status().retryAt,reset)
  first.updater.configure({key:'intervalDays',value:7})
  const {updater,saved}=fixture(t,{...options,preferences:first.saved.at(-1)})
  await updater.scheduledCheck(true)
  await updater.check(true)
  assert.equal(updater.status().phase,'current')
  assert.deepEqual([api,pages],[1,1])
  time=reset-1
  await updater.scheduledCheck()
  assert.deepEqual([api,pages],[1,1])
  await updater.check(true)
  assert.deepEqual([api,pages],[1,2])
  time=reset
  await updater.scheduledCheck()
  assert.deepEqual([api,pages],[2,2])
  assert.equal(updater.status().retryAt,0)
  assert.equal(saved.at(-1).retryAt,undefined)
})

test('web releases are advisory even with automatic installation enabled',async t=>{
  const time=Date.now()
  const {updater,installed}=fixture(t,{now:()=>time,
    fetch:async()=>new Response(null,{status:429,headers:{'Retry-After':'120'}}),
    redirect:async()=>tags+'v1.10.0'})
  await updater.check()
  assert.equal(updater.status().phase,'web')
  assert.equal(updater.status().latest,'1.10.0')
  assert.equal(updater.status().retryAt,time+120000)
  await updater.download()
  assert.equal(updater.apply(true),false)
  assert.deepEqual(installed,[])
})

test('invalid redirects and failed page checks retain the cooldown without claiming success',async t=>{
  for(const url of [tags+'v2.0.0-beta',tags+'v2.0.0/extra','https://example.org/tag/v2.0.0',null]){
    let api=0,pages=0
    const {updater}=fixture(t,{fetch:async()=>{api++;return new Response(null,{status:429})},
      redirect:async()=>{pages++;if(!url)throw Error();return url}})
    await updater.check()
    await updater.check(true)
    assert.equal(updater.status().phase,'error')
    assert.equal(updater.status().checkedAt,0)
    assert.ok(updater.status().retryAt>0)
    assert.deepEqual([api,pages],[1,1])
  }
})

test('cache current version for five minutes across launches, invalidate on version change',async t=>{
  let time=Date.now(),calls=0
  const options={now:()=>time,fetch:async()=>{calls++;return Response.json({tag_name:'v1.9.9'})}}
  const first=fixture(t,options)
  await first.updater.check()
  const preferences=first.saved.at(-1)
  time+=299999
  const next=fixture(t,{...options,preferences})
  await next.updater.scheduledCheck(true)
  await next.updater.check(true)
  assert.equal(calls,1)
  await fixture(t,{...options,preferences,version:'1.10.0'}).updater.check(true)
  assert.equal(calls,2)
  time++
  await next.updater.check(true)
  assert.equal(calls,3)
})

test('Windows x64 recovery guards match the verified prior versions and desktop inventories',()=>{
  const baselines=require('../scripts/recovery-baselines.json')
  const nsis=fs.readFileSync(path.join(__dirname,'../build/installer.nsh'),'utf8')
  const versions=[...nsis.matchAll(/\$R8 == "(\d+\.\d+\.\d+)"/g)].map(m=>m[1])
  assert.deepEqual(versions.sort(),Object.keys(baselines).sort())
  for(const version of ['2.1.0','2.2.0','2.2.1','2.2.2','2.3.0'])assert.ok(versions.includes(version),version)
  const sandbox=fs.readFileSync(path.join(__dirname,'../scripts/sandbox-check.ps1'),'utf8')
  const supported=sandbox.split(/\r?\n/).find(line=>line.startsWith('$supportsRecovery ='))
  assert.deepEqual([...supported.matchAll(/'(\d+\.\d+\.\d+)'/g)].map(m=>m[1]).sort(),versions)
  const files=['main.cjs','ui.js','index.html']
  for(const version of versions){
    const hashes=baselines[version]
    for(const key of ['installer','Pi Desktop.exe','resources/app/package.json',...files.map(f=>'resources/app/desktop/'+f)])
      assert.match(hashes[key],/^[0-9a-f]{64}$/,version+' '+key)
    const paths=require('../scripts/desktop-'+version+'-x64.json')
    assert.equal(new Set(paths.map(p=>p.toLowerCase())).size,paths.length)
    for(const file of [...files,'context-window.js'])assert.ok(paths.includes(file))
    for(const file of paths)assert.doesNotMatch(file,/(^|\/)\.\.?(\/|$)|[:\\]|^\/|\.test\.cjs$/)
  }
})
