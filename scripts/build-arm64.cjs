// Keep the host Electron and compiler tools separate from the ARM64 payload.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {createHash}=require('node:crypto')
const {execFileSync}=require('node:child_process')
const pkg=require('../package.json')
const root=path.resolve(__dirname,'..')
const output=path.join(root,'dist',process.env.PI_BUILD_DIR||(process.env.PI_PREVIEW_BUILD?'preview-build':''),'arm64')
const version=pkg.devDependencies.electron
const archive='electron-v'+version+'-win32-arm64.zip'

function checkArm64(file){
  const fd=fs.openSync(file,'r')
  try{
    const header=Buffer.alloc(64),pe=Buffer.alloc(6)
    fs.readSync(fd,header,0,64,0)
    fs.readSync(fd,pe,0,6,header.readUInt32LE(60))
    if(header.readUInt16LE(0)!==0x5a4d||pe.readUInt32LE(0)!==0x4550||pe.readUInt16LE(4)!==0xaa64)
      throw Error('Expected a Windows ARM64 binary: '+file)
  }finally{fs.closeSync(fd)}
}

function stagedManifest(){
  const build={...pkg.build,directories:{output},electronVersion:version}
  // The x64-only helper is not built in the isolated ARM64 project.
  // electron-builder resolves the hook module before it can check the arch.
  if(build.beforePack==='./scripts/build-cu-admin.cjs')delete build.beforePack
  delete build.electronDist
  return {...pkg,build}
}

function build(dir){
  // Stage the same explicit resources as the x64 build, including new guides.
  const resources=pkg.build.files.filter(file=>!file.startsWith('!')&&!file.includes('*'))
  for(const file of ['desktop',pkg.build.win.icon,...resources,'package-lock.json'])
    fs.cpSync(path.join(root,file),path.join(dir,file),{recursive:true,
      filter:src=>src!==path.join(root,'desktop/cu/bin/PiWindow.exe')})
  const staged=stagedManifest()
  // Never reuse an x64 developer's node_modules/electron/dist.
  if(process.env.PI_ARM64_ELECTRON_ZIP){
    const zip=path.resolve(process.env.PI_ARM64_ELECTRON_ZIP)
    const hash=createHash('sha256').update(fs.readFileSync(zip)).digest('hex')
    if(hash!==require('electron/checksums.json')[archive])throw Error('Electron ARM64 checksum mismatch')
    staged.build.electronDist=zip
  }
  fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify(staged,null,2))
  const run=(...args)=>execFileSync(process.execPath,args,{cwd:dir,stdio:'inherit'})
  run(process.env.npm_execpath,'ci','--cpu=arm64','--os=win32','--omit=dev','--include=optional',
    '--ignore-scripts','--no-audit','--no-fund','--prefer-offline')
  const binaries=['node-win-arm64/bin/node.exe','@koromix/koffi-win32-arm64/win32_arm64/koffi.node',
    '@earendil-works/pi-tui/native/win32/prebuilds/win32-arm64/win32-platform.node']
  for(const file of binaries)checkArm64(path.join(dir,'node_modules',file))
  run(require.resolve('electron-builder/cli.js'),'--win','nsis','--arm64','--publish','never')
  const app=path.join(output,'win-arm64-unpacked')
  checkArm64(path.join(app,'Pi Desktop.exe'))
  for(const file of binaries)checkArm64(path.join(app,'resources/app/node_modules',file))
}

module.exports={stagedManifest}
if(require.main===module){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-desktop-arm64-'))
  try{build(dir)}finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})}
}
