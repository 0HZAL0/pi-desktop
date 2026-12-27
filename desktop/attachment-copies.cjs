// Explicit local copies are independent of message history and provider requests.
const fs=require('node:fs'),path=require('node:path'),{randomUUID,createHash}=require('node:crypto')
const {kind}=require('./attachment-types.js')
const {same}=require('./attachment-history.cjs')
const mb=1024*1024,valid=/^[a-f0-9-]{36}\.copy$/
function copies({data,storage,current},args){
  if(!current||current.id!==args.id)throw Error('会话已切换')
  const dir=path.join(data,'attachment-copies')
  if(!fs.existsSync(dir)){
    if(args.op==='copies')return []
    fs.mkdirSync(dir,{mode:0o700})
  }
  const stat=fs.lstatSync(dir)
  if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('副本目录不可用')
  const all=fs.readdirSync(dir).filter(k=>valid.test(k))
  const file=k=>path.join(dir,k)
  const details=k=>{
    const s=fs.lstatSync(file(k))
    if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>32*mb)throw Error('无效副本')
    return s
  }
  if(args.op==='saveCopy'){
    const {name,bytes}=args
    if(typeof name!=='string'||name.length>512||/[\\/\x00-\x1f]/.test(name)||!kind(name)||kind(name)==='media'||
      !(bytes instanceof Uint8Array)||!bytes.length||bytes.length>10*mb)throw Error('仅支持 10 MB 以内的完整文档或图片')
    if(all.length>=100||all.reduce((sum,k)=>sum+details(k).size,0)+bytes.length*2>128*mb)throw Error('副本空间不足，请先清理')
    if(!storage.isEncryptionAvailable()||storage.getSelectedStorageBackend?.()==='basic_text')throw Error('本机加密存储不可用')
    const key=randomUUID()+'.copy'
    const {assistantId,folder,mode}=current
    const body=storage.encryptString(Buffer.from(bytes).toString('base64'))
    const hash=createHash('sha256').update(body).digest('hex')
    const meta=storage.encryptString(JSON.stringify({key,name,mode,assistantId,folder,hash,at:Date.now()}))
    const prefix=Buffer.alloc(4)
    prefix.writeUInt32LE(meta.length)
    fs.writeFileSync(file(key),Buffer.concat([prefix,meta,body]),{flag:'wx',mode:0o600})
    return key
  }
  function read(key,full=false){
    const stat=details(key)
    const fd=fs.openSync(file(key),'r')
    try{
      const prefix=Buffer.alloc(4)
      if(fs.readSync(fd,prefix)!==4)throw Error('副本损坏')
      const length=prefix.readUInt32LE()
      if(length>65536||length+4>=stat.size)throw Error('副本损坏')
      const meta=Buffer.alloc(length)
      if(fs.readSync(fd,meta)!==length)throw Error('副本损坏')
      const record=JSON.parse(storage.decryptString(meta))
      if(record.key!==key)throw Error('副本已变化')
      if(!same(record,current)&&args.all!==true)return null
      const {name,at,mode}=record
      const item={key,name,at,mode,copy:true}
      if(full){
        const body=fs.readFileSync(fd)
        if(createHash('sha256').update(body).digest('hex')!==record.hash)throw Error('副本已变化')
        item.bytes=Buffer.from(storage.decryptString(body),'base64')
      }
      return item
    }finally{fs.closeSync(fd)}
  }
  if(args.op==='copies')return all.flatMap(key=>{
    try{return read(key)||[]}catch{return args.all===true?[{key,name:'不可读取的副本',copy:true,broken:true}]:[]}
  }).sort((a,b)=>b.at-a.at)
  if(!all.includes(args.key))throw Error('副本已清理')
  if(args.op==='removeCopy'&&(args.all===true||read(args.key))){
    fs.unlinkSync(file(args.key))
    return true
  }
  if(args.op==='readCopy'){
    const result=read(args.key,true)
    if(result)return result
  }
  throw Error('副本不可用')
}
module.exports={copies}
