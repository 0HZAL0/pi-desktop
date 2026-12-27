const usageTotals=(()=>{
  const keys=['input','output','cacheRead','cacheWrite']
  // Normalize only raw Pi messages. Stored ledger zeros have already been checked.
  function counts(message){
    const data=message?.usage
    const values=keys.map(k=>data?.[k])
    const placeholder=!values.some(n=>Number.isFinite(n)&&n>0)&&
      (data?.totalTokens===0||['error','aborted'].includes(message?.stopReason))
    return Object.fromEntries(keys.map((k,i)=>[k,!placeholder&&Number.isFinite(values[i])&&values[i]>=0?values[i]:null]))
  }
  function aggregate(rows,key){
    let value=null,missing=0,monthly=0,usage=0
    for(const row of rows){
      if(key==='cost'&&row.costReason==='monthly'){monthly++;continue}
      if(key==='cost'&&row.costReason==='usage'){usage++;continue}
      const n=row[key]
      if(Number.isFinite(n))value=(value??0)+n
      else missing++
    }
    if(rows.length&&monthly+usage===rows.length)return {value,missing,label:monthly&&usage?'不按量计费':monthly?'包月订阅':'仅统计用量'}
    return {value,missing}
  }
  function tokens(rows){
    let value=null,missing=0
    for(const r of rows){
      const a=aggregate(keys.map(k=>({n:r[k]})),'n')
      if(a.value!==null)value=(value??0)+a.value
      if(a.missing)missing++
    }
    return {value,missing}
  }
  // Weight each request by input tokens. A partial row cannot contribute
  // just its hits or misses without distorting the ratio.
  function cacheHitRate(rows){
    let hits=0,input=0,partial=false
    for(const row of rows){
      if(![row.input,row.cacheRead,row.cacheWrite].every(n=>Number.isFinite(n)&&n>=0)){
        partial=true
        continue
      }
      hits+=row.cacheRead
      input+=row.input+row.cacheRead+row.cacheWrite
    }
    return {percent:input?hits/input*100:null,partial}
  }
  function combine(parts){
    const sum=aggregate(parts,'value')
    sum.missing=parts.reduce((n,p)=>n+(p.missing||(p.value==null?1:0)),0)
    return sum
  }
  function lowerBound({value,missing,label},formatter=String){
    return value===null?(label||'未知'):(missing?'≥ ':'')+formatter(value)
  }
  function format(summary,formatter=String){
    const {value,missing}=summary
    return lowerBound(summary,formatter)+(value!==null&&missing?'（缺 '+missing+' 条）':'')
  }
  // The ledger also records metered tools. Their cost counts towards the
  // total, but their execution is not a separate model request.
  const modelKinds=new Set(['assistant','btw','plan','review','title','prediction','freefall','compaction','branch_summary'])
  const modelRequests=rows=>rows.filter(r=>modelKinds.has(r.kind))
  function meterNote(rows,includeTokens=true){
    let missing=0,usage=0,cost=0,aborted=0
    for(const row of rows){
      const incomplete=includeTokens&&keys.some(k=>!Number.isFinite(row[k]))
      const unpriced=!Number.isFinite(row.cost)&&!['usage','monthly'].includes(row.costReason)
      if(!incomplete&&!unpriced)continue
      missing++
      if(incomplete)usage++
      if(unpriced)cost++
      if(row.outcome==='中止'&&modelKinds.has(row.kind))aborted++
    }
    if(!missing)return ''
    if(!usage&&cost===rows.length&&rows[0].modelId&&
      rows.every(r=>r.modelId===rows[0].modelId&&r.costReason==='unpriced'))return '当前模型未配置价格'
    if(!usage)return missing+' 条记录的费用未知'
    if(aborted===missing)return missing+' 次请求已中止，部分用量未知'
    return missing+' 条记录的'+(cost?'用量或费用':'用量')+'不完整'
  }
  return {aggregate,tokens,cacheHitRate,format,lowerBound,meterNote,counts,combine,modelRequests}
})()
if(typeof module!=='undefined')module.exports=usageTotals
