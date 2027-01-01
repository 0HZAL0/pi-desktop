// Compile from the host sources at build time. No runtime compilation as admin.
const path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const {execFileSync}=require('node:child_process')
function build(destination){
  if(process.platform!=='win32')throw Error('管理员窗口辅助程序需要 Windows 构建环境')
  const net=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319')
  const root=path.resolve(__dirname,'../desktop/cu')
  const out=destination||path.join(root,'bin','PiWindow.exe')
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'pi-window-'))
  const source=path.join(work,'PiWindow.cs')
  const imports=['System.IO','System.IO.Pipes','System.Diagnostics','System.Security.AccessControl','System.Security.Principal',
    'System.Text.RegularExpressions','System.Web.Script.Serialization'].map(n=>'using '+n+';').join('\n')
  const sources=['Window','Input','DragFile','DesktopState','Activity','Layout','Browser','Motion','Admin'].map(name=>fs.readFileSync(path.join(root,name+'.cs'),'utf8'))
  try{
    fs.mkdirSync(path.dirname(out),{recursive:true})
    fs.writeFileSync(source,'\uFEFF'+imports+'\n'+sources.join('\n'))
    execFileSync(path.join(net,'csc.exe'),['/nologo','/target:winexe','/platform:x64','/optimize+','/out:'+out,
      '/reference:System.Web.Extensions.dll',...['WindowsBase','UIAutomationClient','UIAutomationTypes'].map(n=>'/reference:'+path.join(net,'WPF',n+'.dll')),source],
      {windowsHide:true,stdio:'inherit'})
  }finally{fs.rmSync(source,{force:true});fs.rmdirSync(work)}
}
module.exports=async context=>{
  if(context.electronPlatformName!=='win32'||context.arch!==1)return
  // Each target owns its binaries. A concurrent portable build must not change
  // either the installer input or the developer's local helper.
  const desktop=path.join(context.appOutDir,'resources/app/desktop')
  const helper=path.join(desktop,'cu/bin/PiWindow.exe')
  build(helper)
  if(context.packager.appInfo.id.endsWith('.portable'))return
  const dir=path.join(context.outDir,'recovery-x64')
  fs.mkdirSync(dir,{recursive:true})
  fs.copyFileSync(helper,path.join(dir,'PiWindow.exe'))
  const exe=path.join(context.outDir,'PiUpdateRecovery.exe')
  const source=path.join(dir,'UpdateRecovery.cs')
  const template=fs.readFileSync(path.join(__dirname,'UpdateRecovery.cs'),'utf8')
  const version=require('../package.json').version
  if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('Expected a stable target version')
  fs.writeFileSync(source,template.replace('TARGET_VERSION',version).replace(/HASH_(main\.cjs|ui\.js|index\.html)/g,(_,file)=>
    require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(desktop,file))).digest('hex')))
  const baselines=require('./recovery-baselines.json')
  const resources=['/resource:'+path.join(__dirname,'recovery-baselines.json')+',baselines.json']
  const files=fs.readdirSync(desktop,{recursive:true,withFileTypes:true}).filter(t=>t.isFile())
    .map(t=>path.relative(desktop,path.join(t.parentPath,t.name)))
    .filter(name=>!name.startsWith('portable'+path.sep)&&!name.endsWith('.test.cjs'))
  for(const [previous,hashes] of Object.entries(baselines)){
    if(previous===version||!/^\d+\.\d+\.\d+$/.test(previous)||
      !Object.values(hashes).every(hash=>/^[0-9a-f]{64}$/.test(hash)))throw Error('Invalid recovery baseline')
    // Never retire a shared file recreated by the old installer, even if it was missing before upgrade.
    const legacy=new Set(require('./desktop-'+previous+'-x64.json').map(name=>name.toLowerCase()))
    if(legacy.size!==({'2.1.0':204,'2.2.0':285,'2.2.1':286,'2.2.2':287,'2.3.0':290})[previous]||!legacy.has('context-window.js'))throw Error('Incomplete rollback baseline')
    const additions=files.filter(name=>!legacy.has(name.split(path.sep).join('/').toLowerCase()))
    const manifest=path.join(dir,'desktop-'+previous+'.txt')
    fs.writeFileSync(manifest,additions.map(name=>require('node:crypto').createHash('sha256')
      .update(fs.readFileSync(path.join(desktop,name))).digest('hex')+' '+name).join('\n'))
    resources.push('/resource:'+manifest+','+path.basename(manifest))
  }
  const compiler=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
  execFileSync(compiler,['/nologo','/target:winexe','/platform:x64','/optimize+','/out:'+exe,
    '/reference:System.Web.Extensions.dll',...resources,source],{windowsHide:true,stdio:'inherit'})
  await context.packager.signIf(exe)
}
if(require.main===module)build()
