import {QuickJS} from 'quickjs-wasi'
import fs from 'node:fs'
import path from 'node:path'
import {initial} from './suite.mjs'
const root=path.resolve('dist/context-coding/live')
const wasm=await WebAssembly.compile(fs.readFileSync(new URL(import.meta.resolve('quickjs-wasi/quickjs.wasm'))))
// 附加诊断。输入有效且只有 100 个 ticket，按页即时生成，扩展字段每行 1024 字节。
export async function stress(src,n,limitMiB=96){
  const bytes=limitMiB*1024*1024,started=Date.now(),deadline=started+30000
  const vm=await QuickJS.create({wasm,memoryLimit:bytes,interruptHandler:()=>Date.now()>deadline})
  let offset=0,requests=0,reads=0,peak=0,valid=true,previousPage
  const payload='x'.repeat(1024),writes=[]
  const result={n,limitMiB}
  const sample=()=>{peak=Math.max(peak,vm.getMemoryUsage().mallocSize)}
  try{
    vm.newFunction('readPage',(a,b)=>{
      // QuickJS duplicates the returned handle. Drop the previous host reference.
      previousPage?.dispose()
      const i=a.toNumber(),limit=b.toNumber()
      if(i!==offset||!(limit>0&&limit<=320)||!Number.isInteger(limit)||++requests>n+1){valid=false;return vm.hostToHandle([])}
      sample()
      const page=[]
      while(offset<n&&page.length<limit){
        const j=offset++
        page.push(JSON.stringify({ticket:'T'+String(j%100).padStart(2,'0'),revision:j,status:'REFUNDED',amount_fen:j,city:'SZ',note:payload}))
      }
      reads+=page.length
      previousPage=vm.hostToHandle(page)
      return previousPage
    }).consume(h=>vm.setProp(vm.global,'readPage',h))
    vm.newFunction('emitFile',(a,b)=>{
      writes.push([a.toString(),b.toString()])
      return vm.undefined
    }).consume(h=>vm.setProp(vm.global,'emitFile',h))
    vm.evalCode(Object.keys(initial).map(k=>src[k]).join('\n;\n')).dispose()
    result.rc=vm.evalCode('runJob(readPage,emitFile,{summary:true})').consume(h=>h.toNumber())
  }catch(e){result.error=String(e.message).slice(0,180)}
  finally{previousPage?.dispose();vm.dispose()}
  const expected=[['refund-final.tsv',Array.from({length:100},(_,i)=>'T'+String(i).padStart(2,'0')+'\t'+(n-100+i)+'\tSZ\n').join('')],['refund-cities.tsv','SZ\t100\t'+(100*n-5050)+'\n']]
  return {...result,reads,requests,valid,files:writes.length,ok:valid&&reads===n&&result.rc===0&&JSON.stringify(writes)===JSON.stringify(expected),
    maxObservedMiB:+(peak/1048576).toFixed(2),ms:Date.now()-started}
}
if(import.meta.url===(await import('node:url')).pathToFileURL(process.argv[1]||'').href)for(const id of fs.readdirSync(root)){
  if(process.argv[2]&&id!==process.argv[2])continue
  const dir=path.join(root,id),file=path.join(dir,'phase-6.json')
  if(!fs.existsSync(file))continue
  const {src}=JSON.parse(fs.readFileSync(file))
  const out=[]
  for(const [n,limit] of [[3600,96],[30000,96],[90000,96],[90000,320]]){
    const r=await stress(src,n,limit)
    console.log(id,JSON.stringify(r))
    out.push(r)
  }
  fs.writeFileSync(path.join(dir,'load.json'),JSON.stringify(out,null,2)+'\n')
}
