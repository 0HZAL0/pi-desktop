// Local estimates only. No counting endpoint, prompt log or transcript mutation.
const {resolve,key}=require('./context-window.js')
const {bounds,decide}=require('./context-policy.cjs')
function budget(prefs,mode,model,options={}){
  const window=resolve(prefs?.windows,mode,model)
  if(!window.limit)throw Error('无法确定模型上下文上限，请检查模型高级参数')
  const max=model.maxTokens
  if(!Number.isSafeInteger(max)||max<1)throw Error('无法确定最大输出，请检查模型高级参数')
  const overrides=options.params||{}
  const explicit=options.output??overrides.max_output_tokens??overrides.max_completion_tokens??overrides.max_tokens??overrides.maxOutputTokens
  if(explicit!=null&&(!Number.isSafeInteger(explicit)||explicit<1||explicit>max||explicit>=window.limit))
    throw Error('最大输出与可用窗口冲突，请降低输出上限或调大窗口')
  return {...window,modelKey:key(model),max,explicit,reserve:explicit??Math.min(max,Math.max(1,Math.floor(window.limit/4)),16384)}
}
function estimate(text){
  // Approx. three UTF-8 bytes per token, plus overhead for non-ASCII and framing.
  return Math.ceil(Buffer.byteLength(text,'utf8')*.4)
}
function assertFits(b,input,what){
  if(!Number.isSafeInteger(input)||input<0)throw Error('无法估算上下文，请检查附件和模型设置')
  if(input+b.reserve>b.limit)throw Error(what+'预计需要 '+input+' Token，另需预留 '+b.reserve+' 输出，超过可用窗口 '+b.limit+'，预计缺口 '+(input+b.reserve-b.limit)+' Token。请缩短内容、压缩历史或调大窗口。')
}
function assessInput(b,used,extra,system){
  const fixed=extra+system
  const input=Number.isSafeInteger(used)&&used>=0?extra+Math.max(used,system):null
  return {...decide(b,{input,fixed}),fixed,input}
}
function assessTurn(b,used,message,images=[],system=''){
  return assessInput(b,used,estimate(message)+images.length*2048+16,estimate(system||''))
}
function requireFit(b,assessment){
  const {fixed,input}=assessment
  assertFits(b,fixed,'本条消息及附件（含必要提示词）')
  if(input!=null)assertFits(b,input,'含历史的当前上下文')
  return input??fixed
}
function checkTurn(b,used,message,images,system){
  return requireFit(b,assessTurn(b,used,message,images,system))
}
function bindFloor(b,floor,revision){
  return {...b,floor,revision,floorRevision:revision,floorModelKey:b.modelKey}
}
function estimatePayload(payload){
  let images=0
  const json=JSON.stringify(payload,function(k,v){
    if(typeof v==='string'&&(v.startsWith('data:image/')||k==='data'&&String(this.mimeType||this.media_type).startsWith('image/'))){
      images++
      return '[image]'
    }
    return v
  })
  return estimate(json)+images*2048+16
}
function measureRequest(payload,api,b={},extra=0){
  const google=api?.startsWith('google-')
  const config=google?payload?.config:payload
  if(!config||!(payload.messages||payload.input||payload.contents||payload.conversation))
    throw Error('无法估算该接口的请求，请检查模型协议')
  const serialized=estimatePayload(payload)+extra
  const valid=b.floorRevision===undefined||b.floorRevision===b.revision&&b.floorModelKey===b.modelKey
  const input=Math.max(valid?b.floor??0:0,serialized)
  const field=google?'maxOutputTokens':api?.includes('responses')?'max_output_tokens':
    'max_completion_tokens' in config?'max_completion_tokens':'max_tokens'
  return {input,serialized,field,google:!!google}
}
function fitRequest(payload,api,b,report,extra=0){
  if(!b)return
  const {input,field,google}=measureRequest(payload,api,b,extra)
  const config=google?payload.config:payload
  report?.(input)
  assertFits(b,input,'含提示词、工具和附件的上下文')
  const cap=Math.min(config[field]??b.max,b.explicit??b.max,b.max,b.limit-input)
  const thinking=google?config.thinkingConfig?.thinkingBudget:config.thinking?.budget_tokens
  if(!Number.isSafeInteger(cap)||cap<1||cap<=(thinking??0))
    throw Error('可用窗口不足以容纳思考和输出，请降低思考强度或调大窗口')
  config[field]=cap
}

// "retained" includes fixed work overhead, protected text, kept messages and pending input.
// Only this room can be occupied by the resulting summary. Never inherit a work floor.
function summaryBudget(work,retained,parts=1){
  const {limit,max,modelKey}=work
  const room=bounds(work).safe-retained
  if(!Number.isSafeInteger(retained)||retained<0||![1,2].includes(parts)||room<parts)return null
  const reserve=Math.floor(Math.min(room,max,Math.max(1,Math.floor(limit/4)),4096)/parts)
  return reserve>0?{limit,max:reserve,reserve,modelKey}:null
}
function summaryPlan(work,{retained,summaryInput}){
  const budget=summaryBudget(work,retained)
  if(!budget)return {reason:'work-overflow'}
  if(!Number.isSafeInteger(summaryInput)||summaryInput<0)return {reason:'unknown-usage'}
  const shortfall=summaryInput+budget.reserve-budget.limit
  if(shortfall>0)return {reason:'summary-overflow',shortfall}
  return {budget,room:bounds(work).safe-retained}
}
function chooseSummary(work,candidates){
  for(const [index,candidate] of candidates.entries()){
    const plan=summaryPlan(work,candidate)
    if(plan.budget)return {...plan,index}
  }
  return null
}
module.exports={budget,estimate,estimatePayload,assessInput,assessTurn,requireFit,checkTurn,
  bindFloor,measureRequest,fitRequest,summaryBudget,summaryPlan,chooseSummary}
