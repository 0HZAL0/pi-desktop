import {evaluate} from './cu-eval.mjs'
export async function batch(name){
  if(name==='remaining'){
    const {resumeBaseline}=await import('./cu-validation.mjs')
    return resumeBaseline()
  }
  if(name==='validation'){
    await batch('recheck')
    await batch('qualify')
    return
  }
  if(name==='recheck'||name==='qualify'){
    const {repair,qualify}=await import('./cu-validation.mjs')
    return name==='recheck'?repair():qualify()
  }
  if(name==='matrix'){
    const ids=['rectangle','diamond','ellipse','arrow','docs','price','compare','release','form','dynamic','frame','tabs']
    await evaluate(ids.map(id=>[id,'hybrid']),3)
  }else if(name==='reference'){
    await Promise.all([
      evaluate(['release','tabs'].map(id=>[id,'hybrid']),2),
      evaluate(['form','dynamic','frame','release','price','compare','docs','tabs'].map(id=>[id,'pi']))
    ])
  }else if(name==='suite'){
    const {probes}=await import('./cu-perception.mjs')
    await probes()
  }else if(name==='desktop'){
    const tasks=['editor','cell','electron','notepad','booknote','doccell','transfer','excel']
    const engines=['hybrid','native','pi']
    const matrix=tasks.flatMap((id,i)=>engines.map((_,n)=>[id,engines[(i+n)%3]]))
    await evaluate(matrix)
  }else if(name==='nativeweb'){
    await evaluate(['release','form','frame','dynamic','docs','price','compare','tabs'].map(id=>[id,'native']))
    await batch('drawing')
  }else if(name==='drawing'){
    await evaluate(['rectangle','diamond','ellipse','arrow'].flatMap((id,i)=>
      (i%2?['native','pi']:['pi','native']).map(engine=>[id,engine])))
  }else throw Error('请先登记批次')
}
