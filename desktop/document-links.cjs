// Store only local locators. Neither document bodies nor source paths go into the index.
const {createHash}=require('node:crypto')
function identity(doc){
  return createHash('sha256').update(JSON.stringify([doc.updatedAt||doc.at||0,doc.body,doc.sections])).digest('hex')
}
function open(items,{key,stamp,left,right,action,length}){
  const doc=items.find(t=>t.doc&&t.id===key)
  if(!doc)throw Error('原文档已移除或不在当前范围内')
  const versions=[doc,...doc.revisions||[]]
  const index=versions.findIndex(v=>identity(v)===stamp)
  if(index<0)throw Error('引用版本已不可用，请在知识库中查看当前文档')
  const original=versions[index],sections=original.sections||[['',original.body]]
  if(!Number.isInteger(left)||!Number.isInteger(right)||left<0||right<0||!sections[left])throw Error('引用位置无效')
  const [,source]=sections[left],blocks=source.match(/[\s\S]{1,900}/gu)||[]
  if(!blocks[right])throw Error('引用段落不存在')
  if(!Number.isInteger(length)||length<=0||length>blocks[right].length)throw Error('引用长度无效')
  const pos=source.indexOf(blocks[right],blocks.slice(0,right).join('').length)
  let start=0
  for(let i=0;i<=left;i++){
    start=original.body.indexOf(sections[i][1],start)
    if(start<0)break
    if(i!==left)start+=sections[i][1].length
  }
  if(start>=0)start+=pos
  const latest=action==='latest',entry=latest?doc:original
  if(latest&&index)start=doc.body.indexOf(blocks[right].slice(0,length))
  return {title:entry.title,body:entry.body,start,length,version:entry.number||versions.length-(latest?0:index),
    total:doc.number||versions.length,changed:index>0,at:entry.updatedAt||entry.at||0}
}
module.exports={identity,open}
