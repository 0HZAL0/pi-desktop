// Sign the local catalog only. Preserve existing packages and keys for rollback.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {hash,parseCatalog}=require('../desktop/plugin-format.cjs')

module.exports=function publishDevelopment(dir,{item,bytes},{replace=false}={}){
  fs.mkdirSync(dir,{recursive:true})
  const catalog=path.join(dir,'market.json'),key=path.join(dir,'dev-key.pem')
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519')
  let items=[]
  if(fs.existsSync(catalog)){
    const old=fs.readFileSync(key)
    items=parseCatalog(JSON.parse(fs.readFileSync(catalog)),old).items.filter(i=>i.id!==item.id)
    for(const i of items)if(hash(fs.readFileSync(path.join(dir,i.file)))!==i.sha256)throw Error('原有插件摘要不符')
    fs.writeFileSync(path.join(dir,'dev-key-'+hash(old).slice(0,16)+'.pem'),old)
  }
  const file=path.join(dir,item.file)
  if(!replace&&fs.existsSync(file)&&hash(fs.readFileSync(file))!==item.sha256)throw Error('同版本包已存在，请递增开发版本')
  fs.writeFileSync(file,bytes)
  const published=Date.now()
  const payload=JSON.stringify({published,expires:published+30*86400000,items:[...items,item]})
  const signature=crypto.sign(null,Buffer.from(payload),privateKey).toString('base64')
  fs.writeFileSync(key,publicKey.export({format:'pem',type:'spki'}))
  fs.writeFileSync(catalog,JSON.stringify({payload,signature}))
  return item
}
