// Bounded, read-only hints for local development pages. No paths supplied by HTML are opened.
const fs=require('node:fs/promises'),path=require('node:path')
async function candidates(folder,item){
  if(!folder)return []
  const queue=[''],matches=[],start=Date.now()
  const needles=[item.text?.slice(0,80),...item.classes.split(/\s+/)].filter(x=>x?.length>=5&&x.length<100).slice(0,6)
  const hints=item.source.map(s=>s.replace(/\\/g,'/').split('/').pop().split(':')[0])
  let files=0,bytes=0
  while(queue.length&&files<500&&bytes<8e6&&Date.now()-start<1400){
    const dir=queue.shift()
    for(const d of await fs.readdir(path.join(folder,dir),{withFileTypes:true}).catch(()=>[])){
      if(d.isSymbolicLink()||d.name.startsWith('.')||['node_modules','vendor','coverage','target'].includes(d.name))continue
      const rel=path.join(dir,d.name),full=path.join(folder,rel)
      if(d.isDirectory()){if(queue.length<120)queue.push(rel);continue}
      if(!d.isFile()||!/\.(jsx?|tsx?|html|vue|svelte|[sc]css|map)$/i.test(d.name))continue
      if(++files>500||bytes>8e6||Date.now()-start>1400)break
      const stat=await fs.lstat(full).catch(()=>null)
      if(!stat?.isFile()||stat.size>1500000)continue
      bytes+=stat.size
      const body=await fs.readFile(full,'utf8').catch(()=>'')
      function score(source,name,map){
        if(typeof source!=='string'||typeof name!=='string')return
        const hit=needles.filter(n=>source.includes(n))
        const metadata=hints.includes(path.basename(name))
        if(!metadata&&!hit.length)return
        const index=hit.length?source.indexOf(hit[0]):-1
        matches.push({file:name.replace(/[?#].*/,'').slice(-180),line:index>=0?source.slice(0,index).split('\n').length:undefined,
          map,metadata,score:(metadata?6:0)+hit.length+(hit.includes(item.text?.slice(0,80))?3:0)})
      }
      if(!d.name.endsWith('.map'))score(body,rel)
      else try{
        const m=JSON.parse(body)
        if(m.version===3&&Array.isArray(m.sourcesContent))m.sourcesContent.slice(0,200).forEach((s,i)=>score(s,m.sources[i],rel))
      }catch{}
    }
  }
  return matches.sort((a,b)=>b.score-a.score).slice(0,5)
}
module.exports={candidates}

// Resolve only already present, uniquely named project maps. Never fetch a URL
// or use a path supplied by a document as a local filesystem path.
async function mapFrames(folder,logs){
  const frames=logs.flatMap(row=>row.stack||[]).filter(f=>f.path&&Number.isInteger(f.line)).slice(0,40)
  if(!folder||!frames.length)return logs
  const files=new Map(),wanted=new Set(frames.map(f=>path.posix.basename(f.path)+'.map'))
  const queue=[''],start=Date.now()
  let count=0,total=0
  while(queue.length&&count<1200&&Date.now()-start<800){
    const rel=queue.shift()
    for(const entry of await fs.readdir(path.join(folder,rel),{withFileTypes:true}).catch(()=>[])){
      if(entry.isSymbolicLink()||entry.name.startsWith('.')||entry.name==='node_modules')continue
      if(++count>1200)break
      const child=path.join(rel,entry.name)
      if(entry.isDirectory()&&queue.length<100)queue.push(child)
      if(entry.isFile()&&wanted.has(entry.name))files.set(entry.name,files.has(entry.name)?null:child)
    }
  }
  if(queue.length||count>1200)return logs
  for(const [name,rel] of files){
    if(!rel)continue
    try{
      const file=path.join(folder,rel),stat=await fs.lstat(file)
      if(!stat.isFile()||stat.size>1500000||(total+=stat.size)>5000000)continue
      const map=new (require('node:module').SourceMap)(JSON.parse(await fs.readFile(file,'utf8')))
      for(const f of frames){
        if(path.posix.basename(f.path)+'.map'!==name)continue
        const src=map.findEntry(f.line-1,f.column-1)
        if(src?.originalSource)f.candidate={map:rel,file:src.originalSource.split(/[?#]/)[0].slice(-150),line:src.originalLine+1,column:src.originalColumn+1}
      }
    }catch{}
  }
  return logs
}
module.exports.mapFrames=mapFrames
