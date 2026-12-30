const fs=require('node:fs'),path=require('node:path')
const {execFileSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const pkg=require('../package.json')
if(process.platform!=='win32'||process.arch!=='x64')throw Error('请在 Windows x64 环境构建')
const root=path.resolve(__dirname,'..')
const out=path.join(root,'dist','portable',process.argv.includes('--candidate')?'candidate-'+pkg.version:pkg.version)
fs.mkdirSync(out,{recursive:true})
const stage=fs.mkdtempSync(path.join(out,'..','build-'))
const product='Pi-Desktop-Portable'
const folder=path.join(stage,product),app=path.join(folder,'App')
const config=structuredClone(pkg.build)
config.appId+='.portable'
config.directories={output:stage}
config.files=config.files.filter(f=>f!=='pi.cmd'&&f!=='!desktop/portable/**/*')
config.extraMetadata={main:'desktop/portable/entry.cjs',portable:true,name:'pi-desktop-portable',productName:'Pi Desktop Portable'}
config.win.target='dir'
config.win.executableName='Pi Desktop'
const configFile=path.join(stage,'portable.json')
fs.writeFileSync(configFile,JSON.stringify(config,null,2))
execFileSync(process.execPath,[require.resolve('electron-builder/cli.js'),'--win','dir','--x64','--publish','never','--config',configFile],
  {cwd:root,stdio:'inherit'})
fs.mkdirSync(folder)
fs.renameSync(path.join(stage,'win-unpacked'),app)
const resources=path.join(app,'resources','app')
const built=require(path.join(resources,'package.json'))
if(built.version!==pkg.version||built.portable!==true||built.main!==config.extraMetadata.main||
  !fs.existsSync(path.join(resources,built.main))||fs.existsSync(path.join(resources,'pi.cmd'))||
  fs.existsSync(path.join(app,'Uninstall Pi Desktop.exe')))throw Error('便携版入口或内容检查失败')
for(const file of ['Pi Desktop.exe','resources/app/desktop/cu/bin/PiWindow.exe','resources/app/node_modules/node-win-x64/bin/node.exe',
  'resources/app/node_modules/@koromix/koffi-win32-x64/win32_x64/koffi.node',
  'resources/app/node_modules/@earendil-works/pi-tui/native/win32/prebuilds/win32-x64/win32-platform.node']){
  const fd=fs.openSync(path.join(app,file),'r')
  const header=Buffer.alloc(64),pe=Buffer.alloc(6)
  try{
    fs.readSync(fd,header,0,64,0)
    fs.readSync(fd,pe,0,6,header.readUInt32LE(60))
    if(header.readUInt16LE()!==0x5a4d||pe.readUInt32LE()!==0x4550||pe.readUInt16LE(4)!==0x8664)throw Error('架构错误 · '+file)
  }finally{fs.closeSync(fd)}
}
fs.copyFileSync(path.join(root,'docs','portable-guide.txt'),path.join(folder,'使用说明.txt'))
require('./portable-eject.cjs').bundle(folder)
const name=product+'-x64.zip'
const temp=path.join(stage,name)
async function archive(){
  const seven=await require('app-builder-lib/out/toolsets/7zip').getPath7za()
  require('./portable-python.cjs').bundle(seven,app)
  require('./portable-git.cjs').bundle(seven,app)
  execFileSync(seven,['a','-tzip','-mx=5','-mcu=on',temp,product],{cwd:stage,stdio:'inherit'})
  execFileSync(seven,['t',temp],{cwd:stage,stdio:'inherit'})
  const hash=createHash('sha256').update(fs.readFileSync(temp)).digest('hex')
  fs.renameSync(temp,path.join(out,name))
  fs.writeFileSync(path.join(out,'SHA256SUMS.txt'),hash+'  '+name+'\n')
  console.log('ZIP',path.join(out,name),hash,'\nApp',app)
}
archive().catch(error=>{console.error(error);process.exitCode=1})
