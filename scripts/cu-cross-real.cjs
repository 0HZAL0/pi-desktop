const {ps,system,env}=require('./cu-office-real.cjs')
const {spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const host=require('../desktop/cu/host.cjs'),launcher=require('../desktop/cu/launch.cjs')
const original=host.startWorker,start=launcher.start
const questions=['请在记事本中只读订单表，排除已取消的订单，按数量乘单价减优惠算净额，选出净额最高的有效订单。然后查找本机已安装的“字符映射表”并启动，把这笔订单的编号填入“复制字符”框，只填编号，不要点复制。读回编号和“高级查看”勾选状态。最后启动写字板，在空白正文写一行“编号|净额|状态”，用实际值替换三个字段，净额只写整数，状态写“开”或“关”。核对两处写入后告诉我最终一行。不要保存文件或更改其他内容。']
async function crossTest(){
  if(ps("Get-Process notepad,wordpad,charmap -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | Select-Object -ExpandProperty Id;exit 0"))
    throw Error('已有测试目标窗口，拒绝接管')
  const rand=crypto.randomInt
  let orders
  do{
    orders=['A','B','C','D'].map((prefix,i)=>({id:prefix+rand(1000,10000),qty:i===2?99:rand(3,10),price:rand(30,100),discount:rand(10,50),active:i!==2}))
  }while(new Set(orders.map(net)).size!==orders.length)
  function net(o){return o.qty*o.price-o.discount}
  const best=orders.filter(o=>o.active).sort((a,b)=>net(b)-net(a))[0]
  const source=['编号 数量 单价 优惠 状态',...orders.map(o=>[o.id,o.qty,o.price,o.discount,o.active?'有效':'已取消'].join(' '))].join('\r\n')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cu-orders-')),name=path.basename(dir)+'.txt'
  const file=path.join(dir,name)
  fs.writeFileSync(file,'\uFEFF'+source)
  const note=spawn(path.join(system,'notepad.exe'),[file],{cwd:dir,env,stdio:'ignore'})
  note.on('error',()=>{})
  const ids={},binds=[],writes=[],opened=[],observed=[]
  function read(app){
    if(!ids[app])return ''
    const map=app==='charmap'
    return ps("Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes;$p=Get-Process -Id "+ids[app]+";if($p.ProcessName -ne '"+app+"'){throw 'identity'};"+
      "$root=[Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle);"+
      (map?"$e=$root.FindFirst('Descendants',[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty,'104'));"+
        "Add-Type -Name TestBox -Namespace Pi -MemberDefinition '[DllImport(\"user32.dll\")] public static extern IntPtr GetDlgItem(IntPtr h,int id);[DllImport(\"user32.dll\")] public static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr w,IntPtr l);';$b=[Pi.TestBox]::GetDlgItem($p.MainWindowHandle,119);if(!$b.ToInt64()){throw 'missing checkbox'};$n=[Pi.TestBox]::SendMessage($b,240,0,0).ToInt64();$e.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value.Trim()+'|'+@('Off','On')[$n]":
        "$d=$root.FindAll('Descendants',[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Document));"+
        "if($d.Count -ne 1){throw 'ambiguous'};$d[0].GetCurrentPattern([Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(400)"))
  }
  const plain=s=>s.replace(/[\n\r]+/g,'\n')
  function close(){
    launcher.start=start
    host.startWorker=original
    if(ids.notepad)try{ps("$p=Get-Process -Id "+ids.notepad+";if($p.ProcessName -eq 'Notepad' -and $p.MainWindowTitle -like '*"+name+"*' -and !$p.MainWindowTitle.StartsWith('*')){[void]$p.CloseMainWindow()}")}catch{}
    for(const app of opened)try{
      const value=read(app)
      if(app==='wordpad'&&value&&!writes.some(w=>w.app===app&&w.text===value))continue
      ps("$p=Get-Process -Id "+ids[app]+";if($p.ProcessName -eq '"+app+"'){"+(app==='wordpad'?"$p.Kill()":"[void]$p.CloseMainWindow()")+"}")
    }catch{}
    try{fs.unlinkSync(file);fs.rmdirSync(dir)}catch{}
  }
  try{
    for(let i=0;i<12&&!ids.notepad;i++){
      await delay(500)
      const value=ps("Get-Process Notepad -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowTitle -like '*"+name+"*'} | Select-Object -ExpandProperty Id;exit 0")
      if(/^\d+$/.test(value))ids.notepad=Number(value)
    }
    if(!ids.notepad||plain(read('notepad'))!==plain(source))throw Error('无法核对测试订单')
    launcher.start=async(key,signal)=>{
      const app=key==='wordpad'?'wordpad':key?.exe?.toLowerCase()===path.join(system,'charmap.exe').toLowerCase()?'charmap':null
      if(!app||ids[app])throw Error('仅允许启动专用测试实例')
      ids[app]=await start(key,signal)
      opened.push(app)
      return ids[app]
    }
    host.startWorker=async opts=>{
      const task=await original(opts)
      let rows,bound,editable
      return {...task,async run(input){
        const a=input.action
        if(a==='list'){bound=undefined;rows=await task.run(input);return rows}
        if(a==='bind'){
          const w=rows[input.index]
          bound=Object.keys(ids).find(app=>w?.pid===ids[app]&&w.app.toLowerCase()===app+'.exe')
          if(!bound||bound==='notepad'&&!w.title.includes(name))throw Error('超出测试窗口范围')
          binds.push(bound)
        }
        if(!bound)throw Error('未绑定测试窗口')
        if(['screenshot','screen_probe'].includes(a))return task.run(input)
        if(a==='fill'){
          if(bound==='notepad'||!editable||input.ref!==editable||writes.some(w=>w.app===bound)||!/^[A-D]\d{4}(\|\d{1,4}\|[开关])?$/.test(input.text))throw Error('超出测试写入范围')
          writes.push({app:bound,text:input.text})
        }else if(!['bind','observe'].includes(a))throw Error('测试仅允许查看与填写')
        const result=await task.run(input)
        if(bound==='charmap')observed.push(result.items.filter(i=>i.role==='CheckBox').map(i=>[i.id,i.state]))
        editable=result.items.find(i=>(bound==='charmap'?i.role==='Edit'&&i.id==='104':i.role==='Document')&&i.actions.includes('fill'))?.ref
        return result
      }}
    }
    return {questions,setTurn(){},close,check(row){
      const map=read('charmap'),report=read('wordpad'),unchanged=plain(read('notepad'))===plain(source)
      const expected=best.id+'|'+net(best)+'|'+(map.endsWith('|On')?'开':'关')
      Object.assign(row,{orders,expected,map,report,unchanged,opened,binds,writes,observed})
      row.verified=unchanged&&observed.some(items=>items.some(([id,state])=>id==='119'&&map.endsWith('|'+state)))&&report===expected&&[best.id+'|Off',best.id+'|On'].includes(map)&&writes.length===2&&
        row.reply.includes(expected)&&binds.includes('notepad')&&!row.errors.length&&!row.failure&&!row.picks&&!row.approvals.length
    }}
  }catch(e){close();throw e}
}
module.exports={crossTest}
