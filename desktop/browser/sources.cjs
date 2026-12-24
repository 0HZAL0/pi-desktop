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
