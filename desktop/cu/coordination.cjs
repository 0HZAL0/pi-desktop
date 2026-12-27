const {setTimeout:delay}=require('node:timers/promises')
const {gestures,observations}=require('./motion.cjs')
const {actions:keyboard}=require('./input.cjs')
const web=require('./web.cjs')

function plan(input,elevated=false){
  const {action,operation}=input
  if(web.actions.includes(action))return web.writes.includes(action)?'background':'observe'
  if(['list','displays','bind','observe','screenshot','tabs','page',...observations].includes(action)||
     action==='window'&&operation==='info')return 'observe'
  if(action==='window'||['restore','focus_control','drop_file','drag','launch_ready'].includes(action)||
     gestures.includes(action)||keyboard.includes(action)||elevated&&action.endsWith('_at'))return 'foreground'
  return 'background'
}

// Wait inside the current tool call. Never put a dispatch into this loop.
// Only a real pause invalidates the call while it is waiting.
async function waitForIdle({read,guard,waiting,sleep=delay,now=()=>performance.now(),limit=12000}){
  const start=now()
  let waited=false
  for(;;){
    guard()
    const {wait}=await read()
    guard()
    if(!Number.isFinite(wait)||wait<0)throw Error('用户输入状态不可用')
    if(!wait)return waited
    if(!waited)waiting()
    waited=true
    if(now()-start>=limit)throw Object.assign(Error('用户仍在操作电脑'),{occupied:true})
    await sleep(Math.min(wait,120))
  }
}
function privateCandidates(rows,target){
  if(rows.length<=8)return rows
  // An incomplete scan cannot establish uniqueness. Only verify a known HWND.
  return target?rows.filter(w=>w.pid===target.pid&&w.handle===target.handle):[]
}
// Only used before the first Ctrl+O. Recheck the original snapshot after
// rebinding too, since bind may itself change the tracked title.
async function resumeFileOpen(original,{probe,focused,bind,quiet}){
  for(const phase of ['resumed','refreshed']){
    const next=await probe()
    if(next.minimized)return {next,transition:'minimized'}
    if(next.popup||next.handle!==original.handle||next.title!==original.title||
      next.parentTitle!==original.parentTitle||!focused())return {next,transition:phase}
    if(phase==='resumed'){
      await bind(next)
      await quiet()
    }
  }
}
module.exports={plan,waitForIdle,privateCandidates,resumeFileOpen}
