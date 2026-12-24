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
module.exports=async context=>{if(context.electronPlatformName==='win32'&&context.arch===1)build()}
if(require.main===module)build()
