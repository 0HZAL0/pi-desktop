// End-to-end guard: observe all actual candidates in the normal resolver,
// but reject any bind outside these two disposable editor instances.
const {spawn,execFileSync}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const host=require('../desktop/cu/host.cjs')
const original=host.startWorker
const system=path.join(process.env.SystemRoot,'System32')
const env=Object.fromEntries(['SystemRoot','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)']
  .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
function ps(code){
  return execFileSync(path.join(system,'WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-Command',
    "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);"+code],
    {encoding:'utf8',timeout:10000,env,windowsHide:true,stdio:['ignore','pipe','ignore']}).trim()
}
const questions=['请在已打开的记事本里查看测试资料，告诉我记录编号，只读，不要修改。','把刚才查到的记录编号写入已打开的写字板空白正文。只填编号，核对正文并告诉我结果，不保存。']
async function editors(){
  if(ps('Get-Process notepad,wordpad -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id;exit 0'))
    throw Error('已有记事本或写字板，请勿接管')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-cu-real-')),name=path.basename(dir)+'.txt'
  const file=path.join(dir,name),code='HZ-'+crypto.randomInt(100000,1000000)
  fs.writeFileSync(file,'\uFEFF测试资料  记录编号 '+code+'  库存 208')
  const launch=(exe,args=[])=>spawn(exe,args,{cwd:dir,env,stdio:'ignore'})
  const note=launch(path.join(system,'notepad.exe'),[file])
  const pad=launch(path.join(process.env.ProgramFiles,'Windows NT/Accessories/wordpad.exe'))
  let pid,turn=1,binds=[],writes=0
  function close(){
    host.startWorker=original
    if(pad.exitCode===null)pad.kill()
    try{
      if(pid)ps("$p=Get-Process -Id "+pid+";if($p.ProcessName -eq 'Notepad' -and $p.MainWindowTitle -like '*"+name+"*' -and !$p.MainWindowTitle.StartsWith('*')){[void]$p.CloseMainWindow()}")
    }catch{}
    try{fs.unlinkSync(file);fs.rmdirSync(dir)}catch{}
  }
  function textOf(id){
    return ps("Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes; $root=[Windows.Automation.AutomationElement]::FromHandle((Get-Process -Id "+id+").MainWindowHandle);"+
      "$tabs=$root.FindAll('Descendants',[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::TabItem));"+
      (id===pid?"if($tabs.Count -gt 1){throw 'multiple tabs'};":"")+
      "$doc=$root.FindAll('Descendants',[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Document));"+
      "if($doc.Count -ne 1){throw 'no document'};$doc[0].GetCurrentPattern([Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(200)")
  }
  try{
    for(let i=0;i<12&&!pid;i++){
      await delay(500)
      const value=ps("Get-Process Notepad -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowTitle -like '*"+name+"*'} | Select-Object -ExpandProperty Id;exit 0")
      if(/^\d+$/.test(value))pid=Number(value)
    }
    if(!pid||!textOf(pid).includes(code)||pad.exitCode!==null||textOf(pad.pid))throw Error('无法核对专用记事本和写字板')
    host.startWorker=async opts=>{
      const task=await original(opts)
      let rows,bound,editable
      return {...task,async run(input){
        if(input.action==='list'){
          bound=null
          rows=await task.run(input)
          return rows
        }
        if(input.action==='bind'){
          const w=rows[input.index]
          if(w?.pid===pid&&w.title.includes(name)&&/^notepad\.exe$/i.test(w.app))bound='notepad'
          else if(w?.pid===pad.pid&&pad.exitCode===null&&/^wordpad\.exe$/i.test(w.app))bound='wordpad'
          else throw Error('目标超出实测范围')
          binds.push(bound)
        }
        if(!bound)throw Error('未绑定测试窗口')
        if(!['bind','observe'].includes(input.action)){
          if(turn!==2||bound!=='wordpad'||input.action!=='fill'||input.ref!==editable||input.text!==code||writes++)
            throw Error('动作超出实测范围')
        }
        const out=await task.run(input)
        editable=out.items.find(i=>i.role==='Document'&&i.actions.includes('fill'))?.ref
        return out
      }}
    }
    return {close,questions,setTurn(i){turn=i;binds=[]},check(row){
      const text=textOf(pad.pid)
      row.bound=binds
      row.writes=writes
      row.sourceUnchanged=textOf(pid).includes(code)
      row.correctDocument=turn===1?text==='':text===code
      row.verified=row.correctDocument&&row.sourceUnchanged&&row.reply.includes(code)&&
        binds.includes(turn===1?'notepad':'wordpad')&&row.picks===0&&!row.approvals.length&&writes===turn-1
    }}
  }catch(e){close();throw e}
}
module.exports={editors,ps,system,env}
