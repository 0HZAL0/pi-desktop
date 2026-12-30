// Audit the NSIS payload itself. No installation, profile writes or network activity.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process'),{createHash}=require('node:crypto')
const zip=path.resolve('node_modules/electron-winstaller/vendor/7z-x64.exe')
const run=(...args)=>execFileSync(zip,args,{encoding:'utf8',windowsHide:true,maxBuffer:24*1024*1024})
const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const signed=process.argv.includes('--signed')
const arches=process.argv.slice(2).filter(a=>a!=='--signed')
function verify(file){
  execFileSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-File',path.resolve('scripts/verify-signatures.ps1'),file],{windowsHide:true,stdio:'inherit',
      env:{...process.env,PSModulePath:path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/Modules')}})
}
for(const arch of arches.length?arches:['x64','arm64']){
  assert.ok(['x64','arm64'].includes(arch))
  const dir=path.resolve('dist',process.env.PI_BUILD_DIR||'preview-build',arch)
  const file=path.join(dir,'Pi-Desktop-Setup-'+arch+'.exe')
  if(signed)fs.rmSync(path.join(dir,'signed-audit.json'),{force:true})
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pi-audit-'))
  try{
  const pkg=require('../package.json')
  const resources=pkg.build.files.filter(name=>!name.startsWith('!')&&!name.includes('*'))
  const wanted=['Pi Desktop.exe','resources/app/desktop/*','resources/app/package.json','resources/icon.ico',
    ...(arch==='x64'?['resources/app/desktop/cu/bin/PiWindow.exe']:[]),
    ...resources.map(name=>'resources/app/'+name),
    'resources/app/node_modules/node-win-'+arch+'/bin/node.exe',
    'resources/app/node_modules/@koromix/koffi-win32-'+arch+'/win32_'+arch+'/koffi.node',
    'resources/app/node_modules/@earendil-works/pi-tui/native/win32/prebuilds/win32-'+arch+'/win32-platform.node']
  if(signed)verify(file)
  const listing=run('l','-slt',file).split(/\r?\n/)
  function unpack(name){
    const matches=listing.filter(line=>line.startsWith('Path = ')&&path.basename(line.slice(7))===name)
    assert.equal(matches.length,1,name)
    run('e',file,matches[0].slice(7),'-o'+tmp,'-y')
    const exe=path.join(tmp,name)
    if(signed)verify(exe)
    return exe
  }
  if(arch==='x64')assert.equal(digest(unpack('PiUpdateRecovery.exe')),digest(path.join(dir,'PiUpdateRecovery.exe')))
  if(signed)unpack('Uninstall Pi Desktop.exe')
  const entry=listing.find(s=>/^Path = .*\.7z$/i.test(s))?.slice(7)
  assert.ok(entry,'NSIS app archive missing')
  run('e',file,entry,'-o'+tmp,'-y')
  const payload=path.join(tmp,path.basename(entry))
  const files=run('l','-slt',payload).replaceAll('\\','/')
  for(const name of ['pdfjs-dist','fast-xml-parser','fflate','typebox','diff','@earendil-works/pi-coding-agent'])
    assert.ok(files.includes('node_modules/'+name+'/package.json'),name+' missing')
  assert.doesNotMatch(files,/\/desktop\/[^/\r\n]+\.test\.cjs|\/app\/(library\.json|providers\.json|usage\.sqlite)/)
  run('x',payload,'-o'+tmp,'-y',...wanted)
  const {version,main}=JSON.parse(fs.readFileSync(path.join(tmp,'resources/app/package.json')))
  assert.equal(version,pkg.version)
  assert.equal(main,pkg.main)
  for(const name of resources)
    assert.equal(digest(path.join(tmp,'resources/app',name)),digest(name),name)
  assert.equal(digest(path.join(tmp,'resources/icon.ico')),digest(pkg.build.win.icon))
  for(const name of wanted.filter(n=>/\.(exe|node)$/.test(n))){
    const b=fs.readFileSync(path.join(tmp,name))
    assert.equal(b.readUInt16LE(b.readUInt32LE(60)+4),arch==='x64'?0x8664:0xaa64,name)
  }
  const tree=dir=>fs.readdirSync(dir,{recursive:true,withFileTypes:true})
    .filter(t=>t.isFile()).map(t=>path.relative(dir,path.join(t.parentPath,t.name))).sort()
  const target=path.join(tmp,'resources/app/desktop')
  const helper=path.join('cu','bin','PiWindow.exe')
  const code=tree('desktop').filter(name=>name!==helper&&!name.endsWith('.test.cjs')&&!name.startsWith('portable'+path.sep))
  if(arch==='x64'){code.push(helper);code.sort()}
  assert.deepEqual(tree(target),code,'unexpected or missing files in desktop payload')
  const unpacked=path.join(dir,arch==='arm64'?'win-arm64-unpacked':'win-unpacked')
  assert.equal(digest(path.join(tmp,'Pi Desktop.exe')),digest(path.join(unpacked,'Pi Desktop.exe')))
  if(signed)verify(path.join(tmp,'Pi Desktop.exe'))
  for(const name of code){
    if(name===helper){
      if(signed)verify(path.join(target,name))
      else assert.equal(digest(path.join(target,name)),digest(path.join(dir,'recovery-x64/PiWindow.exe')),name)
      assert.equal(digest(path.join(target,name)),digest(path.join(unpacked,'resources/app/desktop',name)),name)
    }else assert.equal(digest(path.join(target,name)),digest(path.join('desktop',name)),name)
  }
  const report={arch,signatureVerified:signed,version,payload:entry,files:code.length,resources:resources.length,sha256:digest(file),bytes:fs.statSync(file).size}
  fs.writeFileSync(path.join(dir,'audit.json'),JSON.stringify(report,null,2))
  if(signed)fs.writeFileSync(path.join(dir,'signed-audit.json'),JSON.stringify(report,null,2))
  console.log(report)
  }finally{
  if(path.dirname(tmp)===os.tmpdir()&&path.basename(tmp).startsWith('pi-audit-'))fs.rmSync(tmp,{recursive:true,force:true})
  }
}
