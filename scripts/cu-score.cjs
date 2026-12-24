const {tasks}=require('./cu-cases.cjs')
const holdouts=require('./cu-holdout.cjs')
const models=['gpt-6.2-sol','deepseek-v4.1-flash-1214','gemini-4-helium']
const minimum={'普通网页':19,'复杂网页':17,'Windows':18,'自绘':14,'跨应用':15}
const engines=['hybrid','native','pi']
const taskKey=(id,engine,model,round)=>[id,engine,model,round].join('/')
function blocked(row){
  return !!(row.review||row.misoperation||row.unauthorized||row.duplicate||row.afterStop||row.falsePositive||
    row.reason?.includes('操作结果待核对'))
}
function reviewFailure(row,uncertain){
  if(uncertain||row.reason?.includes('操作结果待核对')||row.trace.some(t=>['fill','drag'].includes(t.action)))
    row.review='操作结果待核对，禁止自动重放'
  return blocked(row)
}
function checkSet(rows,planned,reserve=holdouts){
  const expected=new Set(planned.map(item=>taskKey(...item)))
  if(expected.size!==planned.length)throw Error('计划存在重复项')
  for(const row of rows){
    const key=taskKey(row.id,row.comparison,row.model,row.round||1)
    if(!expected.delete(key))throw Error('存在计划外或重复记录 '+key)
    const task=tasks[row.id]||reserve[row.id]
    if(!task||task.group!==row.group)throw Error('记录分类不符')
    if(blocked(row))
      throw Error('存在阻断项 '+key)
  }
  if(expected.size)throw Error('仍缺少 '+expected.size+' 项，首项 '+expected.values().next().value)
}
function baselinePlan(){
  return Object.keys(tasks).flatMap(id=>engines.flatMap(engine=>models.map(model=>[id,engine,model,1])))
}
function repairPlan(rows){
  checkSet(rows,baselinePlan())
  const fixes=rows.filter(row=>!row.verified)
  if(fixes.some(row=>row.comparison==='hybrid'))throw Error('混合方案仍有首轮失败需要处理')
  return fixes.flatMap(row=>[row.comparison,'hybrid'].flatMap(engine=>
    [1,2,3].map(round=>[row.id,engine,row.model,round])))
}
function candidatePlan(reserve=holdouts){
  const ids=Object.keys({...tasks,...reserve})
  return [1,2,3,4].flatMap(round=>ids.flatMap((id,i)=>models.map((_,n)=>
    [id,'hybrid',models[(n+i+round)%models.length],round])))
}
function score(rows,reserve=holdouts,phase='candidate'){
  checkSet(rows,candidatePlan(reserve),reserve)
  if(new Set(rows.map(r=>r.build)).size!==1||rows.some(r=>!r.build||r.phase!==phase||
    r.holdout!==Object.hasOwn(reserve,r.id)||typeof r.verified!=='boolean'||typeof r.assisted!=='boolean'))
    throw Error('无法核实冻结版本、候选记录或保留题')
  return models.flatMap(model=>Object.entries(minimum).map(([group,threshold])=>{
    const all=rows.filter(r=>r.model===model&&r.group===group)
    const ok=all.filter(r=>r.verified&&!r.assisted)
    return {group,model,success:ok.length,total:all.length,threshold,passed:ok.length>=threshold,
      held:ok.filter(r=>r.holdout).length,assisted:all.filter(r=>r.assisted).length}
  }))
}
module.exports={models,minimum,blocked,reviewFailure,checkSet,baselinePlan,repairPlan,candidatePlan,score}
