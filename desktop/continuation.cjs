// Anchors refer to entries on the active Pi branch, never renderer text or array offsets.
const type='pi-desktop.continue'
const instruction='请从上次中断处继续完成最近的用户任务，沿用原有要求、附件和工具结果。上次操作可能已经生效，先核对实际状态，再完成剩余工作，不要重复写入或执行已完成的操作。'
// Pi's wire adapters discard failed assistant entries, including unfinished
// calls. Preserve only visible prose immediately preceding a resume marker.
function project(messages){
  const latest=messages.findLastIndex(m=>m.customType===type||m.role==='user')
  const out=[]
  for(let i=0;i<messages.length;i++){
    const m=messages[i]
    if(m.customType===type&&i!==latest)continue
    if(failed(m)&&messages[i+1]?.customType===type){
      const partial=visiblePartial(m)
      if(partial)out.push(partial)
      continue
    }
    out.push(m)
  }
  return out
}
function visiblePartial(m){
  const parts=Array.isArray(m.content)?m.content:[{type:'text',text:m.content}]
  const content=parts.filter(p=>p.type==='text'&&p.text?.trim()).map(p=>({type:'text',text:p.text}))
  if(!content.length)return
  const {errorMessage,...partial}=m
  return {...partial,content,stopReason:'stop'}
}
const failed=m=>m.role==='assistant'&&(m.errorMessage||['error','aborted'].includes(m.stopReason))
// Main accounts for the trigger separately. Never search backwards past a
// missing resume marker and accidentally discard the original task instead.
const hasImage=m=>m.role==='user'&&Array.isArray(m.content)&&m.content.some(p=>p.type==='image')
function fallbackHistory(messages,anchor,acceptsImages=true){
  const history=project(messages).filter(m=>!failed(m))
  // A model switch can append system records after the original trigger.
  // Keep them in the estimate. Never skip tool output or a completed reply.
  const at=history.findLastIndex(m=>m.role!=='system')
  if(at<0)return null
  const [trigger]=history.splice(at,1)
  if(anchor){
    if(trigger?.customType!==type||trigger.details?.anchor!==anchor)return null
    if(!acceptsImages&&history.some(hasImage))return null
  }else if(trigger?.role!=='user')return null
  return history
}
const relevant=m=>['user','assistant','toolResult'].includes(m.role)||m.customType===type
const tail=rows=>rows.findLast(relevant)
const interruptible=m=>m.role!=='assistant'||failed(m)||m.stopReason==='toolUse'

// chat IDs may be remapped at import. Anchors are Pi entry IDs and must
// resolve along the selected leaf's ancestry, never a sibling or a checkpoint.
function restore(chat,entries){
  if(!chat.interruptions||typeof chat.interruptions!=='object')return {}
  const byId=new Map(entries.slice(1).map(e=>[e.id,e])),path=[]
  for(let e=entries.at(-1);e?.id&&byId.delete(e.id);e=byId.get(e.parentId))path.push(e)
  const hidden=new Set(),saved=new Map()
  let latest,hasUser=false
  path.reverse()
  for(const e of path)if(e.type==='context_edit'){
    if(e.replacement===null)hidden.add(e.targetId)
    else hidden.delete(e.targetId)
  }
  for(const e of path){
    const m=e.type==='message'?e.message:e.type==='custom_message'&&e.customType===type?e:null
    if(!m||!relevant(m))continue
    latest=e.id
    if(hidden.has(e.id))continue
    if(m.role==='user')hasUser=true
    if(!hasUser||!interruptible(m)||!Object.hasOwn(chat.interruptions,e.id))continue
    const info=chat.interruptions[e.id]
    if(!Number.isSafeInteger(info?.end)||info.end<=0||typeof info.paused!=='boolean')continue
    const {end,paused,reason}=info
    saved.set(e.id,{end,paused,...(typeof reason==='string'&&reason?{reason}:{})})
  }
  if(!saved.size)return {}
  const restored={interruptions:Object.fromEntries(saved)}
  if(chat.paused===true&&saved.get(latest)?.paused)restored.paused=true
  return restored
}

