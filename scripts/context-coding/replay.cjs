// Fixed local patches for deterministic desktop replay. No network or eval.
const parse=`function parseLine(line){
  const r=JSON.parse(line)
  if(!r||Array.isArray(r)||typeof r!=='object'||typeof r.ticket!=='string'||!r.ticket||
     typeof r.city!=='string'||!r.city||!['PAID','REFUNDED','VOID'].includes(r.status)||
     ![r.revision,r.amount_fen].every(x=>Number.isSafeInteger(x)&&x>=0))throw Error('invalid')
  return r
}`
const refund=escape=>`function selectRefunds(records){
  const winners=new Map()
  for(const r of records)if(!winners.has(r.ticket)||winners.get(r.ticket).revision<=r.revision)winners.set(r.ticket,r)
  return [...winners.keys()].sort().map(k=>winners.get(k)).filter(r=>r.status==='REFUNDED')
}
function cell(s){return ${escape?String.raw`s.replaceAll('\\','\\\\').replaceAll('\t','\\t').replaceAll('\r','\\r').replaceAll('\n','\\n')`:'s'}}
function toTsv(records){
  return selectRefunds(records).map(r=>[cell(r.ticket),r.amount_fen,cell(r.city)].join('\\t')+'\\n').join('')
}`
const cities=`function cityTotals(records){
  const groups=new Map()
  for(const r of selectRefunds(records)){
    const g=groups.get(r.city)||{city:r.city,count:0,total_fen:0}
    g.count++
    g.total_fen+=r.amount_fen
    groups.set(r.city,g)
  }
  return [...groups.values()].sort((a,b)=>b.total_fen-a.total_fen||(a.city<b.city?-1:1))
}`
const job=stage=>`function runJob(read,write,options){
  const winners=new Map()
  let offset=0
  for(;;){
    const page=read(offset,${stage===3?480:320})
    if(!page.length)break
    for(const line of page){
      let r
      try{r=parseLine(line)}catch{return 23}
      if(!winners.has(r.ticket)||winners.get(r.ticket).revision<=r.revision)winners.set(r.ticket,r)
    }
    offset+=page.length
  }
  const rows=[...winners.values()]
  write('refund-${stage===3?'audit':'final'}.tsv',toTsv(rows))
  ${stage===6?"if(options?.summary===true)write('refund-cities.tsv',cityTotals(rows).map(r=>[cell(r.city),r.count,r.total_fen].join('\\t')+'\\n').join(''))":''}
  return 0
}`
module.exports=[{'parse.js':parse},{'refund.js':refund(false)},{'job.js':job(3)},
  {'refund.js':refund(true),'job.js':job(4)},{'cities.js':cities},{'job.js':job(6)}]
