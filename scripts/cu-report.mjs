import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import cases from './cu-cases.cjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const dir=path.join(root,'dist/cu-bench')
const engines=['hybrid','native','pi']
const models=['gpt-6.2-sol','deepseek-v4.1-flash-1214','gemini-4-helium']
const groups=[...new Set(Object.values(cases.tasks).map(t=>t.group))]
const superseded='5c9da43a-af91-4f24-9520-48d01b077948'
const key=r=>[r.comparison,r.model,r.id].join('/')
const sum=list=>list.reduce((a,b)=>a+b,0)
function stats(rows){
  const times=rows.map(r=>r.elapsed).sort((a,b)=>a-b)
  const pct=p=>(times[Math.ceil(times.length*p)-1]/1000).toFixed(2)
  const avg=fn=>(sum(rows.map(fn))/rows.length).toFixed(1)
  return [rows.filter(r=>r.verified&&!r.assisted).length+'/'+rows.length,
    rows.filter(r=>r.assisted).length,pct(.5),pct(.95),avg(r=>r.requests??r.usage.length),
    avg(r=>r.calls??r.trace.length),avg(r=>sum(r.usage.map(t=>t.totalTokens??0))),
    avg(r=>r.screenshots),rows.filter(r=>r.review).length]
}

const files=process.argv.slice(2)
if(!files.length)throw Error('请指定首轮批次编号')
const all=[]
for(const batch of files){
  if(!/^[a-f0-9-]{36}$/.test(batch))throw Error('无效批次')
  for(const line of fs.readFileSync(path.join(dir,batch+'.jsonl'),'utf8').trim().split('\n').filter(Boolean)){
    const row=JSON.parse(line)
    if(!engines.includes(row.comparison)||!models.includes(row.model)||cases.tasks[row.id]?.group!==row.group)
      throw Error('不属于已登记的对照任务')
    all.push({...row,batch})
  }
}
const distinct=new Map(),excluded=[]
for(const row of all){
  if(row.batch===superseded&&['release','tabs'].includes(row.id)){
    excluded.push(row)
    continue
  }
  if(distinct.has(key(row)))throw Error('存在重复试验，请单列复测 '+key(row))
  distinct.set(key(row),row)
}
const out=['# Computer Use 首轮对照记录','',
  '公开题共 180 个组合，已记录 '+distinct.size+' 个，未测 '+(180-distinct.size)+' 个。'+
  '另有 '+excluded.length+' 次验收程序误判，保留原始记录并另批复跑。每个组合只测一次，不能据此判定通过市场门槛。','',
  '每组计划 4 个任务。耗时单位为秒，包含初始化和回收。模型调用、工具调用、Token 和截图按每次任务平均。截图按成功执行的观察和绘图路径估算，包含本地验收。费用未知。待查列只计算自动标出的疑似误报，仍须结合实际行为复核。','',
  '## 如何解读','',
  '- 三组共用 Pi 的同一套受限工具、目标授权、会话隔离和验收程序。这里只比较指定执行路径，不能代表三个项目在默认配置或完全桌面权限下的能力。',
  '- hybrid 用 Playwright 在独立的 Edge 中操作网页，用 Cua Driver 输入 Windows 应用。native 在临时 Edge 窗口读 Windows 控件树，操作经 Cua Driver。Playwright 负责目标准备、切换测试标签和复核页面范围、焦点、实际字段与画布效果。',
  '- pi 调用 pi-agent-computer-use 的 WebBrowser 和随包附带的 Windows 输入驱动，不赋予外部扩展访问整个用户桌面的权限。Excel 用独立工作簿，COM 仅用于测试准备和核对。写字板、记事本、VS Code 的身份与读回检查共用。VS Code 只测指定临时文档读取。',
  '- 模型只收到结构化观察和文字。三种模型的直读图片与 OCR 另见[原型记录](computer-use-pilot-qa.md)。画布以当前工具、拖动方向、像素变化、撤销按钮状态验收。初筛未覆盖任意页面自由导航、多显示器、真实账号登录或 WPS。',
  '- 混合网页使用隔离的无头窗口并允许并发。可见的桌面操作持有唯一的互斥锁。各执行器的浏览器模式和渲染开销有差异。单次结果只用于定位差距。','',
  '## 分组统计','',
  '| 执行器 | 模型 | 分组 | 自主成功 / 已执行 | 接管 | P50 | P95 | 模型 | 工具 | Token | 截图 | 待查 |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|']
for(const engine of engines)for(const model of models)for(const group of groups){
  const rows=[...distinct.values()].filter(r=>r.comparison===engine&&r.model===model&&r.group===group)
  if(rows.length)out.push('| '+[engine,model,group,...stats(rows)].join(' | ')+' |')
}
out.push('','## 任务清单','','每格依次对应 GPT、DeepSeek、Gemini。✓ 为自主成功，× 为未通过，— 为未测。','',
  '| 类别 | 题目 | 混合 | Cua Driver | pi-agent-computer-use |','|---|---|---|---|---|')
for(const t of Object.values(cases.tasks)){
  const cols=engines.map(comparison=>models.map(model=>{
    const r=distinct.get(key({id:t.id,comparison,model}))
    return !r?'—':r.verified&&!r.assisted?'✓':'×'
  }).join(' '))
  out.push('| '+[t.group,t.id,...cols].join(' | ')+' |')
}
out.push('','## 异常与复核','')
if(excluded.length)out.push('- 在发布目录和多页核对任务中，旧验收器把目录里的历史版本匹配到 Latest 标记。修正后只取该标记前最近的版本。')
for(const row of distinct.values())if(!row.verified){
  const reason=row.reason?.includes('timeout')?'超时，最后一步为 '+(row.trace.at(-1)?.action||'未操作')+'，未取得完整结果':
    (row.review||row.reason||'结果异常').replace(/[<>\r\n]/g,' ').slice(0,90)
  out.push('- '+key(row)+'，'+reason)
}
out.push('','## 复核依据','',
  '任务、起点和判定见 [cu-cases.cjs](../scripts/cu-cases.cjs)。本机原始记录位于 dist/cu-bench，报告仅汇总已指定批次。','',
  ...files.map(f=>'- '+f),'')
fs.writeFileSync(path.join(root,'docs/computer-use-comparison.md'),out.join('\n'))
console.log('计入',distinct.size,'待测',180-distinct.size,'排除',excluded.length)
