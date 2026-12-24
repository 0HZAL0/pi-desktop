// Generates the signed catalog and package only. Publishing is a separate step.
const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const {spawnSync}=require('node:child_process')
const {build}=require('./pack-cu.cjs')
const {parseCatalog}=require('../desktop/plugin-format.cjs')
const config=path.resolve(__dirname,'../desktop/plugin-origin.json')
const url='https://raw.githubusercontent.com/0HZAL0/pi-desktop/plugin-market/'
const version=require('../plugins/computer-use/package.json').version

// Keep the signing key outside the checkout. Only encrypted bytes are persisted.
function dpapi(operation,input){
  const shell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe')
  const result=spawnSync(shell,['-NoProfile','-NonInteractive','-Command',
    "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;"+
    '$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());'+
    '[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::'+
    operation+"($b,$null,'CurrentUser')))"],{input:input.toString('base64'),windowsHide:true})
  if(result.status!==0||!result.stdout.length)throw Error('无法使用当前 Windows 用户的密钥保护服务')
  return Buffer.from(result.stdout.toString(),'base64')
}
async function main(){
  if(process.platform!=='win32'||process.arch!=='x64')throw Error('需要 Windows x64')
  const store=path.join(process.env.LOCALAPPDATA,'Pi Desktop Release','plugin-signing.dpapi')
  if(process.argv.includes('--init')){
    if(fs.existsSync(config)||fs.existsSync(store))throw Error('已有签名配置，不能覆盖')
    fs.mkdirSync(path.dirname(store),{recursive:true})
    const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519')
    fs.writeFileSync(store,dpapi('Protect',privateKey.export({format:'der',type:'pkcs8'})),{flag:'wx'})
    const keys=[publicKey.export({format:'pem',type:'spki'})]
    fs.writeFileSync(config,JSON.stringify({url,keys},null,2)+'\n',{flag:'wx'})
  }
  const {keys}=JSON.parse(fs.readFileSync(config,'utf8'))
  const key=crypto.createPrivateKey({key:dpapi('Unprotect',fs.readFileSync(store)),format:'der',type:'pkcs8'})
  const pem=crypto.createPublicKey(key).export({format:'pem',type:'spki'})
  if(!keys.includes(pem))throw Error('当前签名密钥与应用内置公钥不匹配')
  fs.mkdirSync(path.resolve(__dirname,'../dist'),{recursive:true})
  const output=fs.mkdtempSync(path.resolve(__dirname,'../dist/cu-release-'))
  const item=await build(output,version,data=>crypto.sign(null,data,key))
  const catalog=parseCatalog(JSON.parse(fs.readFileSync(path.join(output,'market.json'),'utf8')),pem)
  console.log(output,item.file,item.sha256,new Date(catalog.expires).toISOString())
}
main().catch(error=>{console.error(error.message);process.exitCode=1})
