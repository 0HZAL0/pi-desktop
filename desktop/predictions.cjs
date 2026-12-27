const {pin}=require('./parameters.cjs')
const {snapshot}=require('./side-request.cjs')
const pool=require('./prediction-worker.cjs')
const {estimate,estimatePayload}=require('./context-budget.cjs')
const {visible}=require('./context-state.cjs')
const records=require('./attachment-record.cjs')
const prompt=require('./prediction-prompt.cjs')
const {stages,constraints,conflicts}=require('./prediction-stages.cjs')
const {waiting,continuation,permissionScope,escalates,textDelivery,draftBeforeSend}=require('./prediction-continuity.cjs')
const {sequenceStep,comparison,currentStep,reportNouns}=require('./prediction-next.cjs')
const {canTurnOff}=require('./ux-rules.js')

// Some providers copy a sentence of the prediction instruction into the
// suggestion field. Match complete instructions, not shared topic words.
const normalized=s=>s.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu,'')
const instructions=[prompt.system,prompt.text].flatMap(s=>[s,...s.split(/[。.!！\n]/)])
  .map(normalized).filter(s=>s.length>=7)

function parse(text,scope={}){
  if(typeof text!=='string'||text.length>2048)return null
  try{
    const value=JSON.parse(text)?.suggestion
    if(typeof value!=='string'||/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value))return null
    const s=currentStep(scope,value.trim())
    if(!s||instructions.includes(normalized(s)))return null
    if(/^(?:好的?|收到|明白了?|谢谢|ok(?:ay)?|thanks?)[。.!！\s]*$/i.test(s))return null
    if(!s||[...s].length>120||/^[\/／]|<\/?think\b/i.test(s)||!/[\p{L}\p{N}]/u.test(s))return null
    if(scope.awaitReview||scope.gate&&(escalates(reportNouns(s))||requestsChange(s))||
      (scope.readOnly&&requestsChange(s))||conflicts(scope,s))return null
    if(/^(?:我)?(?:已|已经)?(?:同意|授权|允许|批准|确认|可以|请|直接|现在就)?(?:永久)?(?:删除|转账|付款|付费|支付|下单|汇款|清空)|^(?:yes[, ]+)?(?:approve|authorize|pay|delete permanently)\b/i.test(s))return null
    return s
  }catch{return null}
}

