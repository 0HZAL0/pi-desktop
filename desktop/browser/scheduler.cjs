const {createHash}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const {actions,codingOnly,pageWrites}=require('./tool.cjs')
const {clean}=require('./page.cjs')
const mutations=['click','double_click','right_click','key','type','fill','select','check','drag','drop_files','attach_files','invoke','answer_dialog','download_retry','export_asset','export_assets','external']
const debugActions=new Set(['inspect','diagnostics','console','network','performance','body','trace','profile_cpu','layout_source',
  'responsive','comparison','assets','manifest','thumbnail','export_asset','export_assets'])
const permissions={attach_files:'upload',drop_files:'upload',invoke:'mcp',webmcp:'mcp',simulate:'simulate',device:'simulate',
  viewport:'simulate',responsive:'simulate',manifest:'export',thumbnail:'export',export_assets:'export',export_asset:'export'}
function allowed(j,policy){
  const url=j.t.view.webContents.getURL()
  const denied=type=>policy.data?.preset==='read'||policy.level(j.t,type,url)==='deny'
  const readOnly=denied('write')||
    j.t.child&&policy.level(j.t,'write',j.t.child.origin)==='deny'
  const noDebug=denied('debug')
  return actions.filter(x=>{
    if(['strategy','agent','wait_tasks','tasks','stop_task','verify_annotation','open_many','external','close','open','tabs','external_tabs','external_read','external_action','external_import'].includes(x))return false
    if(!j.canSee&&['screenshot','device','viewport'].includes(x))return false
    if(j.mode!==2&&codingOnly.has(x))return false
    if(readOnly&&(pageWrites.has(x)||mutations.includes(x)))return false
    if(noDebug&&debugActions.has(x))return false
    return !permissions[x]||!denied(permissions[x])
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
function requiredClicks(text){
  // Quoted control names can contain punctuation, conditionals and even verbs.
  const plain=text.replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|【[^】]*】|"[^"]*"|(?<!\w)'[^']*'(?!\w)/g,'目标')
  const click=/点击|单击|双击|\b(?:double[- ]?)?click\b(?![- ](?:rate|count|through|event))/gi
  const metric=/^(?:率|量|次数|数|区域|事件(?:记录)?|记录|位置)(?=$|[\s。！？、：:，,]|的|和|与|为|是|有多少|是多少|变化|趋势|统计|(?:别|不要|禁止)(?:执行)?点击)/
  const readMetric=/(?:查看|看看|看下|看一看|只看|仅看|查阅|获取|读取|统计|分析|显示|报告|汇总|对比|检查|浏览|导出)(?:一下)?(?:当前|页面|按钮|用户|的|各项|全部|历史|\s)*$/
  const conditional=/若|如果|必要时|仅当|只有|当.+时|^可选|\b(?:if|unless|only when)\b/i
  const negative=/(?:只读|仅读|禁止|严禁|不得|勿|无需|避免|不(?:要|用|可|允许|得|能|必|准|许)?|别|未(?:曾)?|可(?:以)?)\s*(?:在.{1,30}?)?(?:直接|再次|再|随意|尝试|去|主动|手动|自动)*\s*$|\b(?:without|avoid|never|not|don['’]t)\b(?:\s+(?:ever|also|directly|double))*$/i
  const required=new Set()
  for(const sentence of plain.split(/[。；;！!\n]/)){
    let previous=0
    for(const match of sentence.matchAll(click)){
      const clauses=sentence.slice(previous,match.index).split(/[,，]|然后|接着|随后|而要|\bthen\b/i)
      const prefix=clauses.pop().trim()
      previous=match.index+match[0].length
      const suffix=sentence.slice(previous).split(/[,，]|然后|接着|随后|\bthen\b/i)[0]
      const reading=readMetric.test(prefix)
      const numberedRecord=/^记录\s+(?:第\s*)?\d/.test(suffix)&&!reading
      if(match[0]==='点击'&&metric.test(suffix)&&!numberedRecord)continue
      if(match[0]==='点击'&&reading&&/^\s*(?:统计|分布|热力图|数据|操作|行为|详情|次数|记录|事件|位置|数量|率)/.test(suffix))continue
      // Match the prohibition immediately before this action, even when
      // there is no comma between a metric and the following prohibition.
      const intent=prefix.replace(/(?:执行|进行)?\s*(?:所有|任何|全部|一切|每一次|一次|任何一次)(?:的)?\s*$|(?:执行|进行)\s*$/,'').trimEnd()
      if(/(?:跳过|省略|略过|取消)$/.test(intent)||negative.test(intent))continue
      if(/是否(?:需要|可以|应该|要|能|允许|可|已经)?\s*$/.test(prefix)||
        conditional.test(prefix)||conditional.test(clauses.at(-1)?.trim()||''))continue
      if(/\b(?:if|unless|only when)\b/i.test(suffix)&&!/\b(?:check|verify|confirm)\b/i.test(suffix))continue
      required.add(/双击|double/i.test(match[0])?'double_click':'click')
    }
  }
  return required
}
function completionIssue(j,choice){
  if(choice.completed===false||!choice.summary?.trim())return '任务未完成，需复核'
  const required=requiredClicks([j.task,j.criteria].filter(Boolean).join('\n'))
  const double=j.didDoubleClick||j.evidence.some(e=>e.action==='double_click'&&e.verified!==false)
  if(required.has('double_click')&&!double)return '任务要求双击，但没有对应的执行记录，请复核后再继续'
  if(required.has('click')&&!double&&!j.didClick&&!j.evidence.some(e=>e.action==='click'&&e.verified!==false))
    return '任务要求点击，但没有对应的执行记录，请复核后再继续'
}
function parse(raw,ops){
  let x
  try{x=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g,''))}catch{throw Error('模型 JSON 格式异常')}
  if(!x||typeof x!=='object'||x.summary&&x.action||!x.summary&&!ops.includes(x.action))throw Error('模型动作格式异常')
  if(x.completed!==undefined&&typeof x.completed!=='boolean')throw Error('完成状态格式异常')
  for(const k of ['text','url','ref','summary','until','frame','tab'])if(x[k]!=null&&(typeof x[k]!=='string'||x[k].length>4096))throw Error('参数格式异常')
  if(x.index!==undefined&&(!Number.isSafeInteger(x.index)||x.index<0))throw Error('索引或文件偏移无效')
  for(const k of ['x','y','x2','y2','width','height','timeout','after','status'])if(x[k]!=null&&(!Number.isInteger(x[k])||Math.abs(x[k])>120000))throw Error('数值格式异常')
  if(x.refs&&(!Array.isArray(x.refs)||x.refs.length>20||x.refs.some(v=>typeof v!=='string')))throw Error('文件引用格式异常')
  if(x.devices&&(!Array.isArray(x.devices)||x.devices.length>8||x.devices.some(v=>typeof v!=='string')))throw Error('设备格式异常')
  return x
}
// Keep action outcomes and references intact, even for very long page snapshots.
function packState(state,limit=16000){
  const full=JSON.stringify(state)
  if(full.length<=limit)return full
  const result={truncated:true}
  const fit=(key,value,max=limit)=>{
    if(value===undefined)return
    result[key]=value
    if(JSON.stringify(result).length>max)delete result[key]
  }
  // Document offsets refer to the sanitized text. Reserve space before attachment lists.
  if(typeof state.untrusted==='string'&&Number.isSafeInteger(state.total)){
    const start=state.offset??Math.max(0,(state.next??state.total)-state.untrusted.length)
    const page=n=>({offset:start,total:state.total,next:n<state.untrusted.length?start+n:state.next,untrusted:state.untrusted.slice(0,n)})
    let lo=0,hi=state.untrusted.length
    while(lo<hi){
      const mid=Math.ceil((lo+hi)/2)
      if(JSON.stringify({...result,...page(mid)}).length<=limit)lo=mid
      else hi=mid-1
    }
    if(lo<state.untrusted.length&&/[\uD800-\uDBFF]/.test(state.untrusted[lo-1]))lo--
    Object.assign(result,page(lo))
  }
  for(const k of ['tab','origin','path','title','verification','error','dialog','scrollY','remainingY','viewportHeight','totalElements','networkSeq','ref','width','height','pages','files'])
    fit(k,state[k],6000)
  fit('text',state.text?.slice?.(0,4000),10500)
  if(Array.isArray(state.elements)){
    result.elements=[]
    let remaining=limit-JSON.stringify(result).length
    for(const el of state.elements){
      const cost=JSON.stringify(el).length+1
      if(cost>remaining)continue
      result.elements.push(el);remaining-=cost
    }
  }
  for(const [key,value] of Object.entries(state)){
    if(Object.hasOwn(result,key)||key==='elements')continue
    if(!Array.isArray(value)){fit(key,value);continue}
    const rows=[]
    fit(key,rows)
    if(result[key]!==rows)continue
    let remaining=limit-JSON.stringify(result).length
    for(const row of value){
      const cost=JSON.stringify(row).length+1
      if(cost>remaining)break
      rows.push(row);remaining-=cost
    }
  }
  return JSON.stringify(result)
}
async function decide(j,state,policy,observe,notify,guard,review=false){
  const signal=j.controller.signal
  let reason='',fallback=false,summaryOnly=false
  const rewrite='摘要中网址与正文连写，脱敏可能丢失结果。仅依据已取得的页面证据重写 summary，先给出用户所需的结果原文。若要求网址，请将网址单独放在最后一行，与正文用换行分隔。不要执行任何操作。'
  for(let i=0;i<4;i++){
    guard()
    if(j.requests>=j.budget.requests)throw Error('预算耗尽')
    const {image,...untrusted}=state,ops=review||summaryOnly?['handoff']:allowed(j,policy)

    const protocol=summaryOnly||review?'只允许总结或交还。':'浏览器已连接。返回 JSON 即可请求执行 allowed 中的一步动作，不依赖原生工具调用。未收到执行结果前不得报告动作完成。需要视口以外的正文时可用 extract 只读分页，首次省略 index，后续将 next 作为 index，无 next 时停止。'
    const simpleText=state.totalElements===0&&state.remainingY===0&&state.text?.trim()&&state.text.length<=1200
    const prompt=JSON.stringify({protocol,task:j.task,criteria:j.criteria,
      summaryFormat:'summary 先给页面结果原文和必要证据。没有要求网址就省略网址。若明确需要网址，放在最后一行，前面换行，后面不加标点或正文。',
      phase:j.phase,remaining:j.remaining,extracted:j.data.slice(-4),recent:j.evidence.slice(-8),
      clickHint:j.didClick?'已执行点击。先看本次 text 和最近的 excerpt。结果已出现就直接返回 summary，尚未出现用 wait，勿刷新或重复点击已操作的控件。':undefined,
      documentHint:simpleText?'当前页面没有可交互控件，已到正文末尾。untrusted.text 是实际可见正文。若可直接回答，立即以 summary 交付原文，网址另起一行。无需查询网络请求正文或查找框架。':undefined,
      allowed:ops,review:review?'停止重复观察。逐项核对验收条件，只有全部满足才输出包含具体证据的 summary，否则返回 {"action":"handoff"}。':undefined,noProgress:j.noProgress?'多次观察没有变化，已有充分证据则返回 summary，否则选择不同的安全方式核实，不能重复提交。':undefined,previousError:reason,untrusted:packState(untrusted)})
    j.status='思考中';j.requests++;notify()
    const epoch=j.t.epoch,version=j.t.version
    try{
      const answer=await j.plan(prompt,image,AbortSignal.any([signal,AbortSignal.timeout(j.timeout*1000)]),fallback)
      guard()
      if(j.t.epoch!==epoch||version!==j.t.version){
        if(summaryOnly)throw Error('摘要复核期间页面已变化')
        return {action:'observe'}
      }
      const choice=parse(answer,ops)
      // A side model can mistake the lack of provider-native tools for a
      // missing browser. Correct that once, only before any input was sent.
      if(i===0&&!j.changed&&!j.pending&&!j.t.uncertain&&ops.includes('click')&&
         state.elements?.some(e=>e.inView&&!e.disabled&&e.role==='button')&&
         /(?:没有|未提供|缺少|未配置|无可用|无法调用).{0,18}(?:浏览器|操作工具|点击工具)|浏览器工具不可用|no (?:available )?browser tools/i.test(choice.summary||'')){
        reason='当前使用 JSON 操作协议，无需调用外部工具。allowed 是实际可执行的动作。请核对现有页面，按目标返回一个 JSON 动作或有依据的总结。'
        continue
      }
      // Keep URL redaction strict. Never split a possibly sensitive path or
      // query string into visible text, nor echo the rejected answer.
      if(choice.summary&&/https?:\/\/\S*[，。；：、！？）】」]\S/i.test(choice.summary)){
        // A URL can only be separated locally if it is the exact observed
        // public URL. Keep queries, fragments and unknown URLs opaque.
        const url=j.url
        if(url&&/^https?:\/\/[^?#\s@]+$/.test(url)){
          const visible=clean(state.text)
          const ids=new Set(visible.match(/[A-Za-z0-9_-]+/g))
          choice.summary=choice.summary.replace(/https?:\/\/\S+/gi,token=>{
            const rest=token.slice(url.length)
            const result=rest.slice(1).replace(/[。！]$/,'')
            if(!token.startsWith(url)||!/^([，。；：、！？）】」])/.test(rest)||!result)return token
            // Only a fixed label may precede a separately verified ID.
            // Never salvage an arbitrary suffix of a URL or a partial ID.
            const labeled=/^(?:页面|返回|结果)?(?:编号|结果|序号|订单号)(?:为|是|[:：])?([A-Za-z0-9_-]{4,24})$/.exec(result)
            const verified=labeled?ids.has(labeled[1]):visible.includes(result)
            return verified?url+' '+rest:token
          })
          if(!/https?:\/\/\S*[，。；：、！？）】」]\S/i.test(choice.summary))return choice
        }
        summaryOnly=true
        throw Error('摘要格式异常')
      }
      return choice
    }catch(e){
      guard()
      const {kind,wait}=classify(e)
      reason=summaryOnly?rewrite:kind==='格式异常'?'格式错误，本次没有执行操作。请仅输出一个可用 action 和参数，完成后只输出 summary，不能同时包含两者。':kind
      j.errors.push({time:Date.now(),reason});j.errors=j.errors.slice(-15)
      if(i===3||kind==='格式异常'&&i>=2||kind==='请求失败'&&!j.fallback)throw Error(kind+'，已保留进度')
      if(j.fallback&&i>=1&&kind!=='格式异常')fallback=true
      j.status=kind+'，等待重试';notify()
      if(wait>j.budget.ms)throw Error('服务端等待时间超过任务预算')
      // Reformatting a successful response does not need network backoff.
      if(!(summaryOnly&&i===0&&kind==='格式异常'&&!wait))
        await delay(Math.max(wait||0,kind==='格式异常'?200:1000*2**i),null,{signal})
      guard()
      if(summaryOnly&&(j.t.epoch!==epoch||j.t.version!==version))throw Error('摘要复核期间页面已变化')
      if(!summaryOnly)state=await observe()
    }
  }
}
module.exports={packState,mutations,budget,classify,digest,decide,allowed,parse,completionIssue}
