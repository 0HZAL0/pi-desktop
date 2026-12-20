const fs=require('node:fs'),path=require('node:path')
const {execFileSync}=require('node:child_process')

function bundle(folder){
  const compiler=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe')
  const exe=path.join(folder,'App','PiEject.exe')
  const sources=['UsbTarget','Blockers','Eject'].map(name=>path.join(__dirname,'usb-eject',name+'.cs'))
  execFileSync(compiler,['/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
    '/win32icon:'+path.resolve(__dirname,'../build/icon.ico'),'/out:'+exe,...sources],{windowsHide:true,stdio:'inherit'})
  fs.copyFileSync(exe,path.join(folder,'一键安全弹出U盘.exe'),fs.constants.COPYFILE_EXCL)
}
module.exports={bundle}
