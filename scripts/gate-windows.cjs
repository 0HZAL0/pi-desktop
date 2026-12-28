// Windows-only offline checks. The one temporary link is never installed or launched.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(process.argv.includes('--mcp-sample')){
  const lines=require('node:readline').createInterface({input:process.stdin})
  lines.on('line',raw=>{
    const {id,method,params}=JSON.parse(raw)
    if(!id)return
    const result=method==='initialize'?{protocolVersion:'2025-06-18',capabilities:{tools:{}}}:
      method==='tools/list'?{tools:[{name:'localEcho',inputSchema:{type:'object'}}]}:
      {content:[{type:'text',text:params.arguments.text}]}
    console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
  })
  return
}
const {app,shell}=require('electron')
const base=path.resolve('dist/release-gate')
fs.mkdirSync(base,{recursive:true})
const x64Dir=process.argv.find(a=>a.startsWith('--x64-dir='))?.slice(10)
const temp=fs.mkdtempSync(path.join(base,'windows-'))
app.setPath('userData',temp)
app.whenReady().then(async()=>{
  assert.equal(process.platform,'win32')
  const pkg=require('../package.json')
  const prior=JSON.parse(require('node:child_process').execFileSync('git',['show','90e8cb3:package.json'],{encoding:'utf8',windowsHide:true}))
  for(const p of ['name','productName'])assert.equal(prior[p],pkg[p])
  for(const p of ['oneClick','perMachine','allowElevation','allowToChangeInstallationDirectory'])assert.equal(prior.build.nsis[p],pkg.build.nsis[p])
  assert.equal(prior.build.appId,pkg.build.appId)
  console.log('PASS v1.6 and v2 product identity, install scope, elevation and directory flags')
  const link=path.join(temp,'隔离快捷方式.lnk')
  try{
    for(const [arch,platform] of x64Dir?[['x64','win-unpacked']]:[['x64','win-unpacked'],['arm64','win-arm64-unpacked']]){
      const cwd=x64Dir?path.resolve(x64Dir):path.resolve('dist/preflight-build',arch,platform)
      const target=path.join(cwd,'Pi Desktop.exe'),icon=path.join(cwd,'resources/icon.ico')
      assert.ok(fs.existsSync(target))
      assert.ok(fs.readFileSync(icon).equals(fs.readFileSync('build/icon.ico')))
      const iconImage=await app.getFileIcon(target,{size:'large'})
      assert.ok(!iconImage.isEmpty())
      const details={target,cwd,icon,iconIndex:0,appUserModelId:pkg.build.appId,description:'离线验收'}
      assert.ok(shell.writeShortcutLink(link,arch==='x64'?'create':'replace',details))
      const read=shell.readShortcutLink(link)
      for(const key of Object.keys(details))assert.equal(read[key],details[key],key)
      console.log('PASS',arch,'temporary .lnk target, icon, AppID and Unicode path, icon dimensions',iconImage.getSize())
    }
  }finally{if(fs.existsSync(link))fs.unlinkSync(link)}
  const root=path.resolve(x64Dir||'dist/preflight-build/x64/win-unpacked','resources/app')
  const {studio}=require(path.join(root,'desktop/studio.cjs'))
  const c={mode:0,id:'temporary'}
  const api=studio({library:{},root:temp,owner:()=>c,save(){},test:false})
  const call=(op,params={})=>api.resources({id:c.id,key:'mcp',op,...params})
  const spec=await call('add',{command:path.join(root,'node_modules/node-win-x64/bin/node.exe'),args:JSON.stringify([__filename,'--mcp-sample'])})
  const server=spec.mcp[0].id
  await call('toggle',{value:server})
  const url=spec.mcp[0].url
  const tools=await call('tools',{server,url})
  assert.equal(tools[0].title,'localEcho')
  const sample={server,url,tool:'localEcho',args:JSON.stringify({text:'离线测试'})}
  await assert.rejects(call('tools',sample),/授权/)
  await call('permission',{server,url,tool:'localEcho',value:true})
  assert.match((await call('tools',sample))[0].body,/离线测试/)
  await call('toggle',{value:server})
  await assert.rejects(call('tools',sample),/授权/)
  console.log('PASS actual packaged x64 Node process, stdio MCP discovery, before/after grant and disable')
  app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
