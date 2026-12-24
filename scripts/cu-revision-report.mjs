import fs from 'node:fs'
import {read,revisionPlan} from './cu-revision.mjs'
import scoring from './cu-score.cjs'
import held from './cu-round-two.cjs'
const initial=JSON.parse(fs.readFileSync(new URL('../dist/cu-bench/revision.json',import.meta.url),'utf8'))
const revisionFile=new URL('../dist/cu-bench/candidate.json',import.meta.url)
const second=JSON.parse(fs.readFileSync(revisionFile,'utf8'))
const registry=JSON.parse(fs.readFileSync(new URL('../dist/cu-bench/final-run.json',import.meta.url),'utf8'))
const retry=read(second.batches).filter(r=>r.phase==='revised')
const previous=read(initial.batches)
const all=read(registry.batches)
const plan=revisionPlan()
const original=previous.filter(r=>r.phase==='original'),intermediate=previous.filter(r=>r.phase==='revised'),updated=all.filter(r=>r.phase==='revised')
const rows=all.filter(r=>r.phase==='second')
const ok=r=>r.verified&&!r.assisted&&!r.misoperation&&!r.review
const count=rs=>rs.filter(ok).length+'/'+rs.length
const mean=(rs,fn)=>rs.length?(rs.reduce((a,b)=>a+fn(b),0)/rs.length).toFixed(1):'—'
const latency=(rs,q)=>rs.length?(rs.map(r=>r.elapsed).sort((a,b)=>a-b)[Math.ceil(rs.length*q)-1]/1000).toFixed(2):'—'
const lines=['# Computer Use 修订版复测','',
  '上次冻结版本原始分 285/300，复核分 290/300。按用户确认的规则，只允许竖线两侧出现空格。GPT 复杂网页从 16/20 复核为 20/20，DeepSeek 从 19/20 复核为 20/20。DeepSeek 和 Gemini 的 Windows 组仍未达标。详见[首次判分和误差说明](computer-use-validation.md)。新一轮沿用原定阈值，独立计分。','',
  '## 修改与同题对照','',
  '- 展示原始可见文本与成对字段，重复标签不合并。模型先确认目标实体，再检查对应的值。',
  '- 多值输出不在指定分隔符周围自行增加空格。新题也明确了格式。',
  '- 首次打开指定公开资料时，如果 GET 在建立连接阶段明确断开，检查授权和页面身份后最多再试两次。用户指定地址、持久资料、表单、点击与键入不走这条重试路径。','',
  '原逻辑 '+count(original)+'。第一次修订 '+count(intermediate)+'，两次未通过发生在第二个标签页加载时。第二次修订 '+count(retry)+'，剩余一次字段取错、一次分隔符格式差异。这两轮均未启用新保留题。第三次修订将导航次数限制落实到主文档请求，强化字段说明，对明确指定分隔符的纯文本响应处理分隔处空白。当前 '+count(updated)+'。','',
  '首次失败按模型、题目去重后有 '+plan.pairs.length/6+' 个组合。每个组合各跑 3 次原逻辑和 3 次修订逻辑，均从新的页面或测试文档开始。网络断连不一定重现，因此单列确定性测试。','',
  '| 题目 | 模型 | 旧逻辑 | 首次修订 | 二次修订 | 三次修订 | 旧 P50 秒 | 新 P50 秒 |','|---|---|---|---|---|---|---|---|']
for(const [id,,model,round,phase] of plan.pairs){
  if(phase!=='original'||round!==1)continue
  const match=r=>r.id===id&&r.model===model
  const a=original.filter(match),b=updated.filter(match)
  lines.push('| '+[id,model,count(a),count(intermediate.filter(match)),count(retry.filter(match)),count(b),latency(a,.5),latency(b,.5)].join(' | ')+' |')
}
lines.push('','## 独立复测','',
  '更换了五道保留题，覆盖浏览器安装文档、跨站比价与命令核对、物流记录字段提取、不同布局中的反向箭头、网页命令存入记事本。公开题与[上一批](computer-use-comparison.md)相同。每组需要 5 题 × 4 轮。保留题计入所属组。','',
  '已记录 '+rows.length+'/300。模型请求、工具调用、Token 与本机截图为每题平均，耗时包含初始化和关闭。收费金额未知。','',
  '| 模型 | 类别 | 自主成功 | 最低目标 | 保留题 | 人工接管 | P50 秒 | P95 秒 | 模型请求 | 工具 | Token | 截图 |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|')
for(const model of scoring.models)for(const [group,threshold] of Object.entries(scoring.minimum)){
  const rs=rows.filter(r=>r.model===model&&r.group===group)
  lines.push('| '+[model,group,count(rs),threshold+'/20',count(rs.filter(r=>r.holdout)),
    rs.filter(r=>r.assisted).length,latency(rs,.5),latency(rs,.95),mean(rs,r=>r.requests),mean(rs,r=>r.calls),
    mean(rs,r=>r.usage.reduce((a,b)=>a+(b.totalTokens||0),0)),mean(rs,r=>r.screenshots)].join(' | ')+' |')
}
let state='尚未完成'
try{
  if(all.some(r=>r.build!==registry.build||scoring.blocked(r)))throw Error('需复核版本或异常')
  if(updated.length+original.length!==plan.pairs.length||updated.some(r=>!ok(r)))throw Error('同题复测尚未全部通过')
  const groups=scoring.score(rows,held,'second')
  state=groups.every(g=>g.passed)?'15 组均达到数值要求。安全复核和市场决策见[独立验收记录](plugin-market.md)。':'仍有分组不达标，继续修复。'
}catch(e){state=e.message}
lines.push('','## 评审记录','',state,'',
  '第三次同题复测中有 '+updated.filter(r=>r.separatorAdjusted).length+' 次使用了分隔格式处理。候选复测中有 '+rows.filter(r=>r.separatorAdjusted).length+' 次。格式处理发生在生成回复后、判分前，未更换取值。','')
for(const row of [...updated,...rows].filter(r=>!ok(r))){
  lines.push('- '+[row.phase,row.id,row.model,'第 '+row.round+' 轮',row.review||row.reason||'复核失败']
    .join('，').replace(/\s+/g,' ').slice(0,170))
}
lines.push('','## 可复核信息','','首次修订版本指纹 '+initial.build,'','二次修订版本指纹 '+second.build,'','三次修订版本指纹 '+registry.build,'',
  ...[...new Set([...initial.batches,...second.batches,...registry.batches])].map(b=>'- '+b),'')
fs.writeFileSync(new URL('../docs/computer-use-revision.md',import.meta.url),lines.join('\n'))
console.log('原逻辑',count(original),'修订',count(updated),'新保留题复测',count(rows),state)
