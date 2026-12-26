// Assemble a temporary development tree with no CU code, tests, or cases.
const fs=require('node:fs')
const path=require('node:path')
const {spawnSync}=require('node:child_process')
const root=path.resolve(__dirname,'../..')
const live=process.argv.includes('--live')&&process.argv.includes('--scratch')
if(!live&&!process.argv.includes('--smoke'))throw Error('请选择 --smoke 或 --live --scratch')
const dist=path.join(root,'dist')
fs.mkdirSync(dist,{recursive:true})
const dir=fs.mkdtempSync(path.join(dist,'freefall-only-'))
try{
  function copy(name){
    fs.cpSync(path.join(root,name),path.join(dir,name),{recursive:true})
  }
  copy('desktop/desktop-agent')
  copy('desktop/provider-headers.cjs')
  copy('package.json')
  for(const file of ['host.mjs','worker.mjs','lock.mjs','runtime.mjs','edge.mjs','session.mjs','canvas.mjs','sheet.ps1',
      'control.mjs','selected.mjs','existing.ps1','existing.mjs','demo.cjs','launch.cjs','demo.html','demo.js','preload.cjs','isolation.mjs'])copy('prototypes/freefall/'+file)
  if(live){
    copy('dist/freefall-rust/target/release/pi-freefall.exe')
    copy('node_modules/@earendil-works/pi-coding-agent/dist/bundle')
    copy('node_modules/@earendil-works/pi-coding-agent/package.json')
    copy('node_modules/node-win-x64/bin/node.exe')
  }
  for(const name of ['desktop/cu','plugins/computer-use','scripts/cu-cases.cjs']){
    if(fs.existsSync(path.join(dir,name)))throw Error('独立性测试混入 CU')
  }
  const result=spawnSync(process.execPath,['prototypes/freefall/launch.cjs',...(live?['--live','--scratch']:['--smoke'])],
     {cwd:dir,stdio:'inherit',windowsHide:true})
  if(result.error)throw result.error
  process.exitCode=result.status??1
}finally{
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
}
