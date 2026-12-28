// Local Windows certificate store only. Never upload automatically.
const {build,Platform,Arch}=require('electron-builder')
const {execFileSync}=require('node:child_process')
const path=require('node:path')
const fs=require('node:fs')
const pkg=require('../package.json')
async function main(){
  const certificateSha1=process.env.PI_SIGN_THUMBPRINT?.trim().toUpperCase()
  if(process.platform!=='win32'||!/^[A-F0-9]{40}$/.test(certificateSha1||''))
    throw Error('Set PI_SIGN_THUMBPRINT to the Windows publisher certificate thumbprint')
  process.chdir(path.resolve(__dirname,'..'))
  if(!process.argv[2])throw Error('Supply a verified unpacked v2.1.0 directory to test the upgrade')
  const previous=path.resolve(process.argv[2])
  const dir='signed-'+pkg.version+'-'+Date.now()
  process.env.PI_SIGN_THUMBPRINT=certificateSha1
  await build({targets:Platform.WINDOWS.createTarget('nsis',Arch.x64),publish:'never',
    config:{...pkg.build,forceCodeSigning:true,directories:{...pkg.build.directories,output:'dist/'+dir+'/x64'},
      win:{...pkg.build.win,signtoolOptions:{certificateSha1,signingHashAlgorithms:['sha256']}}}})
  const base=path.join('dist',dir)
  const run=(...args)=>execFileSync(process.execPath,args,{stdio:'inherit'})
  run('scripts/check-settings-package.cjs',base,'--x64-layout')
  run('scripts/gate-updates.cjs',base,previous,'--x64-layout')
  execFileSync(process.execPath,['scripts/check-installers.cjs','x64','--signed'],
    {stdio:'inherit',env:{...process.env,PI_BUILD_DIR:dir}})
  const read=file=>JSON.parse(fs.readFileSync(path.join(base,file)))
  const audit=read('x64/signed-audit.json')
  if(!audit.signatureVerified||read('payloads.json')[0].digest!==audit.sha256)
    throw Error('Installer changed during release verification')
  console.log('Verified signed candidate for manual Windows acceptance:',base,audit.sha256)
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
