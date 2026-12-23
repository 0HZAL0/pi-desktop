const fs=require('node:fs')
const preview=process.argv.includes('--preview')
const d=JSON.parse(fs.readFileSync(preview?'dist/context-real/trial-preview.json':'docs/context-trial-data.json'))
const lines=[],add=(...args)=>lines.push(...args,'')
const n=x=>x.toLocaleString('en-US'),money=x=>'$'+(x/500000).toFixed(6),sec=x=>(x/1000).toFixed(1)
const pct=x=>(100*x).toFixed(2)+'%'
const delta=(a,b)=>a?(b>a?'增加 ':'减少 ')+pct(Math.abs(a-b)/a):'—'
const sum=(a,k)=>a.reduce((s,t)=>s+(t[k]||0),0)
const total=a=>Object.fromEntries(['tokens','cost','ms'].map(k=>[k,sum(a,k)]))
const resource=r=>[n(r.tokens),money(r.cost),sec(r.ms)]
const ratio=(a,b)=>[delta(a.tokens,b.tokens),delta(a.cost,b.cost),delta(a.ms,b.ms)]
const arm=(a,k)=>a.filter(t=>t.arm===k)
const labels=['GPT','Gemini','DeepSeek']
const table=(header,rows)=>add('| '+header.join(' | ')+' |','|'+header.map((_,i)=>i?'---:':'---').join('|')+'|',...rows.map(row=>'| '+row.join(' | ')+' |'))
const costs=['Token','费用（美元）','累计请求秒']
const group=(name,a,b)=>[name,...ratio(a,b)]
const {paired,groups}=d
const complete=d.long.map((r,i)=>[r,d.natural[i],d.original[i]].every(v=>v.rounds===100))
const full=rows=>total(rows.filter((_,i)=>complete[i]))
add('# Pi 上下文管理 · I–L 源码试用验收')
add('**建议限于当前源码目录默认试用。** 三个模型在十类小项目与六阶段任务中都完成了新版交付。长工具输出改为可回读节选带来了明显收益。低阈值频繁生成摘要会增加等待时间。按配置累计的真实请求量和多日使用证据仍不足，正式默认名单保持为空。')
add('[交互报告](context-trial-report.html) · [脱敏数据](context-trial-data.json) · [试用开关与恢复](context-window.md) · [H 批次](context-release-h-comparison.md)')
add('## 主要结果')
table(['相对原始 Pi 的变化','Token','费用','请求耗时'],[
 group('十类项目，双方都交付的 '+paired.pairs+' 对',paired.pi,paired.candidate),
 group('六阶段开发，各自默认',total(arm(d.standard,'pi')),total(arm(d.standard,'desktop'))),
 group('六阶段开发，新版 40% 阈值',total(arm(d.final,'pi')),total(arm(d.final,'desktop'))),
 group('100 阶段交接，各自默认',full(d.original),full(d.natural)),
 group('100 阶段交接，新版 10% 压力',full(d.original),full(d.long))])
