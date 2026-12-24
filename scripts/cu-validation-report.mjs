// No credentials needed. Summarize existing local trials, including failed ones.
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {checkSet,repairPlan,score,models,minimum} from './cu-score.cjs'
const dir=new URL('../dist/cu-bench/',import.meta.url)
const settings=JSON.parse(fs.readFileSync(new URL('runs.json',dir),'utf8'))
function read(ids){
  return ids.flatMap(batch=>{
    if(!/^[a-f0-9-]{36}$/.test(batch))throw Error('Invalid run ID')
    return fs.readFileSync(new URL(batch+'.jsonl',dir),'utf8').trim().split('\n').filter(Boolean).map(l=>({...JSON.parse(l),batch}))
  })
}
const initial=read(settings.baseline).filter(row=>!settings.exclusions.some(
  e=>e.batch===row.batch&&e.ids.includes(row.id)&&e.reason))
const repairs=read(settings.repairs).filter(r=>r.phase!=='candidate')
const rows=read(settings.partial).filter(r=>r.phase==='candidate')
const plan=repairPlan(initial)
const successful=r=>r.verified&&!r.assisted&&!r.review
const reviewed=r=>successful(r)||(
  r.id==='sites'&&!r.assisted&&!r.review&&r.reason==='结果未通过独立核对'&&
  /^v\d+\.\d+\.\d+$/.test(r.release)&&
  ['web','other'].every(name=>r.trace.some(t=>t.action==='observe'&&t.target===name))&&
  typeof r.actual==='string'&&r.actual.replace(/ *\| */g,'|')==='npm init playwright@latest|'+r.release)
const reviewCount=rs=>rs.filter(reviewed).length+'/'+rs.length
const mean=(rows,fn)=>rows.length?(rows.reduce((sum,t)=>sum+fn(t),0)/rows.length).toFixed(1):'—'
const time=(rows,q=.5)=>{
  if(!rows.length)return '—'
  const ms=rows.map(r=>r.elapsed).sort((a,b)=>a-b)
  return (ms[Math.ceil(q*ms.length)-1]/1000).toFixed(2)
}
const counts=rows=>rows.filter(successful).length+'/'+rows.length
const lines=['# Computer Use 真实任务复测','',
  '每次使用新建的 Pi 会话、浏览器资料和测试文档。保留试验超时、拒绝和失败，未在原文档上重放动作。所有计数均按单次执行计算。','',
  '## 失败样本','',
  '初筛共有 '+initial.length+' 次，独立核验通过 '+initial.filter(successful).length+' 次。对每个失败的执行器、模型和任务分别重复 3 次，再以相同预算和初始数据切换到混合执行器重复 3 次。','',
  '| 题目 | 模型 | 初筛执行器 | 原因 | 原方案成功 | 原耗时中位数（秒） | 混合成功 | 混合耗时中位数（秒） |',
  '|---|---|---|---|---|---|---|---|']
for(const row of initial.filter(r=>!successful(r))){
  const same=repairs.filter(r=>r.id===row.id&&r.model===row.model)
  const old=same.filter(r=>r.comparison===row.comparison),updated=same.filter(r=>r.comparison==='hybrid')
  const reason=row.reason.includes('timeout')?'超时':row.reason.includes('后台输入')?'后台输入不可用':
    row.reason.includes('进程已停止')?'进程停止，具体来源未记录':'核对未通过'
  lines.push('| '+[row.id,row.model,row.comparison,reason,counts(old),time(old),counts(updated),time(updated)].join(' | ')+' |')
}
const messages=[]
try{
  checkSet(repairs,plan)
  if(repairs.some(r=>r.comparison==='hybrid'&&!successful(r)))throw Error('改造后复测仍有失败')
}catch(e){messages.push('失败复测未通过，'+e.message)}
let groups=[]
try{
  groups=score(rows)
  if(!settings.freeze||rows.some(r=>r.build!==settings.freeze))throw Error('冻结版本不一致')
  if(groups.some(g=>!g.passed))throw Error('存在低于目标的分组')
}catch(e){messages.push('候选复测未通过，'+e.message)}
lines.push('','## 候选复测','',
  '已记录 '+rows.length+'/300，修复对照已记录 '+repairs.length+'/'+plan.length+'。每类 5 题，每题每模型独立执行 4 次。每组中 4 次为保留题。','',
  '版本指纹为 '+(settings.freeze||'尚未冻结')+'。模型只接收指定范围内的结构或文字，画布由本机截图核实。各服务的缓存计量口径可能不同，账单金额未知。','',
  '按用户确认的题意复核，双标签题只允许竖线两侧出现空格。命令内部空格、完整版本号、两项顺序和两个观察动作都要符合要求。原始分 '+counts(rows)+'，复核分 '+reviewCount(rows)+'。其他失败维持原判。Windows 两组仍低于门槛。后续另见[换题复测](computer-use-revision.md)。','',
  '| 模型 | 类别 | 原始分 | 复核分 | 最低目标 | 保留题原始分 | 保留题复核分 | 人工接管 | P50 秒 | P95 秒 | 模型请求 | 工具 | Token | 截图 |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
const progress=groups.length?groups:models.flatMap(model=>Object.entries(minimum).map(([group,threshold])=>{
  const same=rows.filter(r=>r.model===model&&r.group===group)
  return {model,group,threshold,held:same.filter(r=>r.holdout&&successful(r)).length,
    assisted:same.filter(r=>r.assisted).length}
}))
for(const g of progress){
  const same=rows.filter(r=>r.model===g.model&&r.group===g.group)
  lines.push('| '+[g.model,g.group,counts(same),reviewCount(same),g.threshold+'/20',g.held+'/'+same.filter(r=>r.holdout).length,
    reviewCount(same.filter(r=>r.holdout)),g.assisted,time(same),
    time(same,.95),mean(same,r=>r.requests),mean(same,r=>r.calls),
    mean(same,r=>r.usage.reduce((a,b)=>a+b.totalTokens,0)),mean(same,r=>r.screenshots)].join(' | ')+' |')
}
lines.push('','## 评审状态','')
if(messages.length)lines.push(...messages.map(m=>'- '+m))
else lines.push('各组达到预定的数值要求。还需核对误操作、误报、停止、目标授权以及测试范围的人工审查记录。')
for(const r of rows.filter(r=>!successful(r))){
  const detail=r.id==='sites'&&r.actual==='npm init playwright@latest | '+r.release?'。两项内容正确，分隔符两侧有空格':
    r.id==='inventory'&&r.actual==='天津'?'。回答了城市字段“天津”，仓库位置为“西安”':''
  lines.push('- '+r.id+'，'+r.model+'，第 '+r.round+' 轮，'+(r.review||r.reason||'未通过').slice(0,100)+detail)
}
lines.push('','## 批次','','原始记录保存在开发机的 dist/cu-bench 目录。','',
  ...[...new Set([...settings.repairs,...settings.partial])].map(id=>'- '+id),'')
fs.writeFileSync(fileURLToPath(new URL('../docs/computer-use-validation.md',import.meta.url)),lines.join('\n'))
console.log('修复复测',repairs.length,'候选复测',rows.length,'未通过项目',messages.length)
