import fs from 'node:fs'
import assert from 'node:assert/strict'
const preview=process.argv.includes('--preview')
const release=process.argv.includes('--release')
const source=release?(preview?'dist/context-real/release-preview.json':'docs/context-release-h-data.json'):preview?'dist/context-real/long-preview.json':'docs/context-long-data.json'
const data=JSON.parse(fs.readFileSync(source))
assert.equal(data.results.length,6)
if(!preview)assert.ok(data.results.every(r=>r.metrics.length===(release?20:12)))
const rounds=data.groups.pi.rounds.length
const checks=data.groups.pi.rounds.filter(r=>r.check).map(r=>r.p)
const html=`<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Pi 连续压缩实测</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f6f4;color:#1b3039;font:15px/1.65 system-ui,"Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}main{max-width:1170px;margin:auto;padding:36px 24px}header{border-top:5px solid #245c55;padding-top:16px}h1{font-size:clamp(25px,4vw,40px);line-height:1.2;margin:12px 0}h2{font-size:20px;margin:28px 0 12px}small,p,footer{color:#49606a}p{max-width:80ch}nav,.legend{display:flex;flex-wrap:wrap;gap:10px;margin:16px 0}button,select{font:inherit;border:1px solid #a9bbbb;padding:6px 14px;color:inherit;background:#fff;border-radius:8px;cursor:pointer}button[aria-pressed=true]{background:#154c48;color:white}article,.scroll{border:1px solid #d9e2e1;background:white;border-radius:12px;overflow:auto}article{padding:16px}strong{display:block;font-size:23px;line-height:1.55}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(212px,1fr));gap:12px}b{font-weight:600}.pi{color:#445b91}.desktop{color:#087466}.warn{color:#994410;background:#fff2df;padding:12px;border-left:3px solid #d98148}.legend{align-items:center;gap:18px}.legend select{margin-left:auto}table{width:100%;border-collapse:collapse;text-align:right;white-space:nowrap;font-size:14px}td,th{padding:9px 13px;border-bottom:1px solid #e0e8e5}td:first-child,th:first-child{text-align:left}th{background:#eef3f2}svg{display:block;width:100%;min-width:640px}text{font:13px system-ui;fill:#49606a}summary{cursor:pointer;font-weight:600;padding:12px 0}footer{padding-top:20px;margin:22px 0;border-top:1px solid #adbfba;font-size:13px}
@media(max-width:600px){main{padding:20px 13px}button{padding:6px 10px}section{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}article{padding:11px}strong{font-size:20px}small{font-size:11px}}
</style><main>
<header><small>PI DESKTOP　/　真实网关　·　2026-12-22</small>
<h1>连续压缩 ${rounds} 次，还记得多少？</h1>
<p>每条会话连续更新同一份退款导出任务。第 ${checks.join('、')} 次压缩后闭卷交接并提交代码，答案留在评测端。下方可按模型查看各轮表现。</p></header>
<nav id="choose"></nav>
<section id="cards"></section>
<p id="rate"></p>
<div class="legend"><b class="pi">● 原生 Pi</b><b class="desktop">◆ 新版</b>
<select id="mode" aria-label="曲线指标"><option value="summaryChars">摘要字符数</option><option value="visible">历史凭据可见率</option><option value="answer">交接字段正确率</option><option value="code">隐藏用例通过率</option><option value="tokens">累计 Token</option><option value="usd">累计重算费用</option><option value="ms">累计请求秒数</option><option value="summaryTokens">每轮摘要 Token</option></select></div>
<div id="chart" class="scroll"></div>
<p id="hint"></p>
<div class="warn" id="notice"></div>
<h2>${checks.length} 次独立验收</h2>
<div class="scroll" id="checks"></div>
<p>每份回答按 22 项计分，历史凭据一项要求顺序和内容都正确。另列正确回忆的凭据数量。未提交有效回答按零分计，代码在隔离的 QuickJS 中测试。</p>
<h2>每轮资源消耗</h2>
<div class="scroll" id="ledger"></div>
<h2>逐请求复核</h2>
<div id="detail"></div>
<footer id="foot"></footer></main>
<script>
const data=${JSON.stringify(data).replaceAll('<','\\u003c')}
const names={'gpt-6.2-sol':'GPT-6.2-Sol','gemini-4-helium':'Gemini 4 Helium','deepseek-v4.1-flash-1214':'DeepSeek V4.1 Flash'}
const by=k=>document.getElementById(k),fmt=n=>n.toLocaleString('en-US'),sec=n=>(n/1000).toFixed(2),usd=n=>'$'+n.toFixed(6)
const colors=['#445b91','#087466'],arms=['pi','desktop'],arm=k=>k==='pi'?'原生':'新版'
const tr=(a,t='td')=>'<tr>'+a.map(x=>'<'+t+'>'+x+'</'+t+'>').join('')+'</tr>'
const table=(heads,rows)=>'<table><thead>'+tr(heads,'th')+'</thead><tbody>'+rows.map(row=>tr(row)).join('')+'</tbody></table>'
const label=r=>names[r.id]+' · '+arm(r.arm)
let selected='all'
for(const [k,v] of Object.entries({all:'三款合计',...names})){
 const b=document.createElement('button')
 b.textContent=v;b.dataset.key=k;b.onclick=()=>{selected=k;draw()};by('choose').append(b)
}
function draw(){
 for(const b of document.querySelectorAll('nav button'))b.setAttribute('aria-pressed',String(b.dataset.key===selected))
 const items=data.results.filter(r=>selected==='all'||r.id===selected)
 const n=items.length/2
 const series=arms.map(k=>n===3?data.groups[k].rounds:items.find(r=>r.arm===k).metrics)
 const last=series.map(s=>s.at(-1).cumulative)
 by('rate').textContent=last.some(x=>x.billedUsd===null)?'费用按统一新价计算。其中 '+last.reduce((a,x)=>a+x.estimatedRequests,0)+' 笔暂按用量估算，尚未取到账单。':'费用按 DeepSeek 新价统一重算，GPT 和 Gemini 沿用实扣。原账单合计为原生 '+usd(last[0].billedUsd)+'，新版 '+usd(last[1].billedUsd)+'。'
 by('cards').innerHTML=[['tokens','总 Token',fmt],['usd','按新价重算',usd],['ms','累计请求秒数',sec],['requests','请求次数',fmt]].map(([key,title,f])=>{
 const [a,b]=last.map(m=>m[key]),v=100*(b/a-1)
 return '<article>'+title+'<strong>'+(v>0?'+':'')+v.toFixed(1)+'%</strong><small>'+f(a)+' → '+f(b)+'</small></article>'
 }).join('')
 const mode=by('mode').value
 const percent=['visible','answer','code'].includes(mode)
 const datasets=series.map(s=>s.filter(m=>!['answer','code'].includes(mode)||m.check).map(m=>{
 const v=mode==='visible'?100*m.visible/(n*m.p):mode==='answer'?100*m.check.score/(22*n):mode==='code'?(n===3?m.check.code/n:m.check.code.passed):mode==='summaryTokens'?m.summaryTokens:mode==='summaryChars'?m.summaryChars:mode==='ms'?m.cumulative.ms/1000:m.cumulative[mode]
 return [m.p,v]
 }))
 const max=percent?100:Math.max(1,...datasets.flat().map(x=>x[1]))
 const x=p=>93+(p-1)*858/Math.max(1,series[0].length-1),y=v=>220-187*v/max
 const format=v=>percent?v.toFixed(1)+'%':mode==='usd'?usd(v):mode==='ms'?v.toFixed(1):fmt(Math.round(v))
 let svg='<svg viewBox="0 0 1000 266" role="img" aria-label="'+by('mode').selectedOptions[0].text+'">'
 for(let i=0;i<=4;i++){
  const v=max*i/4
  svg+='<text x="78" y="'+(y(v)+4)+'" text-anchor="end">'+format(v)+'</text><path d="M88 '+y(v)+' H970" stroke="#e2e9e5"/>'
 }
 for(let i=1;i<=series[0].length;i++)svg+='<text text-anchor="middle" x="'+x(i)+'" y="245">'+i+'</text>'
 datasets.forEach((arr,j)=>{
  svg+='<polyline fill="none" stroke="'+colors[j]+'" stroke-width="3" points="'+arr.map(([p,v])=>x(p)+','+y(v)).join(' ')+'"/>'
  for(const [p,v] of arr){
   const title='<title>'+arm(arms[j])+' · 第 '+p+' 次 · '+format(v)+'</title>'
   svg+=j?'<path fill="'+colors[j]+'" d="M'+x(p)+' '+(y(v)-5)+' l5 5 -5 5 -5 -5 z">'+title+'</path>':'<circle cx="'+x(p)+'" cy="'+y(v)+'" r="6" fill="white" stroke="'+colors[j]+'" stroke-width="2">'+title+'</circle>'
  }
 })
 by('chart').innerHTML=svg+'</svg>'
 by('hint').textContent=mode==='visible'?'横轴为压缩次数。可见率根据压缩后实际上下文中出现的历史凭据编号计算。模型能否正确回答请切换到交接字段正确率。':percent?'仅第 ${checks.join('、')} 次有独立答案。连线不代表中间轮次实测。':'横轴为压缩次数。累计数据包含全部摘要及闭卷交付请求。'
 if(mode==='summaryChars')by('hint').textContent='横轴为压缩次数。纵轴是提交后摘要正文与 SDK 文件清单的字符数，不含近期消息和新版额外保留的用户原文。合计视图显示三个模型的字符数之和。'
 const interventions=items.flatMap(r=>r.metrics.filter(m=>m.assisted).map(m=>label(r)+' 第 '+m.p+' 次'))
 by('notice').textContent=interventions.length?'以下轮次首个摘要未提交检查点，追加一次长度提示后恢复，费用全部计入。'+interventions.join('，'):'所选会话无额外限长干预。'
 by('checks').innerHTML=table(['模型与方案','压缩次数','交接字段','凭据回忆','代码用例','未通过字段'],items.flatMap(r=>r.metrics.filter(m=>m.check).map(m=>{
 const c=m.check
 return [label(r),m.p,c.score+'/22',c.receipts+'/'+m.p,c.code.passed+'/100',!c.valid?'无有效回答':c.missing.join('、')||'全部通过']
 })))
 by('ledger').innerHTML=table(['压缩次数','方案','可见凭据','输入','输出','总 Token','其中摘要','重算费用','秒'],series[0].flatMap((m,i)=>arms.map((k,j)=>{
 const a=series[j][i];return [m.p,arm(k),a.visible+'/'+(m.p*n),fmt(a.input),fmt(a.output),fmt(a.tokens),fmt(a.summaryTokens),usd(a.usd),sec(a.ms)]
 })))
 by('detail').innerHTML=items.map(r=>'<details><summary>'+label(r)+'　'+r.requests.length+' 笔</summary><div class="scroll">'+table(['轮次','用途','停止原因','输入','输出','原账单','重算费用','秒'],r.requests.map(t=>[t.phase,t.kind==='audit'?'交接及代码':t.assisted?'限长恢复':t.committed?'摘要':'摘要未提交',t.stop,fmt(t.input),fmt(t.output),t.estimated?'待核账':usd(t.quota/data.quotaPerUSD),usd(t.pricedQuota/data.quotaPerUSD),sec(t.ms)]))+'</div></details>').join('')
 by('foot').textContent='${release?'原生组从已核对的第 12 轮副本继续。第 13 轮重申了原始处理顺序。独立诊断结果不参与计分。':''}每个组合一条会话。计时累加各请求，不含组间等待和离线复验。DeepSeek 每百万 Token 的普通输入、缓存命中输入和输出分别按 $0.15、$0.003、$0.60 重算，原始扣费保持不变。另有前期试验 '+data.pilotTotal.requests+' 笔，共 '+usd(data.pilotTotal.usd)+'，未混入正式对照。DeepSeek 返回的别名为 deepseek-flash。'
}
by('mode').onchange=draw
draw()
</script></html>`
fs.writeFileSync(release?(preview?'dist/context-real/release-preview.html':'docs/context-release-h-report.html'):preview?'dist/context-real/long-preview.html':'docs/context-long-report.html',html)
