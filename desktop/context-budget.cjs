// Local estimates only. No counting endpoint, prompt log or transcript mutation.
const {resolve}=require('./context-window.js')
function budget(prefs,mode,model,options={}){
  const window=resolve(prefs?.windows,mode,model)
  if(!window.limit)throw Error('无法确定模型上下文上限，请检查模型高级参数')
  const max=model.maxTokens
  if(!Number.isSafeInteger(max)||max<1)throw Error('无法确定最大输出，请检查模型高级参数')
  const overrides=options.params||{}
  const explicit=options.output??overrides.max_output_tokens??overrides.max_completion_tokens??overrides.max_tokens??overrides.maxOutputTokens
  if(explicit!=null&&(!Number.isSafeInteger(explicit)||explicit<1||explicit>max||explicit>=window.limit))
    throw Error('最大输出与可用窗口冲突，请降低输出上限或调大窗口')
  return {...window,max,explicit,reserve:explicit??Math.min(max,Math.max(1,Math.floor(window.limit/4)),16384)}
}
function estimate(text){
  // Approx. three UTF-8 bytes per token, plus overhead for non-ASCII and framing.
  return Math.ceil(Buffer.byteLength(text,'utf8')*.4)
}
function assertFits(b,input,what){
  if(!Number.isSafeInteger(input)||input<0)throw Error('无法估算上下文，请检查附件和模型设置')
  if(input+b.reserve>b.limit)throw Error(what+'预计需要 '+input+' Token，另需预留 '+b.reserve+' 输出，超过可用窗口 '+b.limit+'。请缩短内容、压缩历史或调大窗口。')
}
function checkTurn(b,used,message,images=[],system=''){
  const extra=estimate(message)+images.length*2048+16
  assertFits(b,extra,'本条消息及附件')
  const floor=extra+Math.max(used??0,estimate(system||''))
  assertFits(b,floor,'当前上下文')
  return floor
}
function fitRequest(payload,api,b){
  if(!b)return
  const google=api?.startsWith('google-')
  const config=google?payload.config:payload
  if(!config||!(payload.messages||payload.input||payload.contents||payload.conversation))
    throw Error('无法估算该接口的请求，请检查模型协议')
  let images=0
  const json=JSON.stringify(payload,function(k,v){
    if(typeof v==='string'&&(v.startsWith('data:image/')||k==='data'&&String(this.mimeType||this.media_type).startsWith('image/'))){
      images++
      return '[image]'
    }
    return v
  })
  const input=Math.max(b.floor??0,estimate(json)+images*2048+16)
  assertFits(b,input,'含提示词、工具和附件的上下文')
  const field=google?'maxOutputTokens':api?.includes('responses')?'max_output_tokens':
    'max_completion_tokens' in config?'max_completion_tokens':'max_tokens'
  const cap=Math.min(config[field]??b.max,b.max,b.limit-input)
  if(!Number.isSafeInteger(cap)||cap<1||cap<=(config.thinking?.budget_tokens??0))
    throw Error('可用窗口不足以容纳思考和输出，请降低思考强度或调大窗口')
  config[field]=cap
}
module.exports={budget,estimate,checkTurn,fitRequest}
