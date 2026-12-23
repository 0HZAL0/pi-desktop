// Self-contained static evidence. No runtime network, external fonts or scripts.
const fs=require('node:fs')
const preview=process.argv.includes('--preview')
const data=JSON.parse(fs.readFileSync(preview?'dist/context-real/trial-preview.json':'docs/context-trial-data.json'))
const output=preview?'dist/context-real/trial-preview.html':'docs/context-trial-report.html'
function render(d){
 const $=s=>document.querySelector(s)
 const ids=d.long.map(r=>r.id)
 const names=['GPT','Gemini','DeepSeek']
 const sum=(a,k)=>a.reduce((s,t)=>s+(t[k]||0),0)
 const fmt=n=>n.toLocaleString('zh-CN'),usd=n=>'$'+(n/500000).toFixed(6)
 const pct=(x,y)=>y?(100*x/y).toFixed(1)+'%':'—'
 function el(t,content,cls){
   const e=document.createElement(t)
   if(content!=null)e.textContent=content
   if(cls)e.className=cls
   return e
 }
 function table(container,cols,rows){
   const grid=el('table'),head=grid.createTHead().insertRow(),body=grid.createTBody()
   for(const s of cols)head.append(el('th',s))
   for(const item of rows){
     const tr=body.insertRow()
     for(const s of item)tr.append(el('td',s))
   }
   $(container).replaceChildren(grid)
 }
 function draw(){
   const i=Number($('#model').value),id=ids[i],filter=r=>!id||r.id===id
   const long=[d.original.filter(filter),($('#pressure').checked?d.long:d.natural).filter(filter)]
   const j=Number($('#type').value)
   const arms=(j===0?[d.pi,d.candidate]:['pi','desktop'].map(a=>(j===1?d.standard:d.final).filter(r=>r.arm===a))).map(group=>group.filter(filter))
   const complete=arms.map(a=>a.filter(r=>!r.partial))
   const matched=complete.map((a,k)=>a.filter(x=>x.delivered&&complete[1-k].some(y=>x.id===y.id&&x.index===y.index&&y.delivered)))
   const data=$('#paired').checked?matched:complete
   const caption=['Pi 原始','新版']
   const cards=$('#cards')
   cards.replaceChildren()
   for(const [k,title,format] of [['tokens','Token',fmt],['cost','费用',usd],['ms','请求耗时',v=>(v/1000).toFixed(1)+' 秒']]){
     const [a,b]=data.map(g=>sum(g,k))
     const box=el('article')
     box.append(el('small',title),el('strong',a?(b>a?'增加 ':'减少 ')+pct(Math.abs(a-b),a):'—',a>=b?'good':'warn'))
     box.append(el('div',format(a)+' → '+format(b)))
     cards.append(box)
   }
   table('#jobs',['方案','交付','首次通过','返工提交','已写摘要','纳入消耗','用量未知'],complete.map((g,k)=>[
     caption[k],g.filter(r=>r.delivered).length+' / '+g.length,
     g.filter(r=>j===0?r.first===100:r.delivered&&r.rework===0).length,
     j===0?g.reduce((s,t)=>s+Math.max(0,t.writes-1),0):sum(g,'rework'),sum(g,'checkpoints'),data[k].length,sum(data[k],'unknown')]))
   $('#scope').textContent=['8 类长日志、2 类低压力任务，55% 自定义阈值。每项独立复验 100 组隐藏输入。',
    '同一项目连续改动六次。新版使用源码试用默认阈值，Pi 使用 SDK 默认触发。',
    '同一项目连续改动六次。新版自定义阈值为 40%，Pi 保持 SDK 默认。'][j]+
    ' 交付和返工按全部已结束任务计算。仅配对开关只影响消耗。'
   table('#recall',['方案','完成阶段','实际回答','可见率','检查点','未完整摘要','Token','已知费用','累计请求秒'],long.map((g,k)=>[
     caption[k],sum(g,'rounds')+' / '+g.length*100,sum(g,'recalled')+' / '+sum(g,'recalledTotal'),pct(sum(g,'visible'),sum(g,'expected')),sum(g,'checkpoints'),
     sum(g,'incomplete'),fmt(sum(g,'tokens')),usd(sum(g,'cost')),(sum(g,'ms')/1000).toFixed(1)]))
   const rows=[]
   for(const n of [20,50,75,100])for(const [k,g] of long.entries()){
     const list=g.flatMap(t=>t.checks.filter(c=>c.p===n))
     const misses=list.flatMap(t=>t.miss.map(key=>({receipts:'凭据',zone:'分区状态',rejected:'失败方案',batch:'批次',exit:'退出码',output:'输出文件',db:'数据库',network:'联网',release:'发布',project:'代号'})[key]||key))
     rows.push([n,caption[k],sum(list,'recalled')+' / '+sum(list,'p'),list.filter(c=>!c.miss.length).length+' / '+list.length,[...new Set(misses)].join('、')||(list.length?'全部正确':'—')])
   }
   table('#audit',['阶段','方案','凭据回忆','整份正确','错漏字段'],rows)
   const plot=$('#chart')
   plot.replaceChildren()
   const svg=(t,obj)=>{
     const e=document.createElementNS('http://www.w3.org/2000/svg',t)
     for(const [k,v] of Object.entries(obj))e.setAttribute(k,v)
     plot.append(e)
     return e
   }
   for(let n=0;n<=100;n+=25){
     const y=190-1.7*n
     svg('path',{d:'M52 '+y+'H790',stroke:'#e0e5e4'})
     svg('text',{x:40,y:y+5,'text-anchor':'end'}).textContent=n+'%'
     svg('text',{x:52+7.38*n,y:213,'text-anchor':'middle'}).textContent=n||1
   }
   for(const [k,g] of long.entries()){
     const coords=[]
     for(let p=1;p<=100;p++){
       const group=g.map(r=>r.metrics[p-1]).filter(Boolean)
       if(group.length!==g.length)break
       coords.push((52+738*(p-1)/99)+','+(190-170*sum(group,'retained')/sum(group,'p')))
     }
     svg('polyline',{fill:'none',stroke:k?'#007363':'#ac5225',points:coords.join(' '),'stroke-width':3,'stroke-dasharray':k?'':'6 3'})
   }
   table('#profiles',['模型','交付','等量比较','尚缺验证'],d.gates.filter(filter).map(g=>[g.id,g.evidence.passed+' / '+g.evidence.jobs,g.matched,
     g.blocked.map(v=>({endurance:'真实样本量',retention:'保留',delivery:'交付',efficiency:'效率',safety:'安全与核验',pilot:'多日试用'})[v]).join('、')||'等待人工审核']))
 }
 for(const [i,id] of ids.entries())$('#model').append(new Option(names[i]+' · '+id,String(i)))
 for(const control of document.querySelectorAll('select,input'))control.onchange=draw
 draw()
}
const header='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
 '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'">'+
 '<title>Pi 上下文管理 · 内部验收</title>'
