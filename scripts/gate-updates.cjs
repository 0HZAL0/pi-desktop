// Feed the original updater real installer bytes. Never launch an installer or connect to GitHub.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {Readable}=require('node:stream'),{compileFunction}=require('node:vm')
const base=path.resolve('dist/release-gate'),build=path.resolve('dist/preflight-build')
const assets=['arm64','x64'].map(arch=>{
  const {bytes,sha256}=JSON.parse(fs.readFileSync(path.join(build,arch,'audit.json')))
  return {name:'Pi-Desktop-Setup-'+arch+'.exe',state:'uploaded',size:bytes,digest:'sha256:'+sha256}
})
async function run(arch,old){
  const tree=old?arch==='x64'?'dist/v1.6.0/win-unpacked':'dist/arm64/win-arm64-unpacked':path.join(build,arch,arch==='x64'?'win-unpacked':'win-arm64-unpacked')
  const source=fs.readFileSync(path.join(tree,'resources/app/desktop/updater.cjs'),'utf8')
  const module={exports:{}}
  compileFunction(source,['module','require','process'])(module,require,{arch})
  const {releaseInfo,createUpdater}=module.exports
  const version=old?'1.6.0':'2.0.0'
  const asset=assets.find(a=>a.name.endsWith('-'+arch+'.exe'))
  const release={tag_name:old?'v2.0.0':'v2.0.1',assets}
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
      const file=path.join(build,arch,asset.name)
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
;(async()=>{for(const old of [true,false])for(const arch of ['x64','arm64'])await run(arch,old)})().catch(e=>{console.error(e);process.exitCode=1})
