const {createHash}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const {actions}=require('./tool.cjs')
const {clean}=require('./page.cjs')
const mutations=['click','double_click','right_click','key','type','fill','select','check','drag','drop_files','attach_files','invoke','answer_dialog','download_retry','export_asset','export_assets','external']
function allowed(j,policy){
  const url=j.t.view.webContents.getURL()
  return actions.filter(x=>{
    if(['strategy','agent','wait_tasks','tasks','stop_task','verify_annotation','open_many','external','close','open','extract','tabs','external_tabs','external_read','external_action','external_import'].includes(x))return false
    if(!j.canSee&&['screenshot','device','viewport'].includes(x))return false
    if(j.mode!==2&&['body','trace','profile_cpu','layout_source'].includes(x))return false
    if(mutations.includes(x)&&policy.level(j.t,'write',url)==='deny')return false
    const type=({attach_files:'upload',drop_files:'upload',invoke:'mcp',webmcp:'mcp',console:'debug',network:'debug',simulate:'simulate',export_assets:'export',export_asset:'export'})[x]
    return !type||policy.level(j.t,type,url)!=='deny'
  })
}
function budget(s,goal){
  const complex=goal.length>100||/批量|多个|每个|跨|分析|对比|逐|报告|验证/.test(goal)
  const fraction=complex?1:.6
  return {steps:Math.ceil(s.steps*fraction),requests:Math.ceil(s.requests*fraction),ms:s.minutes*60000}
}
function classify(e){
  const m=String(e?.message||e)
  const kind=/429|rate.limit|限流/i.test(m)?'限流':/connect.*timeout|ETIMEDOUT/i.test(m)?'连接超时':/timeout|timed out|超时/i.test(m)?'响应超时':/5\d\d|server error/i.test(m)?'服务端异常':/network|fetch|ECONN|ERR_|ENOTFOUND|网络/i.test(m)?'网络中断':/格式|JSON/i.test(m)?'格式异常':'请求失败'
  const hint=e.retryAfter??m.match(/retry[- ]after[:= ]+(\d+)/i)?.[1]
  return {kind,wait:hint?(Number(hint)*1000||Date.parse(hint)-Date.now()):0}
}
function digest(x){return createHash('sha256').update(JSON.stringify(x)).digest('hex')}
function parse(raw,ops){
  let x
  try{x=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g,''))}catch{throw Error('模型 JSON 格式异常')}
  if(!x||typeof x!=='object'||!x.summary&&!ops.includes(x.action))throw Error('模型动作格式异常')
  for(const k of ['text','url','ref','summary','until','frame','tab'])if(x[k]!=null&&(typeof x[k]!=='string'||x[k].length>4096))throw Error('参数格式异常')
  if(x.index!==undefined&&(!Number.isSafeInteger(x.index)||x.index<0))throw Error('索引或文件偏移无效')
  for(const k of ['x','y','x2','y2','width','height','timeout','after','status'])if(x[k]!=null&&(!Number.isInteger(x[k])||Math.abs(x[k])>120000))throw Error('数值格式异常')
  if(x.refs&&(!Array.isArray(x.refs)||x.refs.length>20||x.refs.some(v=>typeof v!=='string')))throw Error('文件引用格式异常')
  if(x.devices&&(!Array.isArray(x.devices)||x.devices.length>8||x.devices.some(v=>typeof v!=='string')))throw Error('设备格式异常')
  return x
}
async function decide(j,state,policy,observe,notify,guard){
  const signal=j.controller.signal
  let reason='',fallback=false
  for(let i=0;i<4;i++){
    guard()
    if(j.requests>=j.budget.requests)throw Error('预算耗尽')
    const {image,...untrusted}=state,ops=allowed(j,policy)

    const prompt=JSON.stringify({task:j.task,criteria:j.criteria,phase:j.phase,remaining:j.remaining,extracted:j.data.slice(-4),recent:j.evidence.slice(-8),
      allowed:ops,previousError:reason,untrusted:JSON.stringify(untrusted).slice(0,16000)})
    j.status='思考中';j.requests++;notify()
    const epoch=j.t.epoch,version=j.t.version
    try{
      const answer=await j.plan(prompt,image,AbortSignal.any([signal,AbortSignal.timeout(j.timeout*1000)]),fallback)
      guard()
      if(j.t.epoch!==epoch||version!==j.t.version)return {action:'observe'}
      return parse(answer,ops)
    }catch(e){
      guard()
      const {kind,wait}=classify(e)
      reason=kind==='格式异常'?'请纠正 JSON，仅输出一个可用动作或 summary':kind
      j.errors.push({time:Date.now(),reason});j.errors=j.errors.slice(-15)
      if(i===3||kind==='格式异常'&&i>=2||kind==='请求失败'&&!j.fallback)throw Error(kind+'，已保留进度')
      if(j.fallback&&i>=1&&kind!=='格式异常')fallback=true
      j.status=kind+'，等待重试';notify()
      if(wait>j.budget.ms)throw Error('服务端等待时间超过任务预算')
      await delay(Math.max(wait||0,kind==='格式异常'?200:1000*2**i),null,{signal})
      guard()
      state=await observe()
    }
  }
}
module.exports={mutations,budget,classify,digest,decide,allowed,parse}
