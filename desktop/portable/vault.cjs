const fs=require('node:fs')
const {randomBytes,randomUUID,scrypt,createCipheriv,createDecipheriv,timingSafeEqual}=require('node:crypto')
const derive=require('node:util').promisify(scrypt)

// Keep the old file intact until the replacement has reached disk.
function replace(file,bytes){
  const temp=file+'.'+randomUUID()+'.tmp'
  try{
    fs.writeFileSync(temp,bytes,{flag:'wx',mode:0o600,flush:true})
    fs.renameSync(temp,file)
  }finally{fs.rmSync(temp,{force:true})}
}
function seal(key,bytes,domain){
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',key,iv)
  cipher.setAAD(Buffer.from(domain))
  const body=Buffer.concat([cipher.update(bytes),cipher.final()])
  return Buffer.concat([iv,cipher.getAuthTag(),body])
}
function open(key,bytes,domain){
  if(bytes.length<28)throw Error('加密数据不完整')
  const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12))
  cipher.setAAD(Buffer.from(domain))
  cipher.setAuthTag(bytes.subarray(12,28))
  return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()])
}
const format='PiUSB1'
async function withPassword(password,salt,fn){
  if(typeof password!=='string'||password.length>512||(password.length<8&&!/^[0-9]{4,6}$/.test(password)))
    throw Error('请输入 4～6 位数字或 8 到 512 个字符的便携密码')
  const key=await derive(password,salt,32,{N:65536,r:8,p:1,maxmem:128*1024*1024})
  try{return fn(key)}finally{key.fill(0)}
}
async function wrap(file,password,key){
  const salt=randomBytes(16)
  return withPassword(password,salt,k=>replace(file,Buffer.concat([Buffer.from(format),salt,seal(k,key,format)])))
}
async function read(file,password){
  const bytes=fs.readFileSync(file)
  if(bytes.length!==82||bytes.toString('ascii',0,6)!==format)throw Error('密码文件损坏，请恢复备份')
  return withPassword(password,bytes.subarray(6,22),k=>{
    try{return open(k,bytes.subarray(22),format)}
    catch{throw Error('便携密码不正确或密码文件损坏')}
  })
}
async function unlock(file,password,create=false){
  let key
  if(create){
    if(fs.existsSync(file))throw Error('已有密码文件，请重新启动')
    key=randomBytes(32)
    await wrap(file,password,key)
  }else key=await read(file,password)
  const active=()=>{if(!key)throw Error('便携版已锁定');return key}
  const encryptString=value=>seal(active(),Buffer.from(value,'utf8'),'PiUSB1.data')
  const decryptString=value=>open(active(),value,'PiUSB1.data').toString('utf8')
  return {
    isEncryptionAvailable:()=>!!key,isAsyncEncryptionAvailable:async()=>!!key,encryptString,decryptString,
    encryptStringAsync:async value=>encryptString(value),
    decryptStringAsync:async value=>({result:decryptString(value)}),
    async change(oldPassword,next){
      const original=await read(file,oldPassword)
      try{
        if(!timingSafeEqual(original,active()))throw Error('密码文件已变更，请重新启动')
        await wrap(file,next,active())
      }finally{original.fill(0)}
    },
    close(){key?.fill(0);key=null}
  }
}
module.exports={unlock,replace}
