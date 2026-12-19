// Validate the four local NSIS payloads against their unpacked trees. Does not start NSIS.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto'),{crc32}=require('node:zlib')
const base=path.resolve('dist/release-gate')
fs.mkdirSync(base,{recursive:true})
const seven=path.resolve('node_modules/electron-winstaller/vendor/7z-x64.exe')
const run=(...args)=>execFileSync(seven,args,{encoding:'utf8',windowsHide:true,maxBuffer:48*1024*1024})
const audit=[]
for(const arch of ['x64','arm64'])for(const version of ['1.6.0','2.0.0']){
  const old=version==='1.6.0'
  const folder=path.resolve('dist',old?(arch==='x64'?'v1.6.0':'arm64'):'preflight-build/'+arch)
  const tree=path.join(folder,arch==='x64'?'win-unpacked':'win-arm64-unpacked')
  const installer=path.join(folder,'Pi-Desktop-Setup-'+arch+'.exe')
  const digest=createHash('sha256').update(fs.readFileSync(installer)).digest('hex')
  const expected=old?fs.readFileSync(path.join(folder,arch==='x64'?'SHA256SUMS.txt':'SHA256SUMS-arm64.txt'),'utf8').trim().split(/\s+/)[0]:JSON.parse(fs.readFileSync(path.join(folder,'audit.json'))).sha256
  assert.equal(digest,expected)
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pi-package-check-'))
  try{
    const file=run('l','-slt',installer).match(/^Path = (.*\.7z)\r?$/m)[1]
    run('e',installer,file,'-o'+tmp,'-y')
    const archive=path.join(tmp,path.basename(file))
    const list=run('l','-slt','-ba',archive).replaceAll('\r','').split('\n\n')
    const natives=[],checked=new Set()
    let size=0
    for(const block of list){
      const row=Object.fromEntries(block.split('\n').map(s=>s.split(' = ')))
      if(!row.Path||row.Folder==='+'||row.Attributes?.startsWith('D'))continue
      const name=row.Path.replaceAll('\\','/')
      const filename=path.resolve(tree,name)
      assert.ok(filename.startsWith(tree+path.sep))
      if(!row.CRC&&fs.statSync(filename).isDirectory())continue
      const data=fs.readFileSync(filename)
      assert.equal(data.length,Number(row.Size),name)
      if(data.length)assert.equal(crc32(data).toString(16).padStart(8,'0').toUpperCase(),row.CRC,name)
      assert.ok(!checked.has(name));checked.add(name);size+=data.length
      if(/\.(exe|dll|node)$/i.test(name)&&data.toString('ascii',0,2)==='MZ'){
        const machine=data.readUInt16LE(data.readUInt32LE(60)+4).toString(16)
        natives.push({name,machine})
      }
    }
    assert.ok(checked.size>1000&&natives.length>5)
    assert.equal(JSON.parse(fs.readFileSync(path.join(tree,'resources/app/package.json'))).version,version)
    const extras=fs.readdirSync(tree,{recursive:true,withFileTypes:true}).filter(i=>i.isFile()).map(i=>path.relative(tree,path.join(i.parentPath,i.name)).replaceAll('\\','/')).filter(f=>!checked.has(f))
    const foreign=natives.filter(n=>n.machine!==(arch==='x64'?'8664':'aa64'))
    console.log('PASS',version,arch,checked.size,'files',size,'bytes',natives.length,'PE',JSON.stringify({foreign,extras}).slice(0,600))
    audit.push({arch,version,digest,size,files:checked.size,natives,foreign,extras})
  }finally{
    if(path.dirname(tmp)===os.tmpdir()&&path.basename(tmp).startsWith('pi-package-check-'))fs.rmSync(tmp,{recursive:true,force:true})
  }
}
fs.writeFileSync(path.join(base,'payloads.json'),JSON.stringify(audit,null,2))
