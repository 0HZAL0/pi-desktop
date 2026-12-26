const fs=require('node:fs'),path=require('node:path')
const {pack,hash,validVersion}=require('../desktop/plugin-format.cjs')
const root=path.resolve(__dirname,'..')
const read=name=>fs.readFileSync(path.join(root,name))
async function bundle(version='0.3.3'){
  if(!validVersion(version)||process.platform!=='win32'||process.arch!=='x64')throw Error('需要 Windows x64')
  const info={id:'freefall',api:1,arch:'x64',version}
  const entries=[['plugin-info.json',Buffer.from(JSON.stringify(info))],['worker.mjs',read('plugins/freefall/worker.mjs')],
    ['pages.mjs',read('plugins/freefall/pages.mjs')],
    ['pi-freefall.exe',read('dist/freefall-rust/target/release/pi-freefall.exe')],
    ['process-group.cjs',read('desktop/desktop-agent/process-group.cjs')],['LICENSE',read('LICENSE')],
    ['notices/freefall-MIT.txt',read('dist/freefall-rust/LICENSE')],
    ['notices/THIRD_PARTY_NOTICES.md',read('dist/freefall-rust/THIRD_PARTY_NOTICES.md')],
    ['notices/upstream.lock',read('prototypes/freefall/native/upstream.lock')]]
  for(const name of ['control.mjs','runtime.mjs','lock.mjs','existing.mjs','existing.ps1','selected.mjs','edge.mjs','canvas.mjs','release.mjs']){
    const source=read('prototypes/freefall/'+name).toString()
      .replaceAll('../../desktop/desktop-agent/process-group.cjs','./process-group.cjs')
      .replaceAll('../../dist/freefall-rust/target/release/pi-freefall.exe','./pi-freefall.exe')
    entries.push([name,Buffer.from(source)])
  }
  for(const dep of ['koffi','@koromix/koffi-win32-x64']){
    const dir='node_modules/'+dep+'/'
    for(const file of fs.readdirSync(path.join(root,dir),{recursive:true,withFileTypes:true})){
      if(!file.isFile())continue
      const name=path.relative(root,path.join(file.parentPath,file.name)).replaceAll('\\','/')
      if(/\/(doc|vendor|test)\//.test(name)||name.includes('/src/')&&!(/\.c?js$/.test(name)))continue
      entries.push([name,read(name)])
    }
  }
  const {bytes,indexHash}=await pack(entries)
  const item={...info,name:'FreeFall',publisher:'Pi Desktop',minApp:require('../package.json').version,maxApp:'2.99.99',
    description:'在聊天中汇总多个已选窗口，向 Excel 追加记录，或依次填写记事本和浏览器。',
    permissions:['列出本机支持的窗口','在本机预览选定内容','发送确认文字给模型','后台填写空白目标','跨窗口发送授权来源并按序填写','汇总授权摘录到聊天记录','向 Excel 已有数据下方追加','读取所选 VS Code 编辑区','打开限定站点的隔离 Edge 页面'],
    changes:'记事本绑定时检查正文是否就绪，短暂读取失败时复核原窗口并仅读取重试。配套源码版优化 Excel 测试启动等待与纯数字价格指令。',
    file:'freefall-'+version+'-x64.piplug',size:bytes.length,sha256:hash(bytes),indexHash}
  return {item,bytes}
}
// Local only. Keep older public keys for installed tickets and rollback.
async function develop(dir,version){
  return require('./plugin-development.cjs')(dir,await bundle(version))
}
module.exports={bundle,develop}
if(require.main===module)develop(path.join(root,'dist/plugin-feed'),process.argv[2])
  .then(item=>console.log(item.file,item.size)).catch(e=>{console.error(e.message);process.exitCode=1})
