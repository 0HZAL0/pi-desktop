const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const {promisify}=require('node:util')
const gzip=promisify(require('node:zlib').gzip)
const gunzip=promisify(require('node:zlib').gunzip)
const limit=96*1024*1024
const validId=id=>typeof id==='string'&&/^[a-z][a-z0-9-]{1,39}$/.test(id)&&!reserved.test(id)
const reserved=/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
const validVersion=v=>typeof v==='string'&&/^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/.test(v)
const hash=b=>crypto.createHash('sha256').update(b).digest('hex')
function compare(a,b){
  if(!validVersion(a)||!validVersion(b))throw Error('无效版本号')
  const x=a.split('.'),y=b.split('.')
  for(let i=0;i<3;i++)if(+x[i]!==+y[i])return +x[i]- +y[i]
  return 0
}
function parseCatalog(envelope,key){
  const {payload,signature}=envelope
  if(typeof payload!=='string'||payload.length>250000||typeof signature!=='string'||signature.length>200||
    !crypto.verify(null,Buffer.from(payload),key,Buffer.from(signature,'base64')))throw Error('插件目录签名不正确')
  const {published,expires,items}=JSON.parse(payload)
  if(!Number.isSafeInteger(published)||!Number.isSafeInteger(expires)||published>Date.now()+300000||
    expires<=published||!Array.isArray(items)||items.length>80)throw Error('无效的插件清单')
  const ids=new Set()
  for(const item of items){
    const {id,version,minApp,maxApp,api,arch,permissions,size,sha256,indexHash}=item
    if(!validId(id)||ids.has(id)||![version,minApp,maxApp].every(validVersion)||compare(minApp,maxApp)>0||
      !Number.isSafeInteger(api)||!['x64','arm64'].includes(arch)||!Number.isSafeInteger(size)||size<=0||size>limit||
      ![sha256,indexHash].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v))||
      ![item.name,item.publisher,item.description,item.changes].every(v=>typeof v==='string'&&v.length>0&&v.length<=500)||
      !Array.isArray(permissions)||permissions.length>16||!permissions.every(p=>typeof p==='string'&&p.length&&p.length<=60)||
      item.file!==id+'-'+version+'-'+arch+'.piplug')throw Error('插件清单字段无效')
    ids.add(id)
  }
  return {published,expires,items}
}
function checkedFiles(list){
  if(!Array.isArray(list)||!list.length||list.length>6000)throw Error('包文件数量超限')
  const names=new Set(),folders=new Set()
  let total=0
  for(const entry of list){
    const {name,size,digest}=entry
    if(Object.keys(entry).sort().join(',')!=='digest,name,size'||typeof name!=='string'||name.length>220||
      name.split('/').some(s=>!s||!/^[-+@_a-zA-Z0-9. ]+$/.test(s)||/[ .]$/.test(s)||reserved.test(s))||
      !Number.isSafeInteger(size)||size<0||!(/^[0-9a-f]{64}$/.test(digest)))throw Error('插件包路径或文件类型无效')
    const lower=name.toLowerCase()
    if(names.has(lower)||folders.has(lower))throw Error('插件内文件重名')
    const parents=lower.split('/')
    while(parents.length>1){
      parents.pop()
      if(names.has(parents.join('/')))throw Error('插件内目录冲突')
      folders.add(parents.join('/'))
    }
    names.add(lower)
    if((total+=size)>limit)throw Error('插件解包超限')
  }
  if(!list.some(e=>e.name==='worker.mjs'))throw Error('缺少插件入口')
  return total
}
// A package contains a length-prefixed, signed-by-digest index and plain file
// bytes. It has no link, device, executable mode, or external path records.
async function pack(entries){
  const list=entries.map(([name,b])=>({name,size:b.length,digest:hash(b)}))
  checkedFiles(list)
  const index=Buffer.from(JSON.stringify(list)),size=Buffer.alloc(4)
  size.writeUInt32BE(index.length)
  const bytes=await gzip(Buffer.concat([size,index,...entries.map(([,b])=>b)]))
  return {bytes,indexHash:hash(index)}
}
async function unpack(bytes,item,dest,signal){
  if(bytes.length!==item.size||hash(bytes)!==item.sha256)throw Error('插件下载大小或摘要不符')
  const data=await gunzip(bytes,{maxOutputLength:limit+2*1024*1024})
  signal.throwIfAborted()
  const end=4+data.readUInt32BE(0)
  const index=data.subarray(4,end)
  if(end>2*1024*1024||hash(index)!==item.indexHash)throw Error('文件索引不符')
  const files=JSON.parse(index)
  if(checkedFiles(files)+end!==data.length)throw Error('插件包内容不完整')
  let offset=end
  for(const f of files){
    signal.throwIfAborted()
    const b=data.subarray(offset,offset+=f.size)
    if(hash(b)!==f.digest)throw Error('包内文件校验失败')
    const target=path.join(dest,f.name)
    await fs.promises.mkdir(path.dirname(target),{recursive:true})
    await fs.promises.writeFile(target,b,{flag:'wx'})
  }
  await fs.promises.writeFile(path.join(dest,'.pi-index'),index,{flag:'wx'})
}
function directory(root){
  if(fs.lstatSync(root).isSymbolicLink()||!fs.statSync(root).isDirectory())throw Error('插件目录无效')
  return root
}
async function validate(dir,item){
  directory(dir)
  const index=path.join(dir,'.pi-index')
  if(!fs.lstatSync(index).isFile()||fs.statSync(index).size>2*1024*1024)throw Error('插件索引无效')
  const data=await fs.promises.readFile(index)
  if(hash(data)!==item.indexHash)throw Error('插件索引校验失败')
  const list=JSON.parse(data)
  checkedFiles(list)
  const expected=new Map(list.map(f=>[f.name,f]))
  async function walk(relative=''){
    for(const entry of await fs.promises.readdir(path.join(dir,relative),{withFileTypes:true})){
      const name=relative+entry.name
      if(name==='.pi-index')continue
      if(entry.isDirectory()){await walk(name+'/');continue}
      const f=expected.get(name)
      if(!entry.isFile()||!f)throw Error('插件目录含未知文件或链接')
      const file=path.join(dir,name)
      if((await fs.promises.stat(file)).size!==f.size||hash(await fs.promises.readFile(file))!==f.digest)
        throw Error('插件文件校验失败，请重新安装')
      expected.delete(name)
    }
  }
  await walk()
  if(expected.size)throw Error('插件文件缺失')
}
module.exports={validId,validVersion,compare,parseCatalog,pack,unpack,validate,hash,directory,checkedFiles}