add('100 阶段消耗只比较三组均跑满的模型（'+labels.filter((_,i)=>complete[i]).join('、')+'）。中断组单列，所有已发请求纳入总账。')
add('各组的内容、触发方式与计费负载不同。耗时为请求时间之和，含失败等待。并发使它大于实际经过时间。每个模型每种设置只跑一条长轨迹，缓存、服务负载与模型采样都有影响。不能将某组节省比例外推到所有工作。')
add('## I · 长期保留')
add('每个阶段注入用户指示、合成核对表与含唯一凭据的工具结果。模型生成摘要并在第 20、50、75、100 阶段回答同一份闭卷问卷，合计 245 个凭据检查机会。每 25 阶段重建 SDK 会话并比较工作上下文。只计摘要和问卷的开销。')
add('按 GPT、Gemini、DeepSeek 的顺序使用 32,768、40,960、49,152 的模拟窗口。原始方案调用 Pi 的估算、默认触发、切点和摘要函数。原始 Pi 不经过桌面端的请求预算保护，模拟窗口用于触发，实际网关可接受更大的请求。新版使用同样窗口和桌面续接逻辑。压力组固定 10% 阈值，目的是每阶段都提交检查点。默认组按各自策略自然触发。')
const rows=[],answers=[]
const names={zone:'分区状态',project:'代号',db:'数据库',network:'联网',release:'发布',rejected:'失败方案',batch:'批量',exit:'退出码',output:'输出文件',receipts:'凭据'}
for(const [i,label] of labels.entries())for(const [key,g] of [['原始',d.original],['默认',d.natural],['压力',d.long]]){
 const r=g[i],name=label+' '+key
 rows.push([name,r.rounds,r.checkpoints,r.summaries,r.incomplete,pct(r.visible/r.expected),r.recalled+'/'+r.recalledTotal,...resource(r)])
 answers.push([name,...[20,50,75,100].map(p=>{const c=r.checks.find(a=>a.p===p);return c?c.recalled+'/'+p+(c.miss.length?'，错漏'+c.miss.map(v=>names[v]||v).join('、'):''):'—'})])
}
table(['模型与设置','阶段','写入','摘要请求','未完整返回','可见率','回忆',...costs],rows)
table(['模型与设置','第 20 阶段','第 50 阶段','第 75 阶段','第 100 阶段'],answers)
const stopped=[]
for(const [key,g] of [['原始',d.original],['默认',d.natural],['压力',d.long]])for(const [i,r] of g.entries()){
 if(r.rejections?.length)stopped.push([labels[i]+' '+key,r.rounds,r.rejections.map(t=>'阶段 '+t.p+' HTTP '+t.http).join('，')])
}
if(stopped.length){
 add('网关拒绝记录如下。HTTP 429 对应并发预留，单路恢复压力组时收到 HTTP 403 额度错误。随后暂停 Gemini 调用。保留原始请求和上一个有效检查点，中断阶段不计入完成。')
 table(['组别','完成阶段','拒绝记录'],stopped)
}
add('可见率按各阶段投影中可找回的凭据数合计，分母为各阶段应有凭据数之和。回忆检查实际回答中的编号，整份问卷还要求数量、顺序和另外九项状态全部匹配。可见不保证回答正确。重复检查同一编号也不代表独立抽样。')
add('原始 Pi 在切开同一轮时可能发出两次摘要请求。基准按 SDK 返回且实际写入计数，单列未完整返回的请求。DeepSeek 原始组第 19 阶段一次摘要超时后仍有部分结果写入，网关记录了 31,365 Token。该现象来自 SDK 函数级回放，不能据此推断安装版一定写入相同结果。新版对不完整回复拒绝提交。')
add('离线另有 '+d.simulation.sessions+' 条连续 100 次的测试轨迹及 '+n(d.simulation.independent)+' 次独立压缩。独立组在 8K、16K、32K、64K、128K 窗口各 600 次。两组均采用模拟提供商，验证切点、保留、可重建性与预算，不能充当真实模型 99.9% 成功率的证据。')
add('## J · 自主开发')
add('模型分别为 '+d.long.map(r=>'「'+r.id+'」').join('、')+'。三者通过同一网关的 OpenAI Chat 兼容接口执行对照。工具将文件写入隔离目录。模型可自行读写并调用测试工具，生成的代码只在限制内存和时间的 QuickJS 中运行。未授予系统终端或任意文件访问权限。')
add('十类合成小项目包含'+d.pi.slice(0,10).map(r=>r.name).join('、')+'。每项最多 8 步，核对指定文件、公开测试、落盘代码和 100 组隐藏输入。首次通过按第一版代码通过全部隐藏用例计。新版阈值 55%，8 类项目附带长日志，另 2 类低压力。')
table(['方案','交付','首次通过','隐藏通过','回读','节选','摘要',...costs],Object.entries({原始:groups.pi,初测:groups.first,修订后:groups.candidate}).map(([k,v])=>[k,v.passed+'/30',v.first+'/30',v.hidden+'/3000',v.reads,v.edits,v.checkpoints,...resource(v)]))
add('原始组 Gemini 多阶段流水线有一次请求超时，未取得可匹配的请求标识，账单和 Token 总量仅为已知部分。交付率计入失败，资源比较同时剔除双方这一个任务。配对的原始组为 '+n(paired.pi.tokens)+' Token、'+money(paired.pi.cost)+'、'+sec(paired.pi.ms)+' 秒，新版为 '+n(paired.candidate.tokens)+' Token、'+money(paired.candidate.cost)+'、'+sec(paired.candidate.ms)+' 秒。')
add('初测中 DeepSeek 在跨文件重构中反复翻页。修订了回读说明及测试中单个任务的分页去重范围。修订后在相同输入上重跑完整新版组，沿用原始对照。十类项目未触发新版摘要，因此单独增加六阶段连续开发。')
add('### 六阶段连续开发')
add('每次都在上阶段的四个脚本上继续工作，每阶段最多 5 步和 3 次提交。每次提交落盘后运行公开测试。最终另验 41 个隐藏用例和 100 组差分输入。返工按阶段内首次提交后的额外提交计。')
const dev=[]
for(const [key,g] of [['默认',d.standard],['压力',d.final]])for(const [i,t] of g.entries()){
 if(t.partial)continue
 dev.push([labels[Math.floor(i/2)]+' '+key+' '+(t.arm==='pi'?'原始':'新版'),t.publicScore.passed+'/11',t.hidden.passed+'/41',t.extra.passed+'/100',t.rework,t.checkpoints,...resource(t)])
}
table(['组别','公开','隐藏','差分','返工','写入',...costs],dev)
add('此前压力初测中 GPT 新版第六阶段反复读取，达到步数上限，隐藏 38/41、差分 60/100。检查发现评测工具缺少历史回读分支，且刚读到的小文件可能立即被节选。补齐回读，保留有空间容纳的近期小文件，两边全部重跑。原始失败保留在数据 earlier 组，复测见 final，另跑的默认策略见 standard。')
add('资源收益有明显的模型差异。默认六阶段任务中，GPT 的费用从 $0.167592 升至 $0.189902，DeepSeek 累计请求时间从 39.6 秒增至 45.2 秒。建议保留默认触发方式，尤其不要为节省 Token 盲目降低阈值。DeepSeek 长任务默认组前两次交接分别答错数据库和分区状态，尽管凭据全部可见。日常试用仍需核对实际需求。')
add('## K · 保护和兼容')
add('桌面回归 '+d.checks.filter(x=>x.ok).length+'/'+d.checks.length+' 组，含 232 项单元测试、断管写入、进程异常、自动暂停、完整窗口、并行会话、检查点恢复、历史转移和真实 Electron 界面。测试发现完成通知可能先于压缩结果到达，已在结算前确认消息顺序。')
table(['协议','模型','请求通过'],d.protocol.map(p=>[p.api,p.id,p.success?'3/3':'待核实']))
add('每个协议仅验证了网关的指定路由与模型组合，含普通请求、摘要、带工具历史的续接。没有覆盖所有供应商的直连版本。恢复在新分支中进行，不覆盖原记录，也不回滚文件。')
add('## L · 默认范围与剩余条件')
const blocked={endurance:'真实压缩样本量',retention:'上下文保留',delivery:'任务交付',efficiency:'资源消耗',safety:'安全及完整性',pilot:'多日试用'}
table(['模型','交付（原始 → 新版）','配对数','Token','费用','请求耗时','仍缺'],d.gates.map(g=>[g.id,g.evidence.nativePassed+' → '+g.evidence.passed,g.matched,...ratio(g.evidence.native,g.current),g.blocked.map(x=>blocked[x]).join('、')]))
add('交付和资源门槛合并十类项目与默认六阶段任务，各模型 11 项。要求交付不下降，双方通过的任务合计 Token 与费用各降低至少 20%，请求耗时不增加。单项仍可能退步。保留按默认策略交接组核对可见率至少 99.5%、凭据回忆率不低于原始 Pi。耐久要求最长连续 100 次，并按配置积累至少 3,000 次真实摘要尝试，成功率至少 99.9%。以上是项目验收目标，不代表统计置信保证。')
add('当前只在指定源码目录试用。内部至少 3 个真实活跃日，再按权限依次评估至少 7 天推荐试用和 7 天限定配置试用。需人工核对丢需求、越权、重复执行、额外收费和恢复情况。经过天数、调用量、模拟数据均不能自动扩大范围。未重新打包、安装、公开发布或启动其他用户试用。')
add('## 计费与复核')
add('本轮含初测、复测、协议验证和预跑，合计 '+n(d.total.calls)+' 个已结束请求。可核验 '+n(d.total.tokens)+' Token、'+money(d.total.cost)+'。其中 '+d.total.recovered+' 笔用量由账单补回，'+d.total.unknown+' 笔用量或费用未知，'+d.total.estimated+' 笔按费率估计。采用本次网关真实扣款，每美元 500,000 额度单位，DeepSeek 采用调整后的价格。请求标识仅在本机以散列匹配。上述费用不含此前 H 批次。')
const code=s=>String.fromCharCode(96)+s+String.fromCharCode(96)
add('本地运行 '+code('node scripts/context-source.cjs status')+' 检查当前目录开关与匿名计数，'+code('npm run test:context-release')+' 执行离线回归。有完整本地实验记录时，使用 '+code('node scripts/context-coding/trial-evaluate.mjs --checks=回归目录 --export')+' 复验，随后运行 '+code('node scripts/context-coding/trial-report.cjs')+' 和 '+code('node scripts/context-coding/trial-summary.cjs')+'。发布数据不含原始会话、代码、网关密钥或请求标识。')
fs.writeFileSync(preview?'dist/context-real/trial-preview.md':'docs/context-trial.md',lines.join('\n'))
