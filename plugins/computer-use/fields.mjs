// Preserve the full visible line. Only add a possible reading for records
// consisting of short label/value tokens. Do not invent a value or drop a field.
export function structuredLine(line){
  const parts=line.trim().split(/\s+/u)
  const offset=parts.length%2
  if(parts.length<4||parts.length>17||parts.some(v=>v.length>24))return line
  const entries=[]
  for(let i=offset;i<parts.length;i+=2){
    const label=parts[i]
    if(!/^\p{L}{1,10}$/u.test(label)||entries.some(([name])=>name===label))return line
    entries.push([label,parts[i+1]])
  }
  return line+'\n可能的字段和值，请与原文核对\n'+entries.map(([label,value])=>label+' = '+value).join('\n')
}
