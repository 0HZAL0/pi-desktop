// Safety tests exercise native module hooks (including takeover callbacks)
// inside the same installed payload. Never fall back to the source directory.
const {pathToFileURL}=require('node:url')
const path=require('node:path'),fs=require('node:fs')
const market=require('../desktop/plugin-market.cjs')
const source=require('../desktop/plugin-source.cjs')
const {parseCatalog,hash}=require('../desktop/plugin-format.cjs')
module.exports=async function installedModules(){
  const base=path.resolve(__dirname,'..'),feed=source(base,true)
  // Koffi keeps its native module mapped until process exit. launch.cjs
  // removes its private profile after Electron exits. Keep standalone audit
  // installs with the candidate logs, separate from Pi's actual profile.
  const parent=process.versions.electron?process.env.PI_FF_SCRATCH:path.join(base,'dist/freefall-runs')
  fs.mkdirSync(parent,{recursive:true})
  const root=fs.mkdtempSync(path.join(parent,'pi-ff-safety-'))
  const close=()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:5})
  try{
    const pkg=parseCatalog(JSON.parse(fs.readFileSync(path.join(feed.local,'market.json'))),
      fs.readFileSync(path.join(feed.local,'dev-key.pem'))).items.find(i=>i.id==='freefall')
    const execPath=path.join(base,'node_modules/node-win-x64/bin/node.exe')
    const current=require('./freefall-current-install.cjs')(feed,[pkg])
    const store=current||market.createMarket({root,source:feed,version:require('../package.json').version,execPath,approve:async()=>true})
    if(!current){
      await store.refresh()
      await store.act('freefall','install')
      await store.act('freefall','enable')
    }
    const dir=await store.open('freefall')
    const installed={version:pkg.version,sha256:pkg.sha256,worker:hash(fs.readFileSync(path.join(dir,'worker.mjs'))),...(current&&{profile:'current'})}
    const load=name=>import(pathToFileURL(path.join(dir,name)).href)
    return {installed,load,close(){if(process.platform!=='win32')close()}}
  }catch(e){close();throw e}
}
