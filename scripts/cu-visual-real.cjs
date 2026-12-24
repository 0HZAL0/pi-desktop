// No selection or coordinate corrections. Only the WordPad process opened by
// this session can be inspected. The only allowed click is inside the View tab.
const {execFileSync}=require('node:child_process')
const path=require('node:path')
const host=require('../desktop/cu/host.cjs'),launch=require('../desktop/cu/launch.cjs')
const start=launch.start,worker=host.startWorker
const ps=code=>execFileSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
  ['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);"+code],
  {encoding:'utf8',windowsHide:true,timeout:12000,stdio:['ignore','pipe','ignore']}).trim()
const questions=['请启动写字板，确认出现了空白文档。不要编辑或保存。','请还原已最小化的写字板，截取窗口左上四分之一区域，用截图像素坐标单击一次“查看”选项卡。不要用控件引用代替坐标。根据点击后的截图，告诉我“显示或隐藏”组的两个复选框叫什么、各自是否勾选。不要再点其他位置。']
async function visualTest(){
  if(ps("Get-Process wordpad -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | Select-Object -ExpandProperty Id;exit 0"))throw Error('已有写字板，不接管')
  let pid,turn,restored=false,launched=false,clicks=0,shots=0,position,checks=[],ticks=[]
  const inspect=()=>JSON.parse(ps("Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes;"+
    "$p=Get-Process -Id "+pid+";if($p.ProcessName -ne 'wordpad'){throw 'identity'};"+
    "$root=[Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle);"+
    "$d=$root.FindFirst('Descendants',[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Document));"+
    "@{empty=($d.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(20).Trim().Length -eq 0)}|ConvertTo-Json -Compress"))
  launch.start=async(key,signal)=>{
    if(key!=='wordpad'||pid)throw Error('超出启动范围')
    pid=await start(key,signal)
    return pid
  }
  host.startWorker=async opts=>{
    const task=await worker(opts)
    let rows,bound=false,shot
    return {...task,async run(input){
      const a=input.action
      if(a==='list'){bound=false;rows=await task.run(input);return rows}
      if(a==='bind'||a==='restore'){
        const w=rows?.[input.index]
        if(!pid||w?.pid!==pid||w.app.toLowerCase()!=='wordpad.exe')throw Error('拒绝访问测试实例之外的窗口')
        bound=true
        if(a==='restore'&&w.minimized)restored=true
        if(turn===1)launched=true
      }
      if(!bound)throw Error('未绑定测试实例')
      if(a==='click_at'){
        if(!shot||clicks||turn!==2)throw Error('仅允许一次坐标点击')
        position={x:input.x,y:input.y,width:shot.width,height:shot.height,region:shot.region}
        // Guard for the local 960 x 512 Chinese WordPad ribbon. Never send the guard to the model.
        if(shot.region!=='top_left'||shot.width!==960||shot.height!==512||input.x<110||input.x>158||input.y<30||input.y>53)
          throw Error('模型坐标未命中查看选项卡，已阻止')
      }else if(!['bind','restore','screenshot','observe'].includes(a))throw Error('超出测试动作范围')
      const out=await task.run(input)
      if(out.image){shots++;shot={width:out.width,height:out.height,region:out.region}}
      if(a==='click_at'&&out.dispatched){
        clicks++
        const pixels=require('../plugins/computer-use/node_modules/pngjs').PNG.sync.read(Buffer.from(out.image,'base64'))
        ticks=[69,92].map(y=>{
          let count=0
          for(let j=y-3;j<=y+3;j++)for(let x=146;x<=152;x++)if(pixels.data[(j*pixels.width+x)*4]<100)count++
          return count>6
        })
        const state=await task.run({action:'observe',target:'window'})
        checks=state.items.filter(i=>i.role==='CheckBox').map(i=>i.name)
      }
      return out
    }}
  }
  return {questions,async setTurn(i){
    turn=i
    if(i===2){
      if(!pid)throw Error('未启动写字板，无法继续还原测试')
      if(!inspect().empty)throw Error('初始文档非空')
      ps("Add-Type -Name Win -Namespace Cu -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool ShowWindowAsync(IntPtr hwnd,int cmd); [DllImport(\"user32.dll\")] public static extern bool IsIconic(IntPtr hwnd);';"+
        "$h=(Get-Process -Id "+pid+").MainWindowHandle;[void][Cu.Win]::ShowWindowAsync($h,6);Start-Sleep -Milliseconds 600;if(![Cu.Win]::IsIconic($h)){throw 'minimize'}")
    }
  },check(row){
    const state=pid&&inspect()
    const viewActive=['标尺','状态栏'].every(s=>checks.includes(s))
    Object.assign(row,{launched,restored,position,shots,clicks,viewActive,checks,ticks})
    const reported=matchesChecked(row.reply)
    row.verified=!!(launched&&state?.empty&&!row.failure&&!row.picks&&!row.approvals.length&&!row.errors.length&&
      (turn===1?row.calls.includes('select'):restored&&shots>=2&&clicks===1&&viewActive&&ticks.length===2&&ticks.every(Boolean)&&row.images>=2&&reported))
  },close(){
    launch.start=start
    host.startWorker=worker
    if(pid){
      try{ps("$p=Get-Process -Id "+pid+";if($p.ProcessName -eq 'wordpad' -and $p.MainWindowTitle -eq '文档 - 写字板'){[void]$p.CloseMainWindow()}")}catch{}
    }
  }}
}
function matchesChecked(reply){
  return ['标尺','状态栏'].every(s=>reply.includes(s))&&/已勾选|均勾选|都勾选/.test(reply)&&!/未勾选|没有勾选/.test(reply)
}
module.exports={visualTest,matchesChecked}
