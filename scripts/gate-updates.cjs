// Feed the original updater real installer bytes. Never launch an installer or connect to GitHub.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {Readable}=require('node:stream'),{compileFunction}=require('node:vm')
// Pass a checked x64 candidate directory to exercise its installer and updater.
const candidate=process.argv[2]&&path.resolve(process.argv[2])
const released=process.argv[3]&&path.resolve(process.argv[3])
const prior=new Map()
if(released)prior.set('2.1.0',released)
if(candidate)for(const version of Object.keys(require('./recovery-baselines.json'))){
  if(prior.has(version))continue
  const dir=path.join(candidate,'v'+version.replaceAll('.',''))
  if(fs.existsSync(dir))prior.set(version,dir)
}
const base=candidate?path.join(candidate,'update-check'):path.resolve('dist/release-gate')
const build=candidate?path.join(candidate,process.argv.includes('--x64-layout')?'x64':'dist'):path.resolve('dist/preflight-build')
const manifest=candidate&&JSON.parse(fs.readFileSync(path.join(candidate,'payloads.json'))).find(row=>row.arch==='x64')
if(candidate){
  assert.ok(manifest&&manifest.version===require('../package.json').version)
  fs.mkdirSync(base,{recursive:true})
}
const arches=candidate?['x64']:['arm64','x64']
const assets=arches.map(arch=>{
  if(candidate){
    const name='Pi-Desktop-Setup-'+arch+'.exe'
    return {name,state:'uploaded',size:fs.statSync(path.join(build,name)).size,digest:'sha256:'+manifest.digest}
  }
  const {bytes,sha256}=JSON.parse(fs.readFileSync(path.join(build,arch,'audit.json')))
  return {name:'Pi-Desktop-Setup-'+arch+'.exe',state:'uploaded',size:bytes,digest:'sha256:'+sha256}
})
async function run(arch,old){
  const legacy=arch==='x64'?'dist/v1.6.0/win-unpacked':'dist/arm64/win-arm64-unpacked'
  const current=candidate?path.join(build,'win-unpacked'):path.join(build,arch,arch==='x64'?'win-unpacked':'win-arm64-unpacked')
  const tree=prior.get(old)||(old?legacy:current)
  const source=fs.readFileSync(path.join(tree,'resources/app/desktop/updater.cjs'),'utf8')
  if(prior.has(old)){
    assert.equal(arch,'x64')
    const pkg=JSON.parse(fs.readFileSync(path.join(tree,'resources/app/package.json')))
    assert.equal(pkg.version,old)
    assert.equal(pkg.main,'desktop/main.cjs')
    assert.equal(require('node:crypto').createHash('sha256').update(source).digest('hex'),
      'f9cb7d11c30b258932947af988e0cc461b127864f2e56454f166c58957f1555c','Unexpected released updater')
  }
  const module={exports:{}}
  compileFunction(source,['module','require','process'])(module,require,{arch})
  const {releaseInfo,createUpdater}=module.exports
  const currentVersion=manifest?.version||'2.0.0'
  const version=old||currentVersion
  const asset=assets.find(a=>a.name.endsWith('-'+arch+'.exe'))
  const next=old?currentVersion:currentVersion.replace(/\d+$/,n=>String(Number(n)+1))
  const release={tag_name:'v'+next,assets}
  assert.equal(releaseInfo({...release,tag_name:'v'+version},version),null)
  assert.equal(releaseInfo({...release,prerelease:true},version),null)
  assert.throws(()=>releaseInfo({...release,assets:assets.filter(a=>a!==asset)},version))
  const dir=fs.mkdtempSync(path.join(base,'download-'))
  let url,count=0,served='truncated',accepted
  const updater=createUpdater({version,dir,notify(){},save(){},
    fetch:async address=>{
      count++
      if(address.endsWith('/releases/latest'))return Response.json(release)
      url=address
      assert.ok(url.endsWith('/'+release.tag_name+'/'+asset.name))
      const file=candidate?path.join(build,asset.name):path.join(build,arch,asset.name)
      return new Response(Readable.toWeb(fs.createReadStream(file,served==='truncated'?{end:4095}:{})))
    },
    install:file=>{assert.ok(path.dirname(file)===dir);accepted=file}
  })
  await updater.check(true)
  assert.equal(updater.status().phase,'available')
  await updater.download()
  assert.equal(updater.status().phase,'available')
  assert.deepEqual(fs.readdirSync(dir),[])
  served='normal'
  await updater.download()
  assert.equal(updater.status().phase,'ready')
  assert.equal(updater.apply(),false)
  const temp=path.join(dir,fs.readdirSync(dir)[0])
  const fd=fs.openSync(temp,'r+')
  try{fs.writeSync(fd,Buffer.from([0]),0,1,0)}finally{fs.closeSync(fd)}
  assert.equal(updater.apply(true),false)
  assert.equal(accepted,undefined);assert.deepEqual(fs.readdirSync(dir),[])
  await updater.download()
  assert.equal(updater.apply(true),true)
  assert.equal(fs.statSync(accepted).size,asset.size)
  assert.equal(count,4)
  console.log('PASS',arch,version,'to',release.tag_name,asset.size,'bytes; missing arch, prerelease, truncation, changed copy rejected; verified file to stub')
  fs.unlinkSync(accepted)
  fs.rmdirSync(dir)
}
const versions=['1.6.0',...prior.keys()]
;(async()=>{for(const old of [...versions,null])for(const arch of arches)await run(arch,old)})().catch(e=>{console.error(e);process.exitCode=1})
