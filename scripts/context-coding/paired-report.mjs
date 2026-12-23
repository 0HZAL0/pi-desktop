import fs from 'node:fs'
import assert from 'node:assert/strict'
const source=process.argv[2]||'docs/context-live-data.json'
const data=JSON.parse(fs.readFileSync(source))
assert.equal(data.results.length,12)
assert.ok(data.results.every(r=>r.billed===r.requests))
data.rechecks={}
for(const version of ['recheck','reported']){
 const run=JSON.parse(fs.readFileSync('docs/context-handoff-'+version+'.json','utf8'))
 assert.equal(run.quotaPerUSD,data.quotaPerUSD)
 assert.equal(run.results.length,3)
 assert.ok(run.results.every(r=>r.test==='handoff'&&r.arm==='desktop'&&r.billed===r.requests))
 data.rechecks[version]=run.results
 data.totals[version]={pi:data.totals.handoff.pi,desktop:run.totals.handoff.desktop}
}
const embedded=JSON.stringify(data).replaceAll('<','\\u003c')
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pi 原生与新版压缩 · 真实模型对照</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f6f1;color:#142c30;font:15px/1.65 system-ui,"Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}main{max-width:1160px;margin:auto;padding:40px 24px}header{border-top:5px solid #0e685b;padding-top:14px}h1{font-size:clamp(24px,4vw,40px);letter-spacing:-.03em;line-height:1.25;margin:12px 0}h2{font-size:20px;margin:30px 0 10px}small,.muted{color:#526865}nav{display:flex;gap:8px;flex-wrap:wrap;margin:24px 0 16px}button{font:inherit;color:inherit;background:transparent;border:1px solid #afbfba;padding:6px 18px;border-radius:7px;cursor:pointer}button[aria-pressed=true]{background:#124d46;color:white}article{padding:18px;background:#fff;border:1px solid #dfe6e0;border-radius:12px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(235px,1fr));gap:14px}strong{display:block;font-size:23px;margin-top:6px}b{font-weight:620}.row{margin:6px 0}.bar{height:9px;border-radius:3px;background:#71889b}.new{background:#12806b}.legend{display:flex;gap:24px}.legend i{display:inline-block;width:11px;height:11px;border-radius:2px;margin-right:6px}.old{background:#71889b}.scroll{overflow-x:auto}table{background:white;border-collapse:collapse;width:100%;white-space:nowrap;text-align:right;font-size:14px}td,th{padding:10px 12px;border-bottom:1px solid #dce4e0}th{background:#e8ede8}td:first-child,th:first-child{text-align:left}.good{color:#006c56}.bad{color:#ad4221}p{max-width:80ch}.warn{border-left:4px solid #bc5c2b;padding:8px 14px;background:#fff2e5;max-width:none}summary{cursor:pointer;font-weight:600}details{margin:10px 0}details table{margin:10px 0}.tag{color:#006a5a;letter-spacing:.06em;font-weight:bold}footer{border-top:1px solid #cad6d1;margin-top:36px;padding-top:12px;font-size:13px;color:#526865}@media(max-width:600px){main{padding:24px 14px}}@media print{body{background:#fff}nav,details{display:none}article{break-inside:avoid}main{padding:0}}</style>
<main><header><div class="tag">PI DESKTOP　/　实测记录　·　2026-12-22</div>
<h1>三款模型的交接复测均答对 19 项</h1>
<p>首轮对照覆盖编程和闭卷交接。随后分两步修复进度遗漏，仅复测新版交接。两次复测都与同一份原生数据比较，基线账单只发生一次。</p></header>
<nav><button data-task="coding">首轮编程</button><button data-task="handoff">首轮交接</button><button data-task="all">首轮合计</button><button data-task="recheck">修复节选后</button><button data-task="reported">最终交接复测</button></nav>
<div class="legend"><span><i class="old"></i>原生 Pi</span><span><i class="new"></i>新版</span></div>
<section id="cards" aria-live="polite"></section>
<p class="warn" id="message"></p>
<h2>模型与方案</h2>
<div class="scroll"><table><thead><tr><th>模型</th><th>方案</th><th>结果</th><th>输入</th><th>输出</th><th>总 Token</th><th>其中摘要</th><th>重算费用</th><th>秒</th></tr></thead><tbody id="table"></tbody></table></div>
<p class="muted">编程按最终通过的 11 个公开、41 个隐藏和 100 组追加输入计分。交接按 6 个需求、7 个约束和 6 个进度字段计分，格式无效单列。输入包含缓存读取。</p>
<h2>交接中的关键证据</h2>
<article>首轮新版仅留下第二条凭据 PAR-219。修复节选后，五条完整进度都进入节选，GPT 和 Gemini 答对全部字段，DeepSeek 仍留空部分进度。摘要进一步区分日志所述进度和独立验证的结果后，三款模型均找到了最新凭据 PERF-607 和阻塞 QA-61，样例输出也均正确。每个版本各测一轮。</article>
<h2>逐请求对账</h2><div id="drill"></div>
<footer>来源为 Pi SDK 1.10.0、合成测试项目、真实模型响应和网关逐请求扣费日志。DeepSeek 每百万 Token 的普通输入、缓存命中输入、输出分别按 $0.15、$0.003、$0.60 重算，GPT 和 Gemini 沿用实扣。耗时按各任务独立累计，包含模型等待和本地执行，不等于并行实测的墙钟时长。DeepSeek 请求版本为 1214，响应别名为 deepseek-flash。仅一次配对，结果受缓存、网关和任务结构影响。</footer></main>
<script>
const data=${embedded}
const names={'gpt-6.2-sol':'GPT-6.2-Sol','gemini-4-helium':'Gemini 4 Helium','deepseek-v4.1-flash-1214':'DeepSeek V4.1 Flash'}
const fmt=n=>n.toLocaleString('en-US'),usd=n=>'$'+n.toFixed(6),sec=n=>(n/1000).toFixed(2)
const id=k=>document.getElementById(k)
function draw(task){
 for(const b of document.querySelectorAll('button'))b.setAttribute('aria-pressed',String(task===b.dataset.task))
 const sums=data.totals[task]
 id('cards').innerHTML=[['tokens','总 Token',fmt],['usd','按新价重算',usd],['elapsedMs','累计耗时（秒）',sec]].map(([k,title,format])=>{
 const a=sums.pi[k],b=sums.desktop[k],change=100*(b/a-1)
 return '<article>'+title+'<strong class="'+(change>0?'bad':'good')+'">'+(change>0?'增加 ':'减少 ')+Math.abs(change).toFixed(1)+'%</strong>'+[a,b].map((v,i)=>'<div class="row">'+format(v)+'<div class="bar '+(i?'new':'')+'" style="width:'+100*v/Math.max(a,b)+'%"></div></div>').join('')+'</article>'
 }).join('')
 const repeat=data.rechecks[task]
 const rows=repeat?data.results.filter(r=>r.test==='handoff'&&r.arm==='pi').concat(repeat):data.results.filter(r=>task==='all'||task===r.test)
 const label=r=>names[r.id]+' · '+(r.test==='coding'?'编程':'交接'),arm=r=>r.arm==='pi'?'原生':'新版'
 const score=r=>r.test==='coding'?(r.success?'152/152':'未全过'):(r.scores?r.scores.reduce((s,x)=>s+x,0)+'/19':'格式无效')
 const cells=items=>'<tr>'+items.map(t=>'<td>'+t+'</td>').join('')+'</tr>'
 id('table').innerHTML=rows.map(r=>cells([label(r),arm(r),score(r),fmt(r.input),fmt(r.output),fmt(r.tokens),fmt(r.summaryTokens),usd(r.usd),sec(r.elapsedMs)])).join('')
 id('message').textContent=task==='coding'?'第五阶段后统一加入 12 段大文件读取记录。原生每组发出两次摘要请求，新版先做可逆清理，未调用摘要模型。':task==='handoff'?'交接禁用回读。新版节省了输入，但未保留最新阶段的证据，不能将较低消耗视为质量提升。':'合计包含失败和返修。费用已按 DeepSeek 新价重算，原账单保留在逐请求明细中。'
 if(repeat)id('message').textContent=task==='reported'?'最终复测禁用回读。三款模型都答对 19 项。与修复前的新版相比，Token 增加 6.8%，费用增加 6.3%。':'仅修复节选，未改变交接提示。DeepSeek 已收到最新记录，仍未答对六项进度。'
 id('drill').innerHTML=rows.map(r=>'<details><summary>'+label(r)+' · '+arm(r)+'　'+r.billed+' 笔</summary><div class="scroll"><table><thead><tr><th>阶段</th><th>用途</th><th>输入</th><th>输出</th><th>总 Token</th><th>原账单</th><th>重算费用</th><th>秒</th></tr></thead><tbody>'+r.rows.map(q=>cells([q.phase,{work:'编程',summary:'摘要',audit:'交接'}[q.kind],fmt(q.input),fmt(q.output),fmt(q.total),usd(q.quota/data.quotaPerUSD),usd(q.pricedQuota/data.quotaPerUSD),sec(q.ms)])).join('')+'</tbody></table></div></details>').join('')
}
for(const b of document.querySelectorAll('button'))b.onclick=()=>draw(b.dataset.task)
draw('reported')
</script></html>`
fs.writeFileSync('docs/context-live-report.html',html)
