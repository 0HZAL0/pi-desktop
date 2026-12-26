// Only the model writes visible updates. Never start an extra turn on a timer.
const instruction='多步骤工具任务中，每完成一个有实质结果的小阶段（如定位原因、完成修改、验证结果），在下一次工具调用前用普通助手正文向用户汇报，并在同一条回复中继续调用工具，不要停下来等确认。分阶段核验或连续查阅多份资料时，首次确认部分结果后就汇报一次，不要等全部查完才发言。用用户的语言写一两句，尽量不超过100字，说明已证实的结果和下一步。不要逐工具播报、重复、虚构进度或透露内部推理。简单任务、用户要求静默或限定输出格式时省略。已完成时直接给最终答案。'
const reminder='[Pi 进度提醒] 如果有新的阶段结果且还需要工具，请先用一两句正文汇报并在同一回复中继续调用工具。遵守用户的输出要求，无新结果则跳过，完成时直接作答。'
const enabled=b=>!!b&&!b.automated&&!b.webReport&&[0,1,2].includes(b.mode)

function create(now=Date.now){
  let active=false,since,count,errors
  function reset(){
    since=now()
    count=errors=0
  }
  function start(b){
    active=enabled(b)
    reset()
    return active?instruction:''
  }
  function record(message){
    if(!active)return
    if(message.role==='toolResult'){
      count++
      errors=message.isError?errors+1:0
    }else if(message.role==='user'||message.role==='assistant'&&
      message.content.some(p=>p.type==='text'&&p.text.trim()))reset()
  }
  function project(messages){
    if(!active||!count||messages.at(-1)?.role!=='toolResult')return messages
    const elapsed=now()-since
    if(elapsed<60000&&(elapsed<20000||count<8&&errors<3))return messages
    reset()
    // Transient context only. Preserve tool result content and call pairing.
    return [...messages,{role:'custom',customType:'pi-work-progress',content:reminder,display:false,timestamp:now()}]
  }
  return {start,record,project,stop(){active=false}}
}
module.exports={instruction,reminder,enabled,create}