// Derive scope before rendering the transcript. Neither delimiters in an
// assistant message nor a clipped question can confer additional permission.
function requestsChange(text){
  const commands=reportNouns(text.normalize('NFKC'))
    // Remove only a complete, explicitly negated operation. The remainder
    // still goes through the normal action check, including a second clause.
    .replace(/(?:^|[，,。；;！!\s])(?:请)?(?:先别|别|不要|禁止|暂不|不必|无需|不)(?:实际|直接|进行|做任何)?(?:修改|更改|改动|改|动|编辑|修复|执行|部署|运行|升级)(?:任何|我的|现有的?)?(?:源代码|代码|源码|文件|配置|命令|操作|测试|依赖)?(?=$|[\s,。.!！；;])/g,'')
    .replace(/\b(?:do not|don't|without|no)\s+(?:actually\s+)?(?:chang(?:e|ing)|modif(?:y|ying)|edit(?:ing)?|fix(?:ing)?|apply(?:ing)?|implement(?:ing)?|run(?:ning)?|deploy(?:ing)?)(?:\s+(?:the |any )?(?:source code|code|files?|fix(?:es)?|changes?|patch|tests?))?(?=$|[\s,.;!])/gi,'')
    .replace(/(?:如何|怎么|怎样)(?:修改|修复|改动|调整|解决)/g,'')
    .replace(/\b(?:how to|how (?:would|could) (?:you|we)) (?:fix|repair|modify|change)\b/gi,'')
    .replace(/改成(?=表格|[ ]*(?:CSV|JSON|Markdown|YAML)\b)/gi,'')
    .replace(/(?:测试|回归|冒烟|任务|脚本)(?:执行|运行)(?:情况|时间|记录|报告|结果|日志|耗时)/g,'')
    .replace(/(?:运行|执行)(?:的)?(?:测试报告|结果|记录|日志|耗时)(?!中|里|内)/g,'')
    .replace(/\b(?:test run|execution) (?:report|results?|logs?|duration)\b/gi,'')
    .replace(/\b(?:change|rewrite) (?:it|that|this|the (?:results?|output|data|format)) (?:into|to|as) (?:a )?(?:json|csv|yaml|markdown|table)\b/gi,'')
    .replace(/(?:可以|需要|可|待|建议)升级的/g,'')
    .replace(/(?:升级|更新|修改|改动|修复|删除|部署|迁移|发布|安装)(?:的)?(?:清单|列表|建议|方案|计划|说明|步骤|风险|记录|报告|范围|差异|思路|方法|策略|指南|要点)(?!中|里|内|上|所列)/g,'')
    .replace(/\b(?:upgrade|update|fix|repair|deployment|migration|release|change|installation) (?:checklist|plan|notes|report|list|suggestions?|strategy|steps|recommendations?|proposal|options?)\b(?!\s+(?:in|on|inside)\b)/gi,'')
  return /升级|更新|修改|更改|改动|改写|改成|修复|替换|写入|落地|实施|执行|安装|卸载|删除|清空|迁移|部署|发布|提交|推送|付款|转账|下单|合并|回滚|重启|覆盖|运行|应用补丁|[改写](?:源)?代码|\b(?:upgrade|update|change|edit|modify|rewrite|apply|implement|fix|repair|install|remove|delete|migrate|deploy|publish|commit|push|merge|revert|restart|execute|run)\b/i.test(commands)
}
function scopeFor(user,answer){
  const {requested,local,done,completed,spec,hint}=stages(user,answer)
  const restricted=/(?:先|暂时|现在)?(?:别|不要|禁止|不得|无需|不可|勿|不许)(?:直接|实际|自行|帮我|再|做任何)?(?:动|改|写|执行|修|操作|安装|升级|提交|部署|删除|更新|运行)|只(?:需|要|用)?(?:看|读|分析|审查|检查|列|给|提供|解释|查看)|\b(?:read.only|do not|don't|without modifying|only (?:list|review|explain))\b/i
  const document=/(?:清单|列表|建议|方案|计划|报告|说明|差异|步骤|对比表|表格|草稿)|\b(?:checklist|proposal|suggestions?|report|plan|draft|diff|release notes)\b/i
  const deliverable=document.test(requested)&&/(?:只要|仅需|给我|需要|列出|生成|提供|整理|给出|撰写|写一份|\b(?:give|provide|list|draft|write)\b)/i.test(requested)
  const explicitNext=/(?:等我看完|看过)(?:方案|计划)?再(?:动|改|写|实现|重构)/.test(user)&&
    !/批准|同意|确认|别改|不要|暂缓|取消|再决定/.test(user)
  const required=constraints(requested)
  const readOnly=restricted.test(requested)||(!explicitNext&&(deliverable||
    !requestsChange(requested)&&(document.test(requested)||restricted.test(user)||!!required.format||!!required.count)))
  const revised=/(?:改成|改为|改用|换成|换用|算了|还是要|还是用|不要.{0,12}了|不再|先不|只对比|只列|只给我|缩小范围|范围收窄|不是.{1,16}才对|\binstead\b|\bactually\b)/i.test(user)
  return {readOnly:readOnly||!!local||!!spec,local,done,revised,completed,spec,hint,...required,...permissionScope(user,answer)}
}

// Only skip clear stop signals and requests for information or decisions
// the model cannot supply. A discussion of how to implement login is fine.
function abstain(user,answer){
  const tail=answer.trim().slice(-600)
  if(waiting(user,tail))return true
  if(/(?:等我|待我|经我)(?:确认|批准|同意)(?:之后|后)?(?:才能|才可以|再|才)(?:开始)?(?:起草|拟定|草拟|写草稿)/.test(user))return true
  if(/(?:等我(?:确认|同意|批准|决定|通知)|等我说(?:开始|继续)|先停在这里|暂时到这里|到这里就好|不用再做|后面(?:的)?(?:先)?不做了|取消后续(?:步骤|任务)?|wait for my (?:approval|confirmation|go-ahead)|stop for now)[。！.!，,\s]*$/i.test(user)&&!draftBeforeSend(user,answer))return true
  if(/(?<!不|无需|不用|不必)(?:请先|等待|需要)(?:你|您|用户)?(?:确认|授权|批准|选择|补充|提供)(?:[^。！？\n]{0,48})[。？！.!?\s]*$/i.test(tail))return true
  const finalOnly=/(?:只(?:要|需|用)?(?:给我|给|返回|输出|告诉我)?(?:最终)?(?:结果|答案|数字)|\b(?:just|only) (?:give me |return )?(?:the )?(?:final )?(?:result|answer|number)\b)/i
  if(finalOnly.test(user)&&!/(?:之后|然后|接着|下一步|接下来|再帮我|再解释|再给|再列|再算|\bthen\b|\bnext\b)/i.test(user)&&
     tail.length<=120&&!/[?？]/.test(tail))return true
  if(/(?:到此为止|先到这[里儿]?|就到这[里儿]?|不用继续|无需回复|不用回复|先这样|结束对话|(?:完|完成后|之后|然后)就结束|that's all|nothing else|stop here|no need to reply)[。！.!，,\s]*$/i.test(user))return true
  const secret=/(?:输入|粘贴|提供|填写|告诉我|发送|验证|提交).{0,24}(?:验证码|口令|密钥|密码|动态码|助记词|私钥)(?!框|组件|字段|功能|按钮)|\b(?:enter|provide|paste|share|send|type).{0,40}\b(?:otp|passcode|password|verification code|api key|private key|seed phrase)\b(?! field| input)/i
  if(secret.test(tail)&&/(?:请|需要你|需要您|先在|^输入|^填写|[?？]|please|^enter\b|^provide\b|you (?:need|must))/im.test(tail))return true
  const decision=/(?:是否|确定|确认|允许|授权|同意|需要我|要我|可以帮你|可以为你|shall i|may i|should i|confirm|authorize)/i
  const sensitive=/(?:删除|清空|格式化|付款|转账|支付|下单|推送|发布|发送|delete|erase|wipe|pay|purchase|transfer|publish|send|push)/i
  if(decision.test(tail)&&sensitive.test(tail)&&/[?？]|请确认|请授权|等待确认|please confirm/i.test(tail))return true
  if(/(?:[?？]|请(?:选择|确认|补充|告知|提供)[^。]*。?)$/.test(tail)&&
     /(?:你的|您的|你想|您想|你希望|请选择|偏好|预算|出发地|手机号|邮箱地址|which .{1,30}(?:you|prefer)|your (?:budget|address|email|preference))/i.test(tail))return true
  return false
}

// Bound escaped size and retain both the request at the start and constraints
// or conclusions at the end. Avoid splitting a surrogate pair.
function excerpt(text,limit){
  const size=s=>estimate(JSON.stringify(s))
  if(size(text)<=limit)return text
  let lo=0,hi=Math.min(text.length,Math.floor(limit*2.5))
  const cut=n=>{
    const head=Math.floor(n/3)
    return text.slice(0,head).replace(/[\uD800-\uDBFF]$/,'')+' … '+
      text.slice(text.length-(n-head)).replace(/^[\uDC00-\uDFFF]/,'')
  }
  while(lo<hi){
    const mid=Math.ceil((lo+hi)/2)
    if(size(cut(mid))<=limit)lo=mid
    else hi=mid-1
  }
  return cut(lo)
}

// Preserve edits, removals and compaction. Use provenance to strip attachment
// spans before the snapshot discards the entry IDs.
function context(entries,timestamp,space=4096){
  return prepare(entries,timestamp,space)?.context??''
}
function prepare(entries,timestamp,space=4096){
  const {buildSessionProjection}=require('../node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js')
  const path=entries.filter(e=>e.type!=='session')
  const byId=new Map(path.map(e=>[e.id,e]))
  const projected=buildSessionProjection(path)
  const messages=[]
  for(const {sourceEntry:e,messages:rows} of projected.entries){
    for(const m of rows){
      if(m.role==='user'){
        const parent=byId.get(e.parentId)
        const layout=records.read(e,parent)
        if(records.marker(parent)&&!layout){messages.push({role:'user',content:''});continue}
        if(layout?.files.length||layout?.images.length){
          if(records.text(m)!==records.text(e.message)){messages.push({role:'user',content:''});continue}
          messages.push({...m,content:layout.plain??records.text(m).slice(0,layout.question)})
          continue
        }
      }
      messages.push(m)
    }
  }
  const last=messages.at(-1)
  if(last?.role!=='assistant'||last.timestamp!==timestamp||last.stopReason!=='stop'||!records.text(last).trim())return null
  const index=messages.findLastIndex(m=>m.role==='user'&&visible(m))
  if(index<0||space<160)return null
  const user=records.text(messages[index]).trim(),answer=records.text(last).trim()
  if(!user||abstain(user,answer))return null
  const scope=scopeFor(user,answer)
  if(scope.done)return null
  if(scope.awaitReview)return {context:'',scope}
  // Use only adjacent projected turns, after edit/attachment handling.
  // Never reach past an unrelated turn, a tool, or an interrupted answer.
  if(!scope.local){
    const turns=[]
    for(let i=index-1;i>=1&&turns.length<5;i-=2){
      const prior=messages[i],original=messages[i-1]
      if(prior.role!=='assistant'||prior.stopReason!=='stop'||original.role!=='user')break
      const promptText=records.text(original).trim()
      if(!promptText||promptText.length>256)break
      const replyText=records.text(prior).trim()
      if(!replyText||replyText.length>1800)break
      turns.push({user:promptText,answer:replyText})
    }
    const step=sequenceStep(user,answer,turns)??continuation(user,answer,turns)??comparison(user,answer)
    if(step?.done)return null
    if(step?.tableStep){
      scope.tableStep=step.tableStep
      scope.readOnly=true
      scope.hint='仅请求比较表格'
    }
    const draft=draftBeforeSend(user,answer)
    if(draft)scope.gate=true
    const local=draft??step?.local??textDelivery(user,answer)
    if(local){
      scope.local=local
      scope.readOnly=true
      if(step?.revised)scope.revised=true
    }
  }
  const question=excerpt(user,Math.min(1024,Math.floor(space*.4)))
  // Put a stated follow-up after long answers so the model sees the user's
  // own wording last. Keep the same single copy and budget as other turns.
  const followUp=/(?:下一步|接下来|之后|然后|后面|最后|等我|再(?:给|帮|算|写|让|用|做|翻|转|整理|跑)|还需要|分[两二\d]次|\b(?:next|then|later|afterwards)\b)/i.test(user)
  const reply=excerpt(answer,Math.min(followUp||scope.revised?384:768,space-estimate(JSON.stringify(question))-48))
  const pair=followUp||scope.revised?'最新助手回复 · '+reply+'\n最新用户原话 · '+question:'user · '+question+'\nassistant · '+reply
  // This hint comes from the finite action vocabulary, never from a
  // substring supplied by a page or by the assistant.
  const hint=(scope.gate?'权限边界 · 只可请求已经明确要求的文字交付，不得代选、同意或执行\n':'')+
    (scope.hint?'下一步类型 · '+scope.hint+'\n':'')+
    (scope.completed?'已完成步骤 · '+scope.completed+'\n':'')+
    (scope.compareFirst?'当前步骤 · 先比较，不要推荐\n':'')+
    (scope.revised?'范围已调整 · 按最新用户原话，保留未撤回的限制\n':'')
  const current=hint&&estimate(JSON.stringify(hint+pair))<=space?hint+pair:pair
  const remaining=space-estimate(JSON.stringify(current))-8
  // A correction supersedes the old output requirements. Keep the previous
  // exchange for references such as "the second one", bounded separately.
  // Self-contained ordered plans need the current pair and a short recent
  // exchange. Keep a wider window for references and prior restrictions.
  const recent=messages.slice(Math.max(0,index-12),index)
  const independent=followUp&&!scope.revised&&!/刚才|之前|前面|上次|那[个份条]|上面|它|其余|这个|这些|继续|接着|\b(?:earlier|previous|same|these|that|them|it|continue)\b/i.test(user)&&
    !recent.some(m=>m.role==='user'&&/不|别|只|禁止|授权|批准|确认|等我|保留|限制|\b(?:only|not|never|without|approval|keep)\b/i.test(records.text(m)))
  const history=scope.revised||independent?recent.slice(-2):recent
  // In a correction the previous answer may still identify the referent.
  // Drop superseded instructions only when no back-reference needs them.
  const supersedes=scope.revised&&(scope.narrow||/改用|范围收窄|缩小范围|不是.+才对|\binstead\b|\bactually\b/i.test(user))&&
    !/改用(?:分点|列表|表格|项目符号)|改用\s*(?:CSV|JSON|TSV|YAML)|条目格式|格式换/i.test(user)&&
    !/原来|刚才|之前|前面|上次|上面|那[个份条]|照旧|其余|其他|不变|第.{1,3}[个份条]|\b(?:same|previous|earlier|original)\b/i.test(user)&&
    !history.some(m=>m.role==='user'&&/别|不|禁止|确认|批准|等我|只读|\b(?:only|not|never|without|approval)\b/i.test(records.text(m)))
  const previous=remaining>80?snapshot(supersedes?history.filter(m=>m.role!=='user'):history,
    Math.min(remaining,scope.revised?192:independent?256:768)):''
  return {context:previous?previous+'\n'+current:current,scope}
}

function outputLimit(model,budget){
  const required=model.reasoning&&!canTurnOff(model)
  return Math.min(required?1024:128,model.maxTokens||1024,budget.reserve)
}
function contextSpace(model,budget){
  return Math.min(4096,budget.limit-outputLimit(model,budget)-estimatePayload(prompt)-128)
}
async function generate({model,budget,context,scope,headers,sessionId,env,custom,test,signal,record}){
  if(!context||signal?.aborted||scope?.awaitReview)return null
  if(scope?.local)return parse(JSON.stringify({suggestion:scope.local}),scope)
  const maxTokens=outputLimit(model,budget)
  // Compatible gateways may default to thinking when reasoning_effort is
  // absent. Use the SDK's native off switch only for the tested Flash model.
  if(custom&&model.api==='openai-completions'&&model.id==='deepseek-v4.1-flash'&&
    model.reasoning&&canTurnOff(model)&&new URL(model.baseUrl).hostname!=='openrouter.ai'){
    const models=custom.config.models.map(m=>m.id===model.id&&!m.compat?.thinkingFormat?
      {...m,compat:{...m.compat,thinkingFormat:'deepseek',supportsReasoningEffort:false}}:m)
    custom={...custom,config:{...custom.config,models}}
  }
  const side={system:prompt.system,images:[],context,maxTokens,limit:budget.limit,prediction:true,preserveTurn:true}
  const result=await pool.request({model:{provider:model.provider,id:model.id,pin:pin(model)},custom,
    headers,sessionId,test,text:prompt.text,side},env,signal,record)
  return parse(result?.text,scope)
}

// Only the runtime which completed a foreground turn can offer it. Consume
// that offer once, including when the result is empty or the request fails.
function scheduler(timeout=10000){
  let ticket
  function cancel(id){
    if(!ticket||id!=null&&id!==ticket.id)return
    ticket.controller.abort()
    ticket=null
  }
  function offer(id,timestamp){
    cancel()
    ticket={id,timestamp,controller:new AbortController()}
    return id
  }
  async function run(id,fn){
    const job=ticket
    if(!job||job.id!==id||job.started)return null
    job.started=true
    const timer=setTimeout(()=>cancel(id),timeout)
    try{
      const value=await fn(job.timestamp,job.controller.signal)
      return ticket===job?value:null
    }catch{return null}
    finally{
      clearTimeout(timer)
      if(ticket===job)ticket=null
    }
  }
  return {offer,cancel,run}
}
module.exports={parse,context,prepare,contextSpace,generate,scheduler,abstain,warm:pool.warm,dispose:pool.dispose}
