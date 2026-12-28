// Audit the NSIS payload itself. No installation, profile writes or network activity.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process'),{createHash}=require('node:crypto')
const zip=path.resolve('node_modules/electron-winstaller/vendor/7z-x64.exe')
const run=(...args)=>execFileSync(zip,args,{encoding:'utf8',windowsHide:true,maxBuffer:24*1024*1024})
const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')
for(const arch of process.argv.slice(2).length?process.argv.slice(2):['x64','arm64']){
  assert.ok(['x64','arm64'].includes(arch))
  const dir=path.resolve('dist',process.env.PI_BUILD_DIR||'preview-build',arch)
  const file=path.join(dir,'Pi-Desktop-Setup-'+arch+'.exe')
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pi-audit-'))
  const pkg=require('../package.json')
  const resources=pkg.build.files.filter(name=>!name.startsWith('!')&&!name.includes('*'))
  const wanted=['Pi Desktop.exe','resources/app/desktop/*','resources/app/package.json','resources/icon.ico',
    ...resources.map(name=>'resources/app/'+name),
    'resources/app/node_modules/node-win-'+arch+'/bin/node.exe',
    'resources/app/node_modules/@koromix/koffi-win32-'+arch+'/win32_'+arch+'/koffi.node',
    'resources/app/node_modules/@earendil-works/pi-tui/native/win32/prebuilds/win32-'+arch+'/win32-platform.node']
  const entry=run('l','-slt',file).split(/\r?\n/).find(s=>/^Path = .*\.7z$/i.test(s))?.slice(7)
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
  const code=tree('desktop').filter(name=>!name.endsWith('.test.cjs')&&!name.startsWith('portable'+path.sep))
  assert.deepEqual(tree(target),code,'unexpected or missing files in desktop payload')
  for(const name of code)assert.equal(digest(path.join(target,name)),digest(path.join('desktop',name)),name)
  const report={arch,version,payload:entry,files:code.length,resources:resources.length,sha256:digest(file),bytes:fs.statSync(file).size}
  fs.writeFileSync(path.join(dir,'audit.json'),JSON.stringify(report,null,2))
  console.log(report)
  if(path.dirname(tmp)===os.tmpdir()&&path.basename(tmp).startsWith('pi-audit-'))fs.rmSync(tmp,{recursive:true,force:true})
}
