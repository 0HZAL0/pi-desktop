// Internal test helper. Never touches app.getPath('userData').
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {createMarket}=require('../desktop/plugin-market.cjs')
const source=require('../desktop/plugin-source.cjs')
const app=path.resolve(__dirname,'..')
const id='computer-use'
module.exports=async function install({execPath=process.versions.electron?
  path.join(app,'node_modules','node-win-'+process.arch,'bin','node.exe'):process.execPath}={}){
  // Keep Node resolution independent of the source workspace's node_modules.
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pi-cu-install-'))
  const config={root,execPath,source:source(app,true),version:require('../package.json').version,approve:async()=>true}
  const first=createMarket(config)
  const catalog=await first.refresh()
  if(catalog.error)throw Error(catalog.error)
  await first.act(id,'install')
  assert.equal(first.enabled(id),false)
  await first.act(id,'enable')
  const store=createMarket(config)
  const dir=await store.open(id)
  const state=JSON.parse(fs.readFileSync(path.join(root,'plugins',id,'state.json')))
  const {sha256:digest,version}=JSON.parse(state.current.payload).items.find(p=>p.id===id)
  assert.equal(version,path.basename(dir))
  return {store,dir,version,digest,async close(){
    await store.act(id,'disable')
    await store.act(id,'uninstall',async()=>'clear')
    assert.equal(store.snapshot().items.find(p=>p.id===id).installed,false)
    fs.rmSync(root,{recursive:true,force:true,maxRetries:3})
  }}
}
