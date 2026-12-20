const fs=require('node:fs/promises'),path=require('node:path')
const {resolve}=require('./changes.cjs')
const {skip,kind}=require('./attachment-types.js')
// Only names are indexed. Reading a file requires a separate checked view operation.
async function list(root){
  const rows=[],pending=['']
  let count=0,partial=false
  while(pending.length){
    const parent=pending.shift()
    try{
      const dir=parent?resolve(root,parent):root
      for await(const t of await fs.opendir(dir)){
        if(++count>10000||rows.length>=3000)return {rows,partial:true}
        if(t.isSymbolicLink()||skip(t.name))continue
        const file=path.join(parent,t.name),dir=t.isDirectory()
        if(dir)pending.push(file)
        else if(!t.isFile()||kind(t.name)!=='text')continue
        rows.push({name:t.name,file,parent,dir})
      }
    }catch{partial=true}
  }
  rows.sort((a,b)=>Number(b.dir)-Number(a.dir)||a.file.localeCompare(b.file,'zh-CN',{numeric:true}))
  return {rows,partial}
}
module.exports={list}