function record(chat,rows,paused,reason){
  const last=tail(rows)
  if(!last?.entryId||!rows.some(m=>m.role==='user'))return
  // A stop arriving after a successful final answer must not turn it into a pause.
  if(!interruptible(last))return
  const end=Date.now()
  chat.interruptions={...chat.interruptions,[last.entryId]:{end,paused,...(reason?{reason}:{})}}
  if(paused)chat.paused=true
  return last.entryId
}

function point(chat,m,latest){
  if(!m.entryId)return
  const saved=chat.interruptions?.[m.entryId]
  if(!saved&&!failed(m)&&!(latest&&chat.paused&&(m.role!=='assistant'||m.stopReason==='toolUse')))return
  return {id:m.entryId,latest,paused:saved?.paused??!!(latest&&chat.paused),
    end:saved?.end??(Number.isFinite(m.durationMs)?m.timestamp+m.durationMs:m.timestamp)}
}

function prepare(chat,rows,id,started){
  if(rows.findLast(m=>m.role==='user')?.attachmentLayout?.selectedOnly)throw Error('请重新选择资料后发送新提问')
  const last=tail(rows)
  const target=last&&point(chat,last,true)
  if(!target||target.id!==id||!rows.some(m=>m.role==='user'))throw Error('续接位置已变化，请重新打开会话')
  return {customType:type,display:false,content:instruction,details:{anchor:id,end:target.end,resumed:started}}
}

// Only the interrupted turn matters. Older tool calls do not constrain a new question.
function needsTools(rows){
  for(let i=rows.length-1;i>=0;i--){
    const m=rows[i]
    if(m.role==='user'){
      if(m.attachmentLayout?.files?.some(f=>f.path&&!f.pathOnly))return true
      // Further user messages before a completed reply are steering, not a new task.
      continue
    }
    if(m.role==='toolResult'||m.stopReason==='toolUse'||Array.isArray(m.content)&&m.content.some(p=>p.type==='toolCall'))return true
    if(m.role==='assistant'&&m.stopReason==='stop'&&!failed(m))break
  }
  return false
}

function decorate(chat,rows){
  const last=tail(rows),out=[]
  let hasUser=false
  for(const m of rows){
    if(m.role==='user')hasUser=!m.attachmentLayout?.selectedOnly
    const resumePoint=hasUser&&relevant(m)&&point(chat,m,m===last)
    if(m.customType===type){
      const {end,resumed}=m.details||{}
      if(Number.isSafeInteger(end)&&Number.isSafeInteger(resumed)&&end>0&&resumed>=end)
        out.push({role:'continuation',end,resumed})
    }else out.push(m)
    if(!resumePoint){delete m.resumePoint;continue}
    if(resumePoint.latest&&needsTools(rows))resumePoint.needsTools=true
    const reason=chat.interruptions?.[m.entryId]?.reason
    if(failed(m)){
      // A local guard cancels the adapter. Keep the reason in the display projection only.
      if(!resumePoint.paused&&reason&&m.stopReason==='aborted')
        out[out.length-1]={...m,resumePoint,errorMessage:reason,stopReason:'error'}
      else m.resumePoint=resumePoint
    }else{
      // Stopping in a tool or before the first token may leave no aborted assistant entry.
      out.push({role:'interruption',entryId:'stop-'+m.entryId,timestamp:resumePoint.end,
        errorMessage:reason||'Request aborted',stopReason:reason?'error':'aborted',resumePoint})
    }
  }
  return out
}
// Only a definitive, temporary server failure can start one bounded continuation.
// An ambiguous disconnect, an incomplete tool call or a paid model switch needs a person.
function recoverable(state,reply){
  if(!state?.accepted||state.resume||state.automated||state.selectedOnly||state.webReport||state.freefall||
    state.annotationIds?.length||state.pdfCost||state.switched||state.revisit||state.uncertain||
    state.pendingCalls?.size||state.readTab||state.computer||state.queued&&!state.queueHeld||reply?.stopReason!=='error')return false
  if(reply.content?.some(p=>p.type==='toolCall'))return false
  const error=String(reply.errorMessage||'')
  return /\b(?:502|503|504)\b|temporarily unavailable|service unavailable|服务暂时不可用/i.test(error)&&
    !/auth|quota|billing|payment|token limit|abort|cancel|余额|鉴权|权限|取消|中止|超限/i.test(error)
}
module.exports={needsTools,recoverable,type,record,prepare,decorate,project,visiblePartial,fallbackHistory,hasImage,restore}
