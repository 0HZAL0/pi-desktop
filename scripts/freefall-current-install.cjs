// Read-only access to the source desktop's enabled plugins. Never give the
// benchmark a profile path for cleanup or a way to change plugin state.
const fs=require('node:fs')
const path=require('node:path')
const {createMarket}=require('../desktop/plugin-market.cjs')
module.exports=function currentInstall(source,items){
  if(!process.argv.includes('--current-install'))return null
  if(!process.argv.includes('--scratch')||process.platform!=='win32')throw Error('仅限 Windows 专用测试窗口')
  const root=path.join(process.env.APPDATA,'Pi Desktop')
  for(const name of ['plugins','plugin-cache'])if(!fs.statSync(path.join(root,name)).isDirectory())throw Error('找不到已安装目录')
  const store=createMarket({root,source,version:require('../package.json').version})
  const pinned=new Map(items.map(item=>[item.id,item]))
  return {enabled:id=>pinned.has(id)&&store.enabled(id),async open(id){
    const pkg=pinned.get(id)
    if(!pkg)throw Error('未指定插件')
    const dir=await store.open(id)
    // open verifies the signed installed index and every file. Require the
    // identical index from the frozen feed, even if a version was reused.
    const {hash}=require('../desktop/plugin-format.cjs')
    if(dir!==path.join(root,'plugins',id,pkg.version)||hash(fs.readFileSync(path.join(dir,'.pi-index')))!==pkg.indexHash)
      throw Error('实际安装版本或文件与冻结包不一致')
    return dir
  }}
}
