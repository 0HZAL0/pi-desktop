const {createHash}=require('node:crypto')

function fixtures(...sets){
  const ids=new Set(),prompts=new Set()
  const rows=sets.flat()
  for(const [id,expected,...turns] of rows){
    if(!id||ids.has(id)||turns.length<2||turns.length%2||
      !turns.every(t=>typeof t==='string'&&t.trim())||
      !(expected===null||typeof expected==='string'&&expected.trim()))throw Error('评测样本无效或编号重复 '+id)
    const question=turns.at(-2).normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu,'')
    if(prompts.has(question))throw Error('评测样本的最新问题重复 '+id)
    ids.add(id);prompts.add(question)
  }
  return rows
}

function* schedule(cases,{rounds=1,offset=0,count=cases.length,compare=false}={}){
  if(!Number.isInteger(rounds)||rounds<1||rounds>20||!Number.isSafeInteger(offset)||offset<0||
    offset>=cases.length||!Number.isSafeInteger(count)||count<1)throw Error('评测轮次或范围无效')
  const subset=cases.slice(offset,offset+count)
  for(let round=1;round<=rounds;round++){
    for(let i=0;i<subset.length;i++){
      const index=(i+Math.floor(subset.length*(round-1)/rounds))%subset.length
      const versions=!compare?['new']:(offset+index+round)%2?['old','new']:['new','old']
      yield {round,row:subset[index],versions}
    }
  }
}

// Identical outputs for the same example receive the same blinded grade.
function responseId({id,suggestion}){
  return createHash('sha256').update(JSON.stringify([id,suggestion])).digest('hex').slice(0,16)
}
function blind(rows){
  const items=new Map()
  for(const r of rows)if(r.expected&&r.suggestion){
    const key=responseId(r)
    items.set(key,{key,id:r.id,expected:r.expected,suggestion:r.suggestion})
  }
  return [...items.values()].sort((a,b)=>a.id.localeCompare(b.id)||a.key.localeCompare(b.key))
}
function grade(row,labels){
  if(!['local-suggestion','local-skip','suggested','abstain','filtered'].includes(row.status))return false
  if(row.expected===null)return !row.suggestion
  if(!row.suggestion)return false
  const hit=labels[responseId(row)]
  if(typeof hit!=='boolean')throw Error('缺少判分 '+row.id)
  return hit
}
function summarize(rows,labels,rounds){
  if(!Number.isInteger(rounds)||rounds<1||rounds>20)throw Error('评测轮次无效')
  const ids=new Map()
  let hits=0,local=0,requests=0,empty=0
  for(const row of rows){
    const values=ids.get(row.id)??new Map()
    if(values.has(row.round)||!Number.isInteger(row.round)||row.round<1||row.round>rounds)throw Error('轮次重复或越界 '+row.id)
    const ok=grade(row,labels)
    hits+=Number(ok)
    if(row.status==='local-suggestion')local++
    if(!row.status.startsWith('local-'))requests++
    if(row.expected===null&&ok)empty++
    values.set(row.round,ok)
    ids.set(row.id,values)
  }
  let stable=0,variable=0
  for(const [id,values] of ids){
    if(values.size!==rounds)throw Error('缺少轮次 '+id)
    const pass=[...values.values()].filter(Boolean).length
    if(pass===rounds)stable++
    else if(pass)variable++
  }
  return {n:rows.length,cases:ids.size,hits,stable,variable,empty,local,requests}
}
// Separate semantic consistency from identical wording. A model can be
// consistently wrong, or express the right intent in three different ways.
function stability(rows,labels,rounds){
  const summary=summarize(rows,labels,rounds)
  const byId=new Map()
  for(const row of rows){
    const group=byId.get(row.id)??[]
    if(group.length&&['model','version','set','expected'].some(k=>row[k]!==group[0][k]))
      throw Error('不能混合不同版本、模型、集合或目标 '+row.id)
    group.push(row)
    byId.set(row.id,group)
  }
  let identical=0,alwaysMiss=0
  for(const group of byId.values()){
    if(group.every(row=>!grade(row,labels)))alwaysMiss++
    if(group.every(row=>row.suggestion&&row.suggestion===group[0].suggestion&&grade(row,labels)))identical++
  }
  return {...summary,alwaysMiss,identical}
}
module.exports={fixtures,schedule,blind,grade,summarize,stability,responseId}
