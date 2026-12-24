// Generates the signed catalog and package only. Publishing is a separate step.
const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const {dpapi,readSigningKey}=require('./market-signing-key.cjs')
const {build}=require('./pack-cu.cjs')
const {parseCatalog}=require('../desktop/plugin-format.cjs')
const config=path.resolve(__dirname,'../desktop/plugin-origin.json')
const url='https://raw.githubusercontent.com/0HZAL0/pi-desktop/plugin-market/'
const version=require('../plugins/computer-use/package.json').version

async function main(){
  if(process.platform!=='win32'||process.arch!=='x64')throw Error('需要 Windows x64')
  const store=path.join(process.env.USERPROFILE,'.pi-desktop-release','plugin-signing.dpapi')
  const legacy=path.join(process.env.LOCALAPPDATA,'Pi Desktop Release','plugin-signing.dpapi')
  if(process.argv.includes('--init')){
    if(fs.existsSync(config)||fs.existsSync(store)||fs.existsSync(legacy))throw Error('已有签名配置，不能覆盖')
    fs.mkdirSync(path.dirname(store),{recursive:true})
    const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519')
    fs.writeFileSync(store,dpapi('Protect',privateKey.export({format:'der',type:'pkcs8'})),{flag:'wx'})
    const keys=[publicKey.export({format:'pem',type:'spki'})]
    fs.writeFileSync(config,JSON.stringify({url,keys},null,2)+'\n',{flag:'wx'})
  }
  const {keys}=JSON.parse(fs.readFileSync(config,'utf8'))
  const key=readSigningKey(fs.existsSync(store)?store:legacy)
  const pem=crypto.createPublicKey(key).export({format:'pem',type:'spki'})
  if(!keys.includes(pem))throw Error('当前签名密钥与应用内置公钥不匹配')
  fs.mkdirSync(path.resolve(__dirname,'../dist'),{recursive:true})
  const output=fs.mkdtempSync(path.resolve(__dirname,'../dist/cu-release-'))
  const item=await build(output,version,data=>crypto.sign(null,data,key))
  const catalog=parseCatalog(JSON.parse(fs.readFileSync(path.join(output,'market.json'),'utf8')),pem)
  console.log(output,item.file,item.sha256,new Date(catalog.expires).toISOString())
}
main().catch(error=>{console.error(error.message);process.exitCode=1})
