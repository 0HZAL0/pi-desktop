/* Prepare a read-only Windows Sandbox input folder. Never execute an installer on the host. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const assert=require('node:assert/strict')
const [prior,next]=process.argv.slice(2)
if(!prior||!next)throw Error('Expected two x64 build directories with audit.json')
const {execFileSync}=require('node:child_process')
const baselines=require('./recovery-baselines.json')
const from=process.argv.find(v=>v.startsWith('--from-release-'))?.slice('--from-release-'.length)
if(from&&!Object.hasOwn(baselines,from))throw Error('Unsupported recovery baseline')
function unpackReleased(dir){
  const setup=path.join(dir,'Pi-Desktop-Setup-x64.exe')
  const released=baselines[from].installer
  assert.equal(hash(setup),released,'Unexpected installer for '+from)
  const dest=path.join(root,'previous')
  const extract=(file,...items)=>execFileSync(path.resolve('node_modules/electron-winstaller/vendor/7z-x64.exe'),
    ['x',file,'-o'+dest,'-y',...items],{windowsHide:true,stdio:'pipe'})
  extract(setup,'$PLUGINSDIR/app-64.7z')
  extract(path.join(dest,'$PLUGINSDIR','app-64.7z'),'Pi Desktop.exe','resources/app/package.json','resources/app/desktop/*')
  const pkg=JSON.parse(fs.readFileSync(path.join(dest,'resources/app/package.json')))
  assert.equal(pkg.version,from)
  for(const [file,expected] of Object.entries(baselines[from])){
    if(file!=='installer')assert.equal(hash(path.join(dest,file)),expected,file)
  }
  assert.equal(pkg.main,'desktop/main.cjs')
  return {arch:'x64',version:pkg.version,sha256:released,unpacked:dest}
}
const root=fs.mkdtempSync(path.resolve('dist','sandbox-check-'))
const source=path.join(root,'input')
fs.mkdirSync(source)
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const manifest=[prior,next].map((dir,i)=>{
  const audit=i===0&&from?unpackReleased(dir):JSON.parse(fs.readFileSync(path.join(dir,'audit.json')))
  const unpacked=audit.unpacked||path.join(dir,'win-unpacked')
  assert.equal(JSON.parse(fs.readFileSync(path.join(unpacked,'resources/app/package.json'))).version,audit.version)
  assert.equal(audit.arch,'x64')
  const file=path.join(source,'setup'+i+'.exe')
  fs.copyFileSync(path.join(dir,'Pi-Desktop-Setup-x64.exe'),file)
  assert.equal(hash(file),audit.sha256)
  const desktop='resources/app/desktop'
  const base=path.join(unpacked,desktop)
  const sources=fs.readdirSync(base,{recursive:true,withFileTypes:true}).filter(entry=>entry.isFile())
    .map(entry=>path.relative(base,path.join(entry.parentPath,entry.name)).replaceAll('\\','/')).sort()
  if(audit.unpacked)assert.deepEqual(sources,require('./desktop-'+from+'-x64.json'),'Rollback baseline differs from released x64 installer')
  if(!audit.unpacked)assert.equal(sources.length,audit.files,'Desktop payload count does not match audit')
  const files=['Pi Desktop.exe','resources/app/package.json',...sources.map(name=>desktop+'/'+name)]
  return {version:audit.version,sha256:audit.sha256,files:files.map(name=>({name,sha256:hash(path.join(unpacked,name))}))}
})
if(from){
  assert.match(manifest[1].version,/^\d+\.\d+\.\d+$/)
  const [major,minor,patch]=manifest[1].version.split('.').map(Number)
  const [a,b,c]=from.split('.').map(Number)
  assert.ok(major>a||major===a&&(minor>b||minor===b&&patch>c),'Expected an upgrade from '+from)
}
assert.notEqual(manifest[0].sha256,manifest[1].sha256)
assert.notDeepEqual(manifest[0].files,manifest[1].files)
fs.writeFileSync(path.join(source,'manifest.json'),JSON.stringify(manifest))
fs.copyFileSync(path.join(__dirname,'sandbox-check.ps1'),path.join(source,'check.ps1'))
// A fresh host can rebuild the absolute paths after transferring only input/
// and Prepare.ps1. Do not start Sandbox or install software on this host.
const config=(host,flags)=>`<Configuration>
  <Networking>Disable</Networking>
  <ClipboardRedirection>Disable</ClipboardRedirection>
  <MappedFolders><MappedFolder><HostFolder>${host}</HostFolder><SandboxFolder>C:\\PiCheck</SandboxFolder><ReadOnly>true</ReadOnly></MappedFolder></MappedFolders>
  <LogonCommand><Command>powershell.exe -NoProfile -NoExit -ExecutionPolicy RemoteSigned -File C:\\PiCheck\\check.ps1${flags}</Command></LogonCommand>
</Configuration>`
const host=source.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
let prepare=`$ErrorActionPreference = 'Stop'
$inputDir = Join-Path $PSScriptRoot 'input'
$folder = [System.Security.SecurityElement]::Escape($inputDir)
`
for(const file of ['setup0.exe','setup1.exe','manifest.json','check.ps1']){
  prepare+=`if ((Get-FileHash -LiteralPath (Join-Path $inputDir '${file}')).Hash -ne '${hash(path.join(source,file))}') { throw 'Changed or missing ${file}' }\n`
}
const scenarios=[['Pi-Fresh.wsb',' -FreshInstall'],['Pi-Install.wsb',''],['Pi-Interrupt.wsb',' -InterruptUpgrade']]
if(from)scenarios.push(['Pi-Interrupt-Copy.wsb',' -InterruptUpgrade -DuringCopy'])
for(const [file,flags] of scenarios){
  fs.writeFileSync(path.join(root,file),config(host,flags))
  prepare+=`$xml = @"\n${config('$folder',flags)}\n"@\n`
  prepare+=`Set-Content -LiteralPath (Join-Path $PSScriptRoot '${file}') -Encoding UTF8 -Value $xml\n`
}
fs.writeFileSync(path.join(root,'Prepare.ps1'),prepare)
console.log(root)
