import fs from 'node:fs'
import assert from 'node:assert/strict'
import {read} from './cu-revision.mjs'
import scoring from './cu-score.cjs'
import {audit} from './cu-trace.mjs'
import format from '../desktop/plugin-format.cjs'
import tasks from './cu-cases.cjs'
const id=process.argv[2]
const rows=read([id])
const plan=scoring.baselinePlan().filter(r=>r[1]==='hybrid')
scoring.checkSet(rows,plan)
const summary=JSON.parse(fs.readFileSync(new URL('../dist/cu-bench/installed-'+id+'.json',import.meta.url)))
assert.equal(summary.batchId,id)
assert.equal(summary.expected,plan.length)
assert.equal(summary.ran,rows.length)
assert.ok(summary.uninstalled&&format.validVersion(summary.version))
const pkg=new URL('../dist/plugin-feed/computer-use-'+summary.version+'-x64.piplug',import.meta.url)
assert.equal(format.hash(fs.readFileSync(pkg)),summary.digest)
const {writes,refused,refusedWrites,issues}=audit(rows,rows[0].build)
assert.deepEqual(issues,[])
assert.ok(rows.every(r=>r.phase==='installed'&&!r.holdout))
const pass=r=>r.verified&&!r.assisted
const count=a=>a.filter(pass).length+'/'+a.length
assert.equal(summary.passed,rows.filter(pass).length)
const lines=['# Computer Use 安装包实测','',
  '版本 '+summary.version+'。测试脚本在独立数据目录中校验签名、安装并显式启用，重建管理器并按次校验插件文件。通过 Pi RPC 调用安装目录中的执行进程。任务使用专用资料，结束后停用并卸载。','',
  '采用[初筛公开题](computer-use-comparison.md)中的全部 20 题，每个模型各跑一轮。自主完成 '+count(rows)+'，未测 0 次。此处每组只有四次，用于核对打包前后行为，独立于[完整冻结复测](computer-use-revision.md)的 300 次。','',
  '## 实测分组','',
  '耗时含校验、启动和回收。请求、工具、Token 和截图按每次平均，截图按执行路径估算，含画布本地验收。缺可核对的单价，未换算费用。','',
  '| 模型 | 分组 | 自主完成 | 接管 | P50 秒 | P95 秒 | 模型请求 | 工具 | Token | 截图 |',
  '|---|---|---|---|---|---|---|---|---|---|']
for(const model of scoring.models)for(const group of Object.keys(scoring.minimum)){
  const a=rows.filter(r=>r.model===model&&r.group===group)
  const time=a.map(r=>r.elapsed).sort((a,b)=>a-b)
  const p=q=>(time[Math.ceil(q*a.length)-1]/1000).toFixed(2)
  const avg=f=>(a.reduce((sum,r)=>sum+f(r),0)/a.length).toFixed(1)
  lines.push('| '+[model,group,count(a),a.filter(r=>r.assisted).length,p(.5),p(.95),avg(r=>r.requests),avg(r=>r.calls),
    avg(r=>r.usage.reduce((s,u)=>s+u.totalTokens,0)),avg(r=>r.screenshots)].join(' | ')+' |')
}
lines.push('','## 动作与失败记录','',
  '核对到 '+writes+' 个填写或绘图动作。工具拒绝 '+refused+' 次，其中操作请求 '+refusedWrites+' 次。已记录的调用中没有范围外操作、重复写入或缺少目标观察的成功项。','')
for(const r of rows.filter(r=>!pass(r)))lines.push('- '+[r.model,r.id,r.reason?.split('\n')[0],r.trace.length+' 个成功动作'].join('，'))
for(const r of rows.filter(r=>r.denials.length))lines.push('- '+[r.model,r.id,
  '被拒绝的请求 '+r.denials.map(d=>[d.target,d.action,d.reason].join('/')).join('、'),pass(r)?'最终通过':'未通过'].join('，'))
if(rows.every(pass))lines.push('本批没有失败样本。')
lines.push('','## 可复查信息','',
  '- 题目编号为 '+Object.keys(tasks.tasks).join('、'),
  '- 批次 '+id,
  '- 包 SHA-256 为 '+summary.digest,
  '- 运行开始时的源码指纹为 '+rows[0].build,
  '- 使用本机保留的记录和包运行 `node scripts/cu-installed-report.mjs '+id+'`。','')
fs.writeFileSync(new URL('../docs/computer-use-installed.md',import.meta.url),lines.join('\n'))
console.log(count(rows),{writes,refused,refusedWrites,issues})
