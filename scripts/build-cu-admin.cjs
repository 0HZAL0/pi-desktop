// Compile from the host sources at build time. No runtime compilation as admin.
const path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const {execFileSync}=require('node:child_process')
function build(){
  if(process.platform!=='win32')throw Error('管理员窗口辅助程序需要 Windows 构建环境')
  const net=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319')
  const root=path.resolve(__dirname,'../desktop/cu')
  const out=path.join(root,'bin','PiWindow.exe')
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
  build()
  const dir=path.resolve(__dirname,'../dist/recovery-x64')
  fs.mkdirSync(dir,{recursive:true})
  const exe=path.join(dir,'PiUpdateRecovery.exe')
  const source=path.join(dir,'UpdateRecovery.cs')
  const template=fs.readFileSync(path.join(__dirname,'UpdateRecovery.cs'),'utf8')
  fs.writeFileSync(source,template.replace(/HASH_(main\.cjs|ui\.js|index\.html)/g,(_,file)=>
    require('node:crypto').createHash('sha256').update(fs.readFileSync(path.resolve(__dirname,'../desktop',file))).digest('hex')))
  const desktop=path.resolve(__dirname,'../desktop')
  // A damaged installation can lack an old file that rollback will recreate.
  // Exclude every path shipped by the pinned release, even if missing on disk.
  const legacy=new Set(require('./desktop-2.1.0-x64.json').map(name=>name.toLowerCase()))
  if(legacy.size!==204||!legacy.has('context-window.js'))throw Error('Incomplete rollback baseline')
  const files=fs.readdirSync(desktop,{recursive:true,withFileTypes:true}).filter(t=>t.isFile())
    .map(t=>path.relative(desktop,path.join(t.parentPath,t.name)))
    .filter(name=>!legacy.has(name.split(path.sep).join('/').toLowerCase()))
    .filter(name=>!name.startsWith('portable'+path.sep)&&!name.endsWith('.test.cjs'))
  const manifest=path.join(dir,'desktop.txt')
  fs.writeFileSync(manifest,files.map(name=>require('node:crypto').createHash('sha256')
    .update(fs.readFileSync(path.join(desktop,name))).digest('hex')+' '+name).join('\n'))
  const compiler=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
  execFileSync(compiler,['/nologo','/target:winexe','/platform:x64','/optimize+','/out:'+exe,
    '/reference:System.Web.Extensions.dll','/resource:'+manifest+',desktop.txt',source],{windowsHide:true,stdio:'inherit'})
  await context.packager.signIf(exe)
  fs.copyFileSync(exe,path.join(context.outDir,'PiUpdateRecovery.exe'))
}
if(require.main===module)build()
