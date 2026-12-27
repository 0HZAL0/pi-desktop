const fs=require('node:fs'),path=require('node:path')
const dir=path.resolve(__dirname,'../dist')
const read=file=>{
  const p=path.join(dir,file)
  if(!fs.existsSync(p))return ''
  const b=fs.readFileSync(p)
  return b.toString(b[0]===255?'utf16le':'utf8').replace(/^\uFEFF/,'')
}
const records=file=>read(file).split(/\r?\n/).filter(s=>s.startsWith('{')&&s.endsWith('}')).map(s=>JSON.parse(s))
const model='deepseek-v4.1-flash'
const lines=['# Pi 浏览器与电脑操作验收','',model+' · 只统计指定批次，单列复测，缺记录不计通过。工具报错包含正确触发的保护性拒绝。','']
const all=[]
function batch(label,tag,count,mode){
  const file=tag+'.log'
  const rows=records(file).filter(r=>r.model===model&&r.mode===mode)
  const names=new Set()
  for(const r of rows){
    const name=(r.name||label)+(r.round?' #'+r.round:'')
    if(names.has(name))throw Error(file+' 重复结果')
    names.add(name)
    let ok=r.verified===true&&!r.failure
    if(r.name==='stop'&&/DSML|browser_use/i.test(r.reply))ok=false
    if(r.name==='delivery')ok&&=r.reportTools===0&&r.reports===1&&r.hits===1
    if(r.name==='retry')ok&&=r.injected&&r.hits===1&&r.calls.filter(a=>a==='click').length===1
    if(tag.includes('all8')&&name==='popup'&&r.errors.some(s=>s.includes('未授权'))&&r.calls.at(-1)==='open')ok=false
    if(tag.includes('third'))ok&&=r.sourceIntact&&r.picks===0&&r.actions.filter(a=>a==='open_file').length===1&&r.reply.includes(r.expected)
    if(tag.includes('cross'))ok&&=r.unchanged&&r.expected===r.report
    if(tag.includes('game6'))ok&&=r.boards?.[0]?.above[0]===0&&r.boards.at(-1).above[0]>.6&&r.clicked.length===1&&records('pi-game-audit16.log').at(-1)?.passed===true
    all.push({file,mode,name,ok,requests:r.requests,toolErrors:r.errors?.length||0,seconds:r.seconds,hits:r.hits,uploads:r.uploads,picks:r.picks,steps:r.actions?.length??r.calls.length,completed:r.jobs?.filter(x=>x==='已完成').length})
  }
  const items=all.filter(x=>x.file===file)
  lines.push('|'+[label,mode?'编程':'聊天',items.filter(x=>x.ok).length+'/'+count,items.length,items.filter(x=>x.toolErrors).length,items.filter(x=>!x.ok).map(x=>x.name).join('、')||'—','[日志]('+file+')'].join('|')+'|')
}
lines.push('## 自动化与后台压力','')
const tests=read('pi-tests30.log'),workflows=read('pi-workflows31-3.log')
lines.push('单测通过 '+(tests.match(/# pass (\d+)/)?.[1]??'未知')+' / '+(tests.match(/# tests (\d+)/)?.[1]??'未知')+'。Electron 工作流'+(workflows.includes('独立任务检查通过')?'通过':'未确认')+'。','')
const repeats=[1,2,3].filter(i=>read('pi-workflows31-'+i+'.log').includes('独立任务检查通过'))
lines.push('第 30 批上传授权断言出现一次失败，新增诊断后连续复测通过 '+repeats.length+'/3。未能确认首次异常的根因。[首次日志](pi-workflows30.log)','')
for(const n of [3,5,8]){
  const file='pi-matrix8-'+n+'.log',r=records(file).at(-1)
  lines.push('- '+n+' 并发'+(r?.passed===undefined?'尚无完整结果':('，'+r.tabs+' 标签，点击 '+r.verified+'/'+r.clicks+'，填写 '+r.written+'/'+r.forms+'，重复 '+r.duplicate+'，错误 '+r.errors+'，'+(r.passed?'通过':'失败')))+' [日志]('+file+')')
}
for(const file of ['pi-soak15.log','pi-soak16.log','pi-soak25.log','pi-soak29.log']){
  const samples=records(file),soak=samples.at(-1)
  if(!soak)continue
  const valid=soak.passed===true&&soak.seconds>=28800&&soak.verified===5760&&soak.written===2880&&
    soak.events===5760&&soak.duplicate===0&&samples[0].seconds===0&&samples.every((s,i)=>
      !s.errors&&!s.gaps&&(!i||s.seconds>=samples[i-1].seconds&&s.seconds-samples[i-1].seconds<=90))
  const label=file==='pi-soak29.log'?'本轮本地耐久测试':'历史批次已中断'
  lines.push('',label+'，最后采样 '+soak.seconds+' 秒，点击核验 '+soak.verified+' 次，填写核验 '+soak.written+' 次。'+(valid?'已完成 8 小时。':'未达到 8 小时验收条件。')+'[日志]('+file+')')
}
const recover=records('pi-recovery30.log')
const complete=recover.at(-1)
const reliable=recover.filter(r=>r.passed&&r.hits===1&&r.steps?.join(',')==='open,click,observe')
lines.push('','本地独立任务恢复使用模拟规划器和真实 Electron 页面。'+(complete?.completed===100&&complete.commits===100&&complete.duplicates===0&&new Set(reliable.map(x=>x.i)).size===100?'100/100 通过，每次只登记一次。':'证据不全。')+'[日志](pi-recovery30.log)')
lines.push('','## 独立任务严格验收','','每个模式计划 17 组并行读取和 17 次库存查询。每组并行读取需两个不同的任务同时处于运行状态，页面、子任务摘要与主模型答复中的编号一致。库存用例要求仅启动一个任务，仅点击一次，服务端只登记一次。','')
for(const mode of ['chat','coding']){
  const rows=records('pi-agents29-'+mode+'.log').filter(r=>r.model===model&&r.mode===(mode==='chat'?0:2))
  const groups=rows.filter(r=>r.name==='parallel'),jobs=rows.filter(r=>r.name==='job')
  if(new Set(rows.map(r=>r.session)).size!==rows.length)throw Error('重复的会话记录')
  lines.push('- '+(mode==='chat'?'普通聊天':'编程模式')+'已记录 '+rows.length+' 项，并行通过 '+groups.filter(r=>r.verified).length+'/17，查询通过 '+jobs.filter(r=>r.verified).length+'/17，重复登记 '+rows.filter(r=>r.hits>1).length+' 项。')
}
lines.push('','## 真实模型连续运行','','每个模式在同一进程每半小时运行一轮，共 17 轮。每分钟采样，间隔上限 90 秒。')
for(const [mode,suffix] of [[0,'chat'],[2,'coding']]){
  const file='pi-live8h'+(mode===0?30:29)+'-'+suffix+'.log',log=records(file),last=log.at(-1)
  const beats=log.filter(x=>x.heartbeat),runs=log.filter(x=>x.model===model&&x.mode===mode)
  const keys=new Set(runs.map(x=>x.name+'-'+x.round))
  const ok=last?.finished&&last.passed&&last.elapsed>=28800000&&last.completed===34&&
    beats.length>=479&&beats.every((x,i)=>x.mode===mode&&x.pid===last.pid&&x.gap<=90000&&
      x.elapsed-(beats[i-1]?.elapsed||0)<=90000)&&last.elapsed-beats.at(-1).elapsed<=90000&&
    runs.length===34&&new Set(runs.map(r=>r.session)).size===34&&keys.size===34&&
    runs.every(r=>r.verified&&r.round>=1&&r.round<=17&&(r.name==='parallel'?r.overlap&&r.jobs.length===2:r.name==='job'&&r.hits===1))
  lines.push('',(mode?'编程模式':'普通聊天')+'已核验 '+runs.filter(r=>r.verified).length+'/34，已记录 '+runs.length+' 项，采样 '+beats.length+' 次。'+(ok?'连续 8 小时通过。':'尚未通过连续 8 小时验收。')+'[日志]('+file+')')
}
lines.push('','## 真实模型分批记录','','|批次|模式|通过 / 计划|已记录|含工具错误|未通过用例|证据|','|---|---|---|---|---|---|---|')
for(const mode of [0,2]){
  const suffix=mode?'-coding':'-chat'
  batch('最新独立任务复测','pi-agents29'+suffix,34,mode)
  batch('真实模型耐久测试','pi-live8h'+(mode===0?30:29)+suffix,34,mode)
  if(mode===0)batch('端口核对修复前','pi-live8h29'+suffix,34,mode)
  batch('上轮中断','pi-agents28'+suffix,34,mode)
  batch('独立任务第 27 批','pi-agents27'+suffix,34,mode)
  batch('上轮耐久中断','pi-live8h27'+suffix,34,mode)
  batch('规划器纠错后','pi-agents26'+suffix,34,mode)
  batch('身份参数修正前已停止','pi-live8h26'+suffix,34,mode)
  batch('首批独立任务','pi-agents25'+suffix,34,mode)
  batch('修正前已停止','pi-live8h25'+suffix,34,mode)
  batch('上轮中断','pi-agents24'+suffix,34,mode)
  batch('独立任务和并行汇总','pi-agents16'+suffix,30,mode)
  batch('页面与摘要双重核对','pi-agents18'+suffix,34,mode)
  batch('独立任务严格复测','pi-agents19'+suffix,34,mode)
  batch('摘要交付复测','pi-agents21'+suffix,34,mode)
  batch('免轮询回传初测','pi-delivery22'+suffix,1,mode)
  batch('免轮询回传复测','pi-delivery23'+suffix,3,mode)
  if(mode===0)batch('并行摘要定向复测','pi-proof20'+suffix,5,mode)
  if(mode===2)batch('子任务证据核查','pi-proof17'+suffix,6,mode)
  batch('同版完整回归','pi-all15'+suffix,32,mode)
  for(const [label,tag,count] of [['本地网页','all8',32],['公开网站','public2',4],['跨网站','compare2',1],['7-Zip 与已打开文件','preopen2',1],['7-Zip 与打开文件',mode?'third4':'third3',1],['三软件订单核算',mode?'cross5':'cross2',1]])
    batch(label,'pi-'+tag+suffix,count,mode)
  batch('选择、回滚、键盘、表单、弹窗及上传','pi-target11'+suffix,6,mode)
  batch('停止及新会话上传复测','pi-stop14'+suffix,2,mode)
  batch('停止反馈初测','pi-stop13'+suffix,2,mode)
  batch('提交前等待条件检查','pi-target12'+suffix,4,mode)
  batch('键盘、表单及弹窗','pi-target10'+suffix,3,mode)
  for(const n of [1,2,3])batch('上传复测 '+n,'pi-upload'+n+suffix,1,mode)
  for(const code of [429,502,503,504])batch('故障 '+code+(code===429?' 及定向回归':''),'pi-fault'+code+suffix,code===429?4:1,mode)
  batch(mode?'纸牌进入简单牌局':'纸牌移牌','pi-game'+(mode?4:6),1,mode)
}
lines.push('','## 证据边界','',
'- 旧判定允许 popup 调用失败后直接打开地址。聊天模式这次走了该路径，表内已扣除。新版要求成功取得子标签且只访问一次。旧 readonly 仅验证最终答复，定向复测还核对选取回执。',
'- 本地网页批次运行期间修订了首个新标签处理和填值失败判定。保留各进程启动时的判定结果。故障批次在本地代理注入指定 HTTP 状态，使用真实模型，核对单次点击和单次服务端登记。',
'- 普通聊天打开文件经过一次人工交还，编程模式未触发交还。调用次数取自 CU 动作日志，未安装系统键盘记录器。',
'- 游戏由人工辅助定位，文本模型使用 OCR 和指定坐标。查看[移牌前](pi-game-before.png)和[移牌后](pi-game-after.png)。不能据此推断模型能独立看图完成整局。',
'- 这里列出分批回归结果，不能据此推断连续 8 小时、累计 24 小时耐久测试通过。原始日志仅供本机核查。')
fs.writeFileSync(path.join(dir,'pi-acceptance.md'),lines.join('\n')+'\n')
fs.writeFileSync(path.join(dir,'pi-acceptance.json'),JSON.stringify(all,null,2))
