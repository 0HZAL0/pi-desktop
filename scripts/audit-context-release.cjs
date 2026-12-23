const fs=require('fs'),p=require('path'),assert=require('assert/strict'),{execFileSync}=require('child_process')
const pkg=require('../package.json')
const root=p.resolve('dist','windows-'+pkg.version+'-h2','work'),rel=p.resolve(root,'../release')
fs.mkdirSync(rel,{recursive:true})
const sha=f=>require('crypto').createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const all=dir=>fs.readdirSync(dir,{recursive:true,withFileTypes:true}).filter(d=>d.isFile()).map(d=>p.relative(dir,p.join(d.parentPath,d.name)).replaceAll('\\','/')).sort()
const machine=f=>{let b=fs.readFileSync(f);assert.equal(b.readUInt16LE(0),0x5a4d);return b.readUInt16LE(b.readUInt32LE(60)+4).toString(16)}
async function audit(tag){
 assert.ok(['usb','x64','arm64'].includes(tag))
 const usb=tag==='usb',arch=tag==='arm64'?tag:'x64',name=usb?'Pi-Desktop-Portable-x64.zip':'Pi-Desktop-Setup-'+arch+'.exe'
 const dir=p.join(root,'build',arch),source=usb?p.resolve('dist/portable','candidate-'+pkg.version,name):p.join(dir,name),file=p.join(rel,name)
 const hash=sha(source)
 const out=p.join(root,usb?'usb':tag==='x64'?'nsis':'payload')
 assert.ok(!fs.existsSync(out),'Require an unused extraction directory')
 const seven=await require('app-builder-lib/out/toolsets/7zip').getPath7za()
 const run=(file,args)=>execFileSync(file,args,{encoding:'utf8',windowsHide:true,maxBuffer:48*1024*1024})
 let archive=source
 if(!usb){
  const zip=p.resolve('node_modules/electron-winstaller/vendor/7z-x64.exe')
  const entry=run(zip,['l','-slt',source]).split(/\r?\n/).find(s=>/^Path = .*\.7z$/i.test(s)).slice(7)
  assert.equal(p.basename(entry),arch==='x64'?'app-64.7z':'app-arm64.7z')
  run(zip,['e',source,entry,'-o'+root,'-y']);archive=p.join(root,p.basename(entry))
 }else run(seven,['t',source])
 run(seven,['x',archive,'-o'+out,'-y'])
 const dest=usb?p.join(out,'Pi-Desktop-Portable','App'):out
 const app=p.join(dest,'resources/app'),meta=JSON.parse(fs.readFileSync(p.join(app,'package.json')))
 assert.equal(meta.version,pkg.version);assert.equal(meta.main,usb?'desktop/portable/entry.cjs':pkg.main)
 assert.equal(!!meta.portable,usb);assert.deepEqual(meta.dependencies,pkg.dependencies)
 if(usb){
  assert.deepEqual(fs.readdirSync(p.dirname(dest)).sort(),['App','一键安全弹出U盘.exe','使用说明.txt'])
  assert.equal(sha(p.join(p.dirname(dest),'使用说明.txt')),sha('docs/portable-guide.txt'))
  assert.equal(sha(p.join(p.dirname(dest),'一键安全弹出U盘.exe')),sha(p.join(dest,'PiEject.exe')))
 }
 const src=all('desktop').filter(n=>!n.endsWith('.test.cjs')&&(usb||!n.startsWith('portable/'))).map(n=>'desktop/'+n)
 const expected=[...src,...pkg.build.files.filter(f=>!f.includes('*')&&(!usb||f!=='pi.cmd'))].sort()
 const files=all(dest)
 const business=files.filter(n=>n.startsWith('resources/app/')&&!n.startsWith('resources/app/node_modules/')).map(n=>n.slice(14)).filter(n=>n!=='package.json')
 assert.deepEqual(business,expected)
 const sums={}
 for(const f of expected){sums[f]=sha(p.join(app,f));assert.equal(sums[f],sha(f),f)}
 assert.equal(sha(p.join(dest,'resources/icon.ico')),sha('build/icon.ico'))
 for(const f of ['context-compaction.mjs','context-runtime.mjs','context-state.cjs','context-tools.cjs','title-worker.mjs','provider-runtime.mjs','titles.cjs','changes.js','studio.js','insights.js','ui.js','index.html'])assert.ok(sums['desktop/'+f])
 const pe={}
 for(const f of ['Pi Desktop.exe','resources/app/node_modules/node-win-'+arch+'/bin/node.exe','resources/app/node_modules/@koromix/koffi-win32-'+arch+'/win32_'+arch+'/koffi.node','resources/app/node_modules/@earendil-works/pi-tui/native/win32/prebuilds/win32-'+arch+'/win32-platform.node',...(usb?['Git/cmd/git.exe','Git/bin/bash.exe','Python/python.exe','Python/pip.exe','PiEject.exe']:[])]){
  pe[f]=machine(p.join(dest,f));assert.equal(pe[f],arch==='x64'?'8664':'aa64',f)
 }
 assert.deepEqual(files.filter(n=>/(^|\/)(\.env|\.git|portable\.key|auth\.json|providers\.json|library\.json|usage\.sqlite|\.npmrc|id_rsa|\.env\.local|.*\.pichat|.*\.log|.*\.tmp|.*\.pfx|.*\.key)$/i.test(n)),[])
 const build=usb?p.resolve(fs.readFileSync(p.join(root,'build-usb.log'),'utf8').match(/^App (.+)$/m)[1].trim()):p.join(dir,tag==='x64'?'win-unpacked':'win-arm64-unpacked')
 assert.deepEqual(files,all(build))
 for(const f of files)assert.equal(sha(p.join(build,f)),sha(p.join(dest,f)),f)
 if(!fs.existsSync(file))fs.copyFileSync(source,file,fs.constants.COPYFILE_EXCL)
 assert.equal(hash,sha(file))
 const report={name,sha:hash,bytes:fs.statSync(file).size,version:meta.version,entry:meta.main,container:usb?'ZIP':machine(file),pe,files:files.length,desktop:src.length,source:sums}
 fs.writeFileSync(p.join(root,tag+'-verified.json'),JSON.stringify(report,null,2))
 console.log('PASS',name,report.sha,report.bytes,meta.version,report.container,files.length,'files',src.length,'desktop',expected.length,'source and resources',Object.keys(pe).length,arch,'checks')
}
audit(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1})