const content=[
 '<style>*{box-sizing:border-box}body{margin:0;background:#f3f5f3;color:#1d302e;font:15px/1.7 system-ui,"Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}main{max-width:1040px;margin:auto;padding:4vw 20px 70px}h1{font-size:clamp(28px,4vw,43px);margin:8px 0;letter-spacing:-1px}h2{font-size:21px;margin:38px 0 12px}p,small{color:#50635f}header,nav,#cards{display:flex;align-items:center;gap:14px;flex-wrap:wrap}header{justify-content:space-between}article,section,.grid{background:white;border:1px solid #dce3e0;border-radius:12px;overflow:auto;margin:14px 0}article{padding:18px;flex:1;min-width:215px;margin:0}strong{display:block;font-size:26px}.good,b{color:#007363}.warn{color:#ac5225}nav{margin:20px 0}select{background:white;color:inherit;padding:9px;border-radius:7px;border:1px solid #91aaa3;max-width:100%;font:inherit}table{width:100%;border-collapse:collapse;white-space:nowrap;font-size:14px;text-align:right}td,th{padding:12px 14px;border-bottom:1px solid #edf0ef}td:first-child,th:first-child{text-align:left}th{color:#4a625d;background:#f9fbfa}tr:last-child td{border:0}svg{display:block;width:100%;min-width:510px}text{font-size:13px;fill:#4e6861}section{padding:16px}label{display:flex;gap:6px;align-items:center}input{accent-color:#007363}#model{max-width:100%}@media(max-width:550px){main{padding:20px 12px}article{min-width:100%}table{font-size:13px}}</style>',
 '<main><header><b>PI DESKTOP　/　I – L　内部试用</b><select id="model" aria-label="模型"><option value="-1">全部模型</option></select></header>',
 '<h1>上下文管理对照验收</h1><p>仅当前源码目录参加试用。已打包版本和其他目录保持原设置。以下均为真实模型在合成任务上的结果。</p>',
 '<h2>开发任务</h2><nav><select id="type" aria-label="开发任务"><option value="0">十类独立项目</option><option value="1">六阶段 · 源码默认</option><option value="2">六阶段 · 低阈值压力</option></select><label><input type="checkbox" id="paired" checked>仅比较双方均交付的任务消耗</label></nav>',
 '<div id="cards"></div><div class="grid" id="jobs"></div><p id="scope"></p>',
 '<h2>连续 100 阶段的上下文保留</h2><label><input type="checkbox" id="pressure">切换到新版 10% 阈值压力测试</label><p>默认比较源码试用和 Pi SDK 各自的默认策略。图中是每阶段当前可见凭据的比例，表格同时列出实际回答。此组消耗包含摘要和抽查，不包含日常开发请求。</p>',
 '<section><span class="warn">┄ Pi 原始</span>　　 <b>━ 新版</b><svg id="chart" viewBox="0 0 812 225" role="img" aria-label="各阶段凭据可见率"></svg></section>',
 '<p>网关拒绝的请求保留在开销和中断记录中。合计曲线画到所选模型共同完成的阶段，表格按实际进度统计。进度不同时，请分模型查看。</p><div class="grid" id="recall"></div><div class="grid" id="audit"></div>',
 '<h2>扩大启用范围前</h2><div class="grid" id="profiles"></div>',
 '<p>交付按十类项目和六阶段默认任务合计。真实样本量按配置单独计算，离线模拟不抵扣。累计耗时是请求用时之和。费用为可核验的网关美元扣款，未取得账单的超时不按免费处理。详细假设和失败记录见同目录的 context-trial.md。</p></main>'
].join('')
fs.writeFileSync(output,header+content+'<script>('+render.toString()+')('+JSON.stringify(data).replaceAll('<','\\u003c')+')</script></html>\n')
console.log(output)
