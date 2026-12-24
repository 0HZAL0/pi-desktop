// Optional local cargo source for machines where cargo cannot reach the index.
// Only use the crates.io packages pinned in our generated Cargo.lock.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
export async function download(url){
  try{
    const r=await fetch(url,{signal:AbortSignal.timeout(45000)})
    if(!r.ok)throw Error('HTTP '+r.status)
    return Buffer.from(await r.arrayBuffer())
  }catch{
    if(!/^https:\/\/(?:raw\.githubusercontent\.com|static\.crates\.io)\/[\w./-]+$/.test(url))throw Error('无效的源码地址')
    return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      "$ErrorActionPreference='Stop';$data=(New-Object Net.WebClient).DownloadData('"+url+"');[Console]::OpenStandardOutput().Write($data,0,$data.Length)"],
      {maxBuffer:32*1024*1024,timeout:60000,windowsHide:true})
  }
}
export async function vendor(root,lock){
  const cache=path.join(root,'download')
  fs.mkdirSync(cache,{recursive:true})
  const entries=fs.readFileSync(lock,'utf8').split('[[package]]').filter(s=>s.includes('source ='))
  // Build a fresh tree from verified archives. Never trust an old extraction.
  const out=fs.mkdtempSync(path.join(root,'vendor-'))
  async function extract(){
    while(entries.length){
      const p=entries.shift()
      const name=/^name = "([\w-]+)"/m.exec(p)?.[1]
      const version=/^version = "([\w.+-]+)"/m.exec(p)?.[1]
      const checksum=/^checksum = "([0-9a-f]{64})"/m.exec(p)?.[1]
      if(!name||!version||!checksum||!p.includes('registry+https://github.com/rust-lang/crates.io-index'))throw Error('不支持的依赖')
      const id=name+'-'+version
      const file=path.join(cache,id+'.crate')
      if(!fs.existsSync(file)||sha(fs.readFileSync(file))!==checksum){
        const data=await download('https://static.crates.io/crates/'+name+'/'+id+'.crate')
        if(sha(data)!==checksum)throw Error('依赖摘要不符 '+id)
        fs.writeFileSync(file,data)
      }
      execFileSync('tar.exe',['-xf',file,'-C',out],{windowsHide:true})
      fs.writeFileSync(path.join(out,id,'.cargo-checksum.json'),JSON.stringify({package:checksum,files:{}}))
    }
  }
  const jobs=await Promise.allSettled(Array.from({length:5},extract))
  const failure=jobs.find(j=>j.status==='rejected')
  if(failure){
    fs.rmSync(out,{recursive:true,force:true})
    throw failure.reason
  }
  const cfg=path.join(out,'config.toml')
  fs.writeFileSync(cfg,'[source.crates-io]\nreplace-with="local"\n[source.local]\ndirectory='+JSON.stringify(out.replaceAll('\\','/'))+'\n')
  return {args:['--offline','--config',cfg],close:()=>fs.rmSync(out,{recursive:true,force:true,maxRetries:5})}
}
