// Run this from the repository after all three installer extraction audits.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const pkg=require('../package.json')
const dir=path.resolve('dist','windows-'+pkg.version+'-h2')
const release=path.join(dir,'release'),work=path.join(dir,'work')
function hash(file){
 const fd=fs.openSync(file,'r'),data=Buffer.alloc(1024*1024),sum=createHash('sha256')
 try{
   for(let n;(n=fs.readSync(fd,data))>0;)sum.update(data.subarray(0,n))
   return sum.digest('hex')
 }finally{fs.closeSync(fd)}
}
const lines=[],files=new Set(),sources=new Map()
for(const arch of ['x64','arm64','usb']){
 const r=JSON.parse(fs.readFileSync(path.join(work,arch+'-verified.json')))
 assert.equal(r.version,pkg.version)
 assert.equal(r.name,arch==='usb'?'Pi-Desktop-Portable-x64.zip':'Pi-Desktop-Setup-'+arch+'.exe')
 assert.ok(!files.has(r.name))
 files.add(r.name)
 const target=path.join(release,r.name)
 assert.equal(fs.statSync(target).size,r.bytes)
 assert.equal(hash(target),r.sha)
 for(const [file,sha] of Object.entries(r.source)){
   assert.equal(sha,hash(file),file)
   if(sources.has(file))assert.equal(sha,sources.get(file))
   sources.set(file,sha)
 }
 assert.ok(r.source['desktop/ui.js']&&r.source['desktop/context-runtime.mjs'])
 lines.push(r.sha+'  '+r.name)
}
const manifest='SHA256SUMS.txt'
assert.deepEqual(fs.readdirSync(release).filter(f=>f!==manifest).sort(),[...files].sort())
const text=lines.join('\n')+'\n'
const target=path.join(release,manifest)
if(fs.existsSync(target))assert.equal(fs.readFileSync(target,'utf8').replaceAll('\r',''),text)
else fs.writeFileSync(target,text,{flag:'wx'})
console.log('PASS',files.size,'verified artifacts,',sources.size,'distinct source and resource files')
console.log(text)
