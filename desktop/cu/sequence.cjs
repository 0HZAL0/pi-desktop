const {setTimeout:delay}=require('node:timers/promises')
const {parse}=require('./shortcuts.cjs')

// The host owns all limits. The model may inspect the budget but cannot
// extend it. One batch consumes one action per step, not one per request.
const profiles={
  standard:{minutes:5,actions:40,images:8},
  extended:{minutes:15,actions:120,images:24},
  long:{minutes:30,actions:240,images:48}
}
const profile=value=>typeof value==='string'&&Object.hasOwn(profiles,value)?value:'standard'
const layouts=['info','focus','minimize','maximize','restore','left','right','top','bottom','center','move','resize','place']
const conditions=['stable','text','gone','title','control']
const controls=['click','fill','scroll','focus_control']
const allowed=['select','switch','observe','wait','window',...controls,'type_text','hotkey',
  'open_file','save_file','copy','paste','paste_plain']
const fields=new Set(['action','query','ref','name','controlId','role','text','keys','path','condition','timeoutMs',
  'operation','display','x','y','width','height'])
function validateWait({condition='stable',timeoutMs=10000,query=''}){
  if(!conditions.includes(condition)||!Number.isInteger(timeoutMs)||timeoutMs<250||timeoutMs>60000)
    throw Error('等待条件无效或超时不在 250–60000 毫秒内')
  if(condition!=='stable'&&!query.trim())throw Error('此等待条件需要 query')
}
function validateLayout({operation,display,x,y,width,height}){
  if(!layouts.includes(operation))throw Error('未知窗口操作')
  const movable=['left','right','top','bottom','center','move','place'].includes(operation)
  if(display!==undefined&&(!movable||!Number.isSafeInteger(display)||display<1||display>64))
    throw Error('指定显示器前请先用 displays 查看可用编号，选择移动或排列操作')
  const valid=(v,min)=>Number.isInteger(v)&&v>=min&&v<=65535
  if((operation==='place'||operation==='move'&&(x!==undefined||y!==undefined))?
      !valid(x,0)||!valid(y,0):x!==undefined||y!==undefined)
    throw Error('移动坐标须为相对显示器工作区的非负整数 x、y')
  if(['resize','place'].includes(operation)?!valid(width,100)||!valid(height,80):width!==undefined||height!==undefined)
    throw Error('resize 或 place 需要宽度至少 100、高度至少 80 的整数像素')
  if(operation==='move'&&display===undefined&&x===undefined)throw Error('请指定显示器或移动坐标')
}
function validateBatch(steps,remaining){
  if(!Array.isArray(steps)||!steps.length||steps.length>12)throw Error('batch 必须包含 1–12 步')
  if(steps.length>remaining)throw Error('剩余操作次数不足以完成整批动作')
  for(const [index,step] of steps.entries()){
    if(!step||!allowed.includes(step.action)||Object.keys(step).some(key=>!fields.has(key)))
      throw Error('第 '+(index+1)+' 步不是支持的批量动作')
    for(const [field,max] of Object.entries({query:100,name:160,role:64,controlId:80,ref:64,text:1500,path:250,keys:60})){
      if(step[field]!==undefined&&(typeof step[field]!=='string'||step[field].length>max))
        throw Error('第 '+(index+1)+' 步的 '+field+' 无效')
    }
    const {action,ref,name,controlId,role,query,keys,text}=step
    if(['select','switch'].includes(action)&&!query?.trim())throw Error('批量选窗必须指明目标应用')
    if(controls.includes(action)){
      if(ref?(index>0||name||controlId||role):!(name?.trim()||controlId?.trim()))
        throw Error('仅第一步可用已有 ref，后续控件操作须按 name 或 controlId 精确匹配')
    }else if(ref||name||controlId||role)throw Error('此动作不支持控件定位参数')
    if(action==='wait')validateWait(step)
    if(action==='window')validateLayout(step)
    if(action==='hotkey'&&parse(keys||text).action!=='hotkey')throw Error('批量操作请显式使用 switch、文件或剪贴板动作')
    if(action==='scroll'&&!['up','down'].includes(text))throw Error('滚动请指定 up 或 down')
    if(action==='fill'&&typeof text!=='string'||action==='type_text'&&!text)throw Error('缺少文字内容')
    if(action==='type_text'&&/[\r\n\t]/.test(text)||['type_text','fill'].includes(action)&&/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/.test(text))
      throw Error('不支持此控制字符')
    if(action!=='window'&&['operation','display','x','y','width','height'].some(k=>step[k]!==undefined))
      throw Error('第 '+(index+1)+' 步含无关窗口参数，请省略 operation、display、x、y、width、height')
    if(action!=='wait'&&(step.condition!==undefined||step.timeoutMs!==undefined))
      throw Error('请将检查条件写成独立的 wait 步骤')
  }
}
function resolveControl(view,{name,controlId,role,action}){
  const items=view.items.filter(i=>(!name||i.name===name)&&(!role||i.role===role)&&(!controlId||i.id===controlId))
  if(view.truncated||items.length!==1||!items[0].ref||!items[0].actions.includes(action))return
  return items[0].ref
}
// References are random and renewed by every UIA read. Compare the visible
// content instead. An incomplete scan cannot establish absence.
async function waitFor({condition='stable',query='',timeoutMs=10000},read,signal,
  {now=()=>performance.now(),sleep=delay}={}){
  validateWait({condition,query,timeoutMs})
  const start=now(),needle=query.trim().toLowerCase()
  const includes=value=>String(value??'').toLowerCase().includes(needle)
  let last,unchangedSince,attempts=0,view
  while(true){
    signal.throwIfAborted()
    if(attempts&&now()-start>=timeoutMs)break
    view=await read(['text','gone','control'].includes(condition)?query.trim():'')
    signal.throwIfAborted()
    if(view.error)return {...view,matched:false,condition}
    const time=now()
    attempts++
    const rows=view.items||[]
    let matched=false
    if(condition==='title')matched=includes(view.activeTitle)
    else if(condition==='control')matched=rows.some(i=>i.ref&&i.actions?.length&&[i.name,i.id].some(includes))
    else if(condition==='text')matched=includes(view.text)||rows.some(i=>[i.name,i.id,i.value].some(includes))
    else{
      const fingerprint=JSON.stringify([view.activeTitle,view.popup,view.text,rows.map(({ref,...item})=>item)])
      if(last!==fingerprint)unchangedSince=time
      last=fingerprint
      matched=time-unchangedSince>=450&&!view.truncated&&(condition==='gone'?rows.length===0&&!view.text:rows.length>0||!!view.text)
    }
    const elapsedMs=Math.round(time-start)
    if(elapsedMs>=timeoutMs)break
    if(matched)return {...view,matched,condition,elapsedMs,attempts}
    await sleep(Math.min(1200,150*2**Math.min(3,attempts-1),timeoutMs-elapsedMs),undefined,{signal})
  }
  return {...view,matched:false,condition,elapsedMs:Math.round(now()-start),attempts,
    error:'等待条件未满足，未执行后续动作，请重新观察'}
}

async function executeBatch(steps,execute,progress,interrupted){
  const completed=[]
  for(const [i,step] of steps.entries()){
    const position=i+1
    progress(position,steps.length)
    let last
    try{
      if(interrupted())return {completed,stoppedAt:position,reason:'用户接管，剩余动作已取消，请重新观察'}
      last=JSON.parse(await execute(step))
    }catch(e){
      return {completed,stoppedAt:position,error:e.message,reason:'已中断，请核对最后一步，禁止重放整批动作'}
    }
    const reason=last.error||last.transition||last.uncertain&&'结果待核对'||last.popup&&'遇到弹窗'||
      last.matched===false&&'等待条件未满足'||last.titleChanged&&'窗口标题已变化，请核实当前文档'||
      interrupted()&&'用户接管'||last.layout?.verified===false&&'窗口布局未确认'
    if(reason)return {completed,stoppedAt:position,reason,last}
    completed.push({action:step.action,window:last.window,dispatched:last.dispatched,matched:last.matched,
      savedBytes:last.savedBytes,layout:last.layout})
    if(position===steps.length)return {completed,last}
  }
}
module.exports={profiles,profile,layouts,conditions,allowed,controls,validateWait,validateLayout,validateBatch,resolveControl,waitFor,executeBatch}
