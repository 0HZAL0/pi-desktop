// Only explicit, numbered user choices count. Never infer a choice from assistant prose.
function markers(line){
  const tagged=line.match(/^\s*(决策|待办|阻塞|已解决|已完成|撤销|重开)[\[【]([\p{L}\d_.-]{1,48})[\]】]/u)
  if(tagged)return [{status:tagged[1],key:tagged[2]}]
  const result=[]
  for(const clause of line.split(/[，,；;。]/)){
    const match=clause.trim().match(/^(\d{1,3}(?:\.\d{1,3}){1,10})\s*(?:改为|改成|改)?\s*选(?:择)?\s*(?:方案)?\s*([A-Z])$/i)
    if(match)result.push({status:'决策',key:match[1],choice:match[2].toUpperCase()})
  }
  return result
}
module.exports={markers}
