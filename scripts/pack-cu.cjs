// The development CLI uses an ephemeral key. Release builds supply a signing callback.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {pack,hash,validVersion}=require('../desktop/plugin-format.cjs')
const root=path.resolve(__dirname,'..')
const source=path.join(root,'plugins','computer-use')
const encode=obj=>Buffer.from(JSON.stringify(obj,null,2))
const id='computer-use'
async function bundle(version){
  if(!validVersion(version)||process.platform!=='win32'||process.arch!=='x64')throw Error('仅支持已验证的 Windows x64 版本')
  const entries=[],licenses=[]
  const info={id,version,api:1,arch:'x64'}
  entries.push(['plugin-info.json',encode(info)])
  const required=['worker.mjs','browser.mjs','canvas.mjs','shape-edit.mjs','navigation.mjs','load-guard.mjs',
    'guard.cjs','session.mjs','viewport.mjs','profile.mjs','wordpad.mjs','excel.mjs','excel-fixture.ps1',
    'scratch.mjs','fields.mjs','pointer.mjs']
  for(const file of required){
    const bytes=fs.readFileSync(path.join(source,file))
    entries.push([file,file==='browser.mjs'?Buffer.from(bytes.toString().replace('../../desktop/attachment-ocr.cjs','./attachment-ocr.cjs')):bytes])
  }
  entries.push(['attachment-ocr.cjs',fs.readFileSync(path.join(root,'desktop','attachment-ocr.cjs'))])
  entries.push(['LICENSE',fs.readFileSync(path.join(root,'LICENSE'))])
  for(const file of ['Cua-MIT.txt','MPL-2.0.txt','UniFFI-MPL.txt','SOURCES.txt'])
    entries.push(['notices/'+file,fs.readFileSync(path.join(source,'notices',file))])
  function dep(name,base=source){
    const prefix='node_modules/'+name
    const location=path.join(base,prefix)
    const meta=JSON.parse(fs.readFileSync(path.join(location,'package.json'),'utf8'))
    licenses.push({name,version:meta.version,license:meta.license,source:meta.repository?.url||meta.homepage})
    function walk(rel){
      for(const ent of fs.readdirSync(path.join(location,rel),{withFileTypes:true})){
        const item=rel+ent.name
        if(item.endsWith('.map')||item.endsWith('.d.ts')||['.bin','.git','node_modules'].includes(ent.name))continue
        if(name==='koffi'&&/^(doc|vendor)(\/|$)/.test(item))continue
        if(name==='koffi'&&item.startsWith('src/')&&!ent.isDirectory()&&!item.endsWith('.cjs'))continue
        if(ent.isDirectory())walk(item+'/')
        else if(ent.isFile())entries.push([prefix+'/'+item,fs.readFileSync(path.join(location,item))])
        else throw Error('依赖含链接 '+item)
      }
    }
    walk('')
  }
  for(const name of ['playwright-core','pngjs','@trycua/cua-driver','@trycua/cua-driver-win32-x64-msvc',
    '@ubjs/core','@ubjs/node','@ubjs/node-win32-x64-msvc'])dep(name)
  dep('koffi',root)
  dep('@koromix/koffi-win32-x64',root)
  entries.push(['THIRD-PARTY.json',encode(licenses)])
  const {bytes,indexHash}=await pack(entries)
  const item={...info,name:'Computer Use',publisher:'Pi Desktop',minApp:'2.0.5',maxApp:'2.99.99',
    description:'查看网页、核对两个标签页，在独立的 Windows 测试文档中整理资料。',
    permissions:['读取指定网页','网页截图与本机 OCR','操作指定测试窗口','保存专用浏览器资料'],
    changes:'显示蓝色操作指针，核对网页来源和跨应用写入结果，画布撤销后不再返回旧结果。',
    file:id+'-'+version+'-x64.piplug',sha256:hash(bytes),size:bytes.length,indexHash}
  return {item,bytes}
}
async function build(dir,version,sign){
  const {item,bytes}=await bundle(version)
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(path.join(dir,item.file),bytes)
  const published=Date.now()
  const payload=JSON.stringify({published,expires:published+30*86400000,items:[item]})
  const signature=(await sign(Buffer.from(payload))).toString('base64')
  fs.writeFileSync(path.join(dir,'market.json'),encode({payload,signature}))
  return item
}
module.exports={bundle,build}
if(require.main===module){
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519')
  const dir=path.join(root,'dist','plugin-feed')
  build(dir,process.argv[2]||require('../plugins/computer-use/package.json').version,
    data=>crypto.sign(null,data,privateKey)).then(item=>{
    const file=path.join(dir,'dev-key.pem')
    if(fs.existsSync(file)){
      const key=fs.readFileSync(file)
      fs.writeFileSync(path.join(dir,'dev-key-'+hash(key).slice(0,16)+'.pem'),key)
    }
    fs.writeFileSync(file,publicKey.export({type:'spki',format:'pem'}))
    console.log('本机测试目录',dir,item.name,item.version,item.size)
  }).catch(e=>{console.error(e.message);process.exitCode=1})
}
