const fs=require('node:fs/promises'),path=require('node:path')
const {unzipSync,strFromU8}=require('fflate')
const {XMLParser}=require('fast-xml-parser')
const parser=new XMLParser({ignoreAttributes:false,parseTagValue:false,removeNSPrefix:true,processEntities:false})
const array=x=>x==null?[]:Array.isArray(x)?x:[x]
function text(t){
  if(typeof t==='string')return t
  if(Array.isArray(t))return t.map(text).join('')
  if(t?.['#text'])return t['#text']
  return text(t?.t??t?.r??'')
}
function office(file){
  let total=0
  const entries=unzipSync(file.bytes,{filter:f=>{
    if(!/^(word\/document|xl\/(sharedStrings|worksheets\/sheet\d+))\.xml$/.test(f.name))return false
    if((total+=f.originalSize)>12000000)throw Error('文档解压后过大')
    return true
  }})
  const parse=k=>parser.parse(strFromU8(entries[k]))
  const doc='word/document.xml'
  if(entries[doc]){
    const body=parse(doc).document.body
    return array(body.p).map((p,i)=>['段落 '+(i+1),text(p)]).filter(([,s])=>s.trim())
  }
  const dict='xl/sharedStrings.xml'
  const shared=entries[dict]?array(parse(dict).sst.si).map(text):[]
  return Object.keys(entries).filter(k=>k.includes('worksheets/')).flatMap(k=>
    array(parse(k).worksheet.sheetData.row).map((r,i)=>[path.basename(k,'.xml')+' · 行 '+(r['@_r']||i+1),
      array(r.c).map(c=>c['@_t']==='s'?shared[+c.v]:text(c.is??c.v)).join(' | ')]))
}
async function pages(file){
  if(/\.(docx|xlsx)$/i.test(file.name))return office(file)
  if(/\.pdf$/i.test(file.name)){
    const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs')
    const task=getDocument({data:Uint8Array.from(file.bytes),isEvalSupported:false,disableFontFace:true,useSystemFonts:false})
    try{
      const doc=await task.promise,rows=[]
      if(doc.numPages>300)throw Error('单次最多 300 页')
      for(let n=1;n<=doc.numPages;n++){
        const page=await doc.getPage(n)
        rows.push(['第 '+n+' 页',(await page.getTextContent()).items.map(x=>x.str).join(' ')])
        page.cleanup()
      }
      return rows
    }finally{await task.destroy()}
  }
  const lines=file.bytes.toString('utf8').split(/\r?\n/)
  const rows=[]
  for(let i=0;i<lines.length;i+=25)rows.push(['行 '+(i+1)+'–'+Math.min(i+25,lines.length),lines.slice(i,i+25).join('\n')])
  return rows
}
async function directory(dir){
  const result=[]
  let size=0,count=0
  async function walk(base,depth){
    if(depth>10)return
    for(const item of await fs.readdir(base,{withFileTypes:true})){
      if(++count>5000)throw Error('文件过多，请选择更小的目录')
      if(item.name.startsWith('.')||item.isSymbolicLink()||['node_modules','build','dist','target','vendor'].includes(item.name))continue
      const file=path.join(base,item.name)
      if(item.isDirectory()){await walk(file,depth+1);continue}
      if(!item.isFile()||!/[.](js|jsx|ts|tsx|py|cpp|go|java|css|md|rs|c|h|cs|mjs|cjs)$/i.test(file))continue
      const stat=await fs.lstat(file)
      if(stat.nlink>1||stat.size>180000||stat.isSymbolicLink())continue
      if((size+=stat.size)>2000000)throw Error('代码总量超过 2 MB，请选择子目录')
      result.push({name:path.basename(dir)+'/'+path.relative(dir,file),bytes:await fs.readFile(file)})
    }
  }
  await walk(dir,0)
  return result
}
// Sparse local character n-gram vectors. No remote embeddings or indexing service.
function vector(value){
  const chars=value.toLowerCase().replace(/\s/g,'')
  const v=new Map()
  for(let i=0;i<chars.length;i++)for(const width of [1,2]){
    const key=chars.slice(i,i+width)
    v.set(key,(v.get(key)||0)+1)
  }
  const norm=Math.sqrt([...v.values()].reduce((sum,n)=>sum+n*n,0))||1
  for(const [k,n] of v)v.set(k,n/norm)
  return v
}
function rank(items,q,budget){
  const words=Array.from(new Intl.Segmenter('zh',{granularity:'word'}).segment(q.toLowerCase())).filter(w=>w.isWordLike).slice(0,60).map(w=>w.segment)
  const query=vector(q.slice(0,600)),parts=[]
  for(const t of items.filter(t=>t.on)){
    for(const [index,section] of (t.sections||[['',t.body]]).entries()){
      const [location,source]=section
      for(const [part,block] of (source.match(/[\s\S]{1,900}/gu)||[]).entries()){
        const value=(t.title+' '+block).toLowerCase()
        const keyword=words.filter(w=>value.includes(w)).length
        let cosine=0
        if(words.length){
          const v=vector(value)
          for(const [k,n] of query)cosine+=n*(v.get(k)||0)
        }
        if(keyword||cosine>.14||!words.length||!t.doc)parts.push({key:t.id+'-'+index+'-'+part,title:t.title,location,block,doc:t.doc,score:keyword+cosine})
      }
    }
  }
  const rows=[]
  for(const p of parts.sort((a,b)=>b.score-a.score)){
    const text='['+[p.title,p.location].filter(Boolean).join(' · ')+']\n'+p.block
    rows.push({...p,text:text.slice(0,budget)})
    budget-=text.length+2
    if(budget<=0||rows.length===40)break
  }
  return rows
}
module.exports={pages,directory,rank,vector}
