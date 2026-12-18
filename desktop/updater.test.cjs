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
