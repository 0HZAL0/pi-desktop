// Electron may keep Chromium cache files open until after its quit event.
const {spawnSync}=require('node:child_process')
const electron=require('electron')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'pi-ff-ui-'))
try{
  const entry=process.argv.includes('--drive-check')?'drive-check.cjs':
    process.argv.includes('--additional')?'additional.cjs':'demo.cjs'
  const result=spawnSync(electron,[path.join(__dirname,entry),...process.argv.slice(2)],{
    stdio:'inherit',windowsHide:true,env:{...process.env,PI_FF_SCRATCH:scratch}
  })
  if(result.error)throw result.error
  process.exitCode=result.status??1
}finally{
  fs.rmSync(scratch,{recursive:true,force:true,maxRetries:8})
}
