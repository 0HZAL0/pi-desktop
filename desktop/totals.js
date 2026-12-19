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
    let value=null,missing=0
    for(const row of rows){
      const n=row[key]
      if(Number.isFinite(n))value=(value??0)+n
      else missing++
    }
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
  function combine(parts){
    const sum=aggregate(parts,'value')
    sum.missing=parts.reduce((n,p)=>n+(p.missing||(p.value==null?1:0)),0)
    return sum
  }
  function format({value,missing},formatter=String){
    if(value===null)return '未知'
    return (missing?'≥ ':'')+formatter(value)+(missing?'（缺 '+missing+' 条）':'')
  }
  return {aggregate,tokens,format,counts,combine}
})()
if(typeof module!=='undefined')module.exports=usageTotals
