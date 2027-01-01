const fs=require('node:fs'),path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const {isDeepStrictEqual}=require('node:util')
const digest=value=>createHash('sha256').update(value).digest('hex')
const bytes=value=>Buffer.byteLength(JSON.stringify(value))
const marker='pi-knowledge-v1'
function pack(notes,encodeBlob){
  const contents=new Map()
  function encode(row){
    const {body,sections,revisions,...rest}=row
    if(typeof body!=='string')throw Error('缺少知识库正文')
    const data={body,sections}
    const json=JSON.stringify(data),hash=digest(json)
    if(!contents.has(hash))contents.set(hash,encodeBlob?encodeBlob(hash,json):data)
    return {...rest,blob:hash,...(revisions?{revisions:revisions.map(encode)}:{})}
  }
  const rows=notes.map(t=>t.doc?encode(t):t)
  return {rows,pool:Object.fromEntries(contents)}
}
function size(notes){
  const {rows,pool}=pack(notes.filter(t=>t.doc))
  return rows.length?bytes(rows)+bytes(pool):0
}
function check(dir){
  if(typeof dir!=='string'||process.platform==='win32'&&!/^[A-Za-z]:[\\/]/.test(dir)||!path.isAbsolute(dir)||path.resolve(dir)!==dir||path.relative(dir,fs.realpathSync(dir))||
    !fs.lstatSync(dir).isDirectory()||fs.lstatSync(dir).isSymbolicLink())throw Error('知识库位置不可用或包含链接')
}
function read(dir,name,hash){
  check(dir)
  if(!/^pi-knowledge-[a-f0-9]{64}\.json$/.test(name)||name!=='pi-knowledge-'+hash+'.json')throw Error('知识库文件标识无效')
  const file=path.join(dir,name),stat=fs.lstatSync(file)
  if(!stat.isFile()||stat.nlink!==1||stat.size>256*1024*1024)throw Error('知识库文件不可用')
  const data=fs.readFileSync(file)
  if(digest(data)!==hash)throw Error('知识库完整性检查失败，未覆盖原数据')
  return data
}
function hydrate(db){
  const store=db.documentStore
  if(!store)return
  if(store.type!==marker)throw Error('知识库存储格式不支持')
  const pool=store.dir?JSON.parse(read(store.dir,store.name,store.hash)):store.pool
  const decode=row=>{
    const {blob,revisions,...rest}=row
    const data=pool?.[blob]
    if(typeof data?.body!=='string'||digest(JSON.stringify(data))!==blob)throw Error('知识库内容校验失败')
    return {...rest,...structuredClone(data),...(revisions?{revisions:revisions.map(decode)}:{})}
  }
  db.notes=(db.notes||[]).map(t=>t.doc?decode(t):t)
  db.documentStore={type:marker,dir:store.dir||'',...(store.dir?{name:store.name,hash:store.hash}:{})}
}
// JSON records can be edited in place, including nested revision sections.
// Copy the structure for comparison, sharing immutable strings with the DB.
function snapshot(value){
  if(!value||typeof value!=='object')return value
  if(Array.isArray(value))return value.map(snapshot)
  return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,snapshot(v)]))
}
const comma=Buffer.from(','),close=Buffer.from(']}'),closePool=Buffer.from('}}}')
function inlineIndex(db,cache){
  const {notes,documentStore,...rest}=db
  const pooled=!!documentStore
  const header=JSON.stringify(rest).slice(0,-1)
  const parts=[Buffer.from(header+(header==='{'?'':',')+'"notes":[')]
  const blobs=new Map(),next=new Map()
  // Reuse the exact UTF-8 representation that was hashed, including when a
  // title edit or a newly inserted duplicate moves a blob to a different row.
  const previous=new Map()
  if(pooled&&cache)for(const entry of cache.values()){
    for(const [hash,bytes] of entry.contents)previous.set(hash,bytes)
  }
  const encode=(hash,json)=>blobs.get(hash)||previous.get(hash)||Buffer.from('"'+hash+'":'+json)
  let retained=0
  for(const [i,row] of notes.entries()){
    if(i)parts.push(comma)
    if(!row?.doc){
      parts.push(Buffer.from(JSON.stringify(row)??'null'))
      continue
    }
    let entry=cache?.get(row.id)
    if(!entry||entry.pooled!==pooled||!isDeepStrictEqual(entry.value,row)){
      const {rows,pool}=pooled?pack([row],encode):{rows:[row],pool:{}}
      const bytes=Buffer.from(JSON.stringify(rows[0]))
      entry={pooled,value:snapshot(row),bytes,contents:Object.entries(pool)}
    }
    parts.push(entry.bytes)
    retained+=entry.bytes.length
    for(const [hash,bytes] of entry.contents){
      if(!blobs.has(hash))retained+=bytes.length
      blobs.set(hash,bytes)
    }
    if(retained<=64*1024*1024)next.set(row.id,entry)
  }
  if(pooled){
    parts.push(Buffer.from('],"documentStore":{"type":"'+marker+'","dir":"","pool":{'))
    let first=true
    for(const bytes of blobs.values()){
      if(!first)parts.push(comma)
      parts.push(bytes)
      first=false
    }
    parts.push(closePool)
  }else parts.push(close)
  return {parts,next}
}
// Keep the existing temp-file + atomic rename contract without concatenating
// large buffers. A short write must never publish a truncated index.
function writeIndex(file,parts){
  const tmp=file+'.'+randomUUID()+'.tmp'
  const fd=fs.openSync(tmp,'wx',0o600)
  try{
    try{
      for(let i=0;i<parts.length;i+=128){
        const chunk=parts.slice(i,i+128)
        let n=fs.writevSync(fd,chunk)
        for(const part of chunk){
          if(n<part.length)fs.writeFileSync(fd,part.subarray(n))
          n=Math.max(0,n-part.length)
        }
      }
    }finally{fs.closeSync(fd)}
    fs.renameSync(tmp,file)
  }catch(error){
    try{fs.unlinkSync(tmp)}catch{}
    throw error
  }
}
function create(db,index,write,writeParts){
  let last=db.documentStore&&{...db.documentStore}
  const docs=()=> (db.notes||[]).filter(t=>t.doc)
  let cached,inline
  function remember(rows){
    cached={docs:snapshot(docs()),rows:rows.filter(t=>t.doc)}
  }
  function save(ordinary=false){
    const store=db.documentStore
    if(!store?.dir&&db.notes?.some(t=>t?.doc)){
      const {parts,next}=inlineIndex(db,inline)
      if(writeParts)writeParts(parts)
      else write(Buffer.concat(parts))
      inline=next
      cached=null
      last=store&&{type:marker,dir:''}
      return
    }
    inline=null
    if(!store)return write(JSON.stringify(db))
    const dir=store.dir
    if(ordinary&&dir&&cached&&last?.dir===dir&&store.hash===last.hash&&
        isDeepStrictEqual(cached.docs,docs())){
      let i=0
      return write(JSON.stringify({...db,notes:db.notes.map(t=>t.doc?cached.rows[i++]:t)}))
    }
    const packed=pack(db.notes||[])
    const {rows,pool}=packed
    const descriptor={type:marker,dir}
    let created
    if(dir){
      check(dir)
      const raw=Buffer.from(JSON.stringify(pool)),hash=digest(raw)
      if(last?.dir===dir&&last.hash!==hash)read(dir,last.name,last.hash)
      if(raw.length>256*1024*1024)throw Error('知识库文件过大')
      const name='pi-knowledge-'+hash+'.json',file=path.join(dir,name)
      if(!fs.existsSync(file)){
        const tmp=path.join(dir,randomUUID()+'.tmp')
        try{
          fs.writeFileSync(tmp,raw,{flag:'wx',mode:0o600,flush:true})
          try{fs.linkSync(tmp,file)}catch(e){
            if(!['ENOTSUP','ENOSYS','EPERM'].includes(e.code))throw e
            fs.copyFileSync(tmp,file,fs.constants.COPYFILE_EXCL)
          }
          created=file
        }finally{fs.rmSync(tmp,{force:true})}
      }
      try{
        if(!read(dir,name,hash).equals(raw))throw Error('知识库迁移校验失败')
      }catch(e){if(created)fs.rmSync(created,{force:true});throw e}
      Object.assign(descriptor,{hash,name})
    }else descriptor.pool=pool
    try{write(JSON.stringify({...db,notes:rows,documentStore:descriptor}))}
    catch(e){
      if(created)fs.rmSync(created,{force:true})
      throw e
    }
    if(dir)remember(rows)
    else cached=null
    if(dir)Object.assign(store,{hash:descriptor.hash,name:descriptor.name})
    const old=last
    last=descriptor
    // Only retire a verified generation written by this process in the same private directory.
    if(old?.dir&&old.dir===dir&&old.hash!==descriptor.hash){
      try{read(dir,old.name,old.hash);fs.unlinkSync(path.join(dir,old.name))}catch{}
    }
  }
  function restoreInline(){
    const old=db.documentStore
    delete db.documentStore
    try{save()}catch(e){if(old)db.documentStore=old;throw e}
    last=null
    return true
  }
  function migrate(parent){
    const old=db.documentStore
    let dir=''
    if(parent){
      if(process.platform==='win32'&&!/^[A-Za-z]:[\\/]/.test(parent))throw Error('请选择本机目录')
      check(parent)
      dir=fs.mkdtempSync(path.join(parent,'Pi-Knowledge-'))
      check(dir)
    }
    db.documentStore={type:marker,dir}
    try{save()}catch(e){
      if(old)db.documentStore=old
      else delete db.documentStore
      if(dir)try{fs.rmdirSync(dir)}catch{}
      throw e
    }
    return dir
  }
  function report(){
    const dir=db.documentStore?.dir
    const data=dir&&last?.dir===dir?read(dir,last.name,last.hash).length:0
    return {dir:dir||'',enabled:!!db.documentStore,fileBytes:data,indexBytes:fs.existsSync(index)?fs.statSync(index).size:0}
  }
  if(last?.dir&&docs().every(t=>typeof t.body==='string'))remember(pack(docs()).rows)
  return {save,migrate,report,restoreInline}
}
module.exports={create,hydrate,size,pack,writeIndex}
