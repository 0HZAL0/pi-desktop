const fs=require('node:fs/promises'),path=require('node:path')
const {office}=require('./attachment-docs.cjs')
async function pages(file){
  if(/\.(docx|xlsx|pptx)$/i.test(file.name))return office(file)
  if(/\.pdf$/i.test(file.name)){
    // Text extraction needs no canvas. The legacy build loads a native Skia
    // binding eagerly and can crash Electron when a parsing worker exits.
    const {getDocument}=await import('pdfjs-dist/build/pdf.mjs')
    const assets=path.dirname(require.resolve('pdfjs-dist/package.json'))
    const task=getDocument({data:Uint8Array.from(file.bytes),isEvalSupported:false,disableFontFace:true,useSystemFonts:false,
      standardFontDataUrl:path.join(assets,'standard_fonts')+path.sep,cMapUrl:path.join(assets,'cmaps')+path.sep,cMapPacked:true})
    try{
      const doc=await task.promise,rows=[]
      let total=0
      if(doc.numPages>300)throw Error('单次最多 300 页')
      for(let n=1;n<=doc.numPages;n++){
        const page=await doc.getPage(n)
        const body=(await page.getTextContent()).items.map(x=>(x.str||'')+(x.hasEOL?'\n':'')).join(' ')
        if((total+=body.length)>4000000)throw Error('PDF 正文超过 400 万字，请拆分文件')
        rows.push(['第 '+n+' 页',body])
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
async function directory(dir,skipped){
  const result=[]
  let size=0,count=0
  async function walk(base,depth){
    if(depth>10)return
    let entries
    try{entries=await fs.readdir(base,{withFileTypes:true})}
    catch(error){
      if(!skipped||!depth)throw error
      skipped.push({name:path.relative(dir,base),reason:'无法读取子目录'})
      return
    }
    for(const item of entries){
      if(++count>5000)throw Error('文件过多，请选择更小的目录')
      if(item.name.startsWith('.')||item.isSymbolicLink()||['node_modules','build','dist','target','vendor'].includes(item.name))continue
      const file=path.join(base,item.name)
      if(item.isDirectory()){await walk(file,depth+1);continue}
      if(!item.isFile()||!/[.](js|jsx|ts|tsx|py|cpp|go|java|css|md|rs|c|h|cs|mjs|cjs|txt|csv|json|pdf|docx|xlsx)$/i.test(file))continue
      const name=path.basename(dir)+'/'+path.relative(dir,file)
      try{
        const stat=await fs.lstat(file)
        if(stat.nlink>1||stat.isSymbolicLink()||!stat.isFile())continue
        if(stat.size>(/\.(pdf|docx|xlsx)$/i.test(file)?16000000:180000)){
          skipped?.push({name,reason:'超过单文件上限'})
          continue
        }
        if(size+stat.size>16000000)throw Error('资料总量超过 16 MB，请选择子目录')
        const bytes=await fs.readFile(file)
        if(bytes.length!==stat.size)throw Error('文件已变化')
        size+=bytes.length
        result.push({name,bytes})
      }catch(error){
        if(!skipped)throw error
        skipped.push({name,reason:'无法读取或超过本批 16 MB 上限'})
      }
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
function rank(items,q,budget,byDocument=false){
  const words=Array.from(new Intl.Segmenter('zh',{granularity:'word'}).segment(q.toLowerCase())).filter(w=>w.isWordLike).slice(0,60).map(w=>w.segment)
  const query=vector(q.slice(0,600)),parts=[]
  for(const t of items.filter(t=>t.on)){
    const stamp=t.doc&&t.id?require('./document-links.cjs').identity(t):null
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
        if(keyword||cosine>.14||!words.length||!t.doc)parts.push({key:t.id+'-'+index+'-'+part,title:t.title,location,block,...(stamp?{citation:{key:t.id,stamp,left:index,right:part,title:t.title,location}}:{}),doc:t.doc,score:keyword+cosine})
      }
    }
  }
  const rows=[],seen=new Set()
  for(const p of parts.sort((a,b)=>b.score-a.score)){
    const unique=byDocument?p.citation?.key:p.block
    if(seen.has(unique))continue
    seen.add(unique)
    const text='['+[p.title,p.location].filter(Boolean).join(' · ')+']\n'+p.block
    const clipped=text.slice(0,budget).replace(/[\uD800-\uDBFF]$/,'')
    const length=clipped.length-(text.length-p.block.length)
    if(p.citation){
      if(length>0)p.citation.length=length
      else delete p.citation
    }
    rows.push({...p,text:clipped})
    budget-=text.length+2
    if(budget<=0||rows.length===40)break
  }
  return rows
}
module.exports={pages,directory,rank,vector}
