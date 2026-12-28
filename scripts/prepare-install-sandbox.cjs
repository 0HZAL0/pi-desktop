/* Prepare a read-only Windows Sandbox input folder. Never execute an installer on the host. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const assert=require('node:assert/strict')
const [prior,next]=process.argv.slice(2)
if(!prior||!next)throw Error('Expected two x64 build directories with audit.json')
const root=fs.mkdtempSync(path.resolve('dist','sandbox-check-'))
const source=path.join(root,'input')
fs.mkdirSync(source)
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const manifest=[prior,next].map((dir,i)=>{
  const audit=JSON.parse(fs.readFileSync(path.join(dir,'audit.json')))
  assert.equal(audit.arch,'x64')
  const file=path.join(source,'setup'+i+'.exe')
  fs.copyFileSync(path.join(dir,'Pi-Desktop-Setup-x64.exe'),file)
  assert.equal(hash(file),audit.sha256)
  const desktop='resources/app/desktop'
  const base=path.join(dir,'win-unpacked',desktop)
  const sources=fs.readdirSync(base,{recursive:true,withFileTypes:true}).filter(entry=>entry.isFile())
    .map(entry=>path.relative(base,path.join(entry.parentPath,entry.name)).replaceAll('\\','/')).sort()
  assert.equal(sources.length,audit.files,'Desktop payload count does not match audit')
  const files=['Pi Desktop.exe','resources/app/package.json',...sources.map(name=>desktop+'/'+name)]
  return {version:audit.version,sha256:audit.sha256,files:files.map(name=>({name,sha256:hash(path.join(dir,'win-unpacked',name))}))}
})
assert.notEqual(manifest[0].sha256,manifest[1].sha256)
assert.notDeepEqual(manifest[0].files,manifest[1].files)
fs.writeFileSync(path.join(source,'manifest.json'),JSON.stringify(manifest))
fs.copyFileSync(path.join(__dirname,'sandbox-check.ps1'),path.join(source,'check.ps1'))
const host=source.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
fs.writeFileSync(path.join(root,'Pi-Install.wsb'),`<Configuration>
  <Networking>Disable</Networking>
  <ClipboardRedirection>Disable</ClipboardRedirection>
  <MappedFolders><MappedFolder><HostFolder>${host}</HostFolder><SandboxFolder>C:\\PiCheck</SandboxFolder><ReadOnly>true</ReadOnly></MappedFolder></MappedFolders>
  <LogonCommand><Command>powershell.exe -NoProfile -NoExit -ExecutionPolicy RemoteSigned -File C:\\PiCheck\\check.ps1</Command></LogonCommand>
</Configuration>`)
console.log(root)
