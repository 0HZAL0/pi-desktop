const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const {spawnSync}=require('node:child_process')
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
function readSigningKey(store){
  const bytes=dpapi('Unprotect',fs.readFileSync(store))
  try{return crypto.createPrivateKey({key:bytes,format:'der',type:'pkcs8'})}
  finally{bytes.fill(0)}
}
module.exports={dpapi,readSigningKey}
