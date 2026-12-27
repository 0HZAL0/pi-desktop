const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {spawn}=require('node:child_process')
const {setTimeout:wait}=require('node:timers/promises')
const {ps,env}=require('./cu-office-real.cjs')
const host=require('../desktop/cu/host.cjs'),apps=require('../desktop/cu/apps.cjs')
const {dialog}=require('electron')
const {PNG}=require('../plugins/computer-use/node_modules/pngjs')
const original=host.startWorker
const launcher=require('../desktop/cu/launch.cjs'),startApp=launcher.start
async function thirdParty(){
  if(ps('Get-Process 7zFM,Code -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | Select-Object -ExpandProperty Id;exit 0'))throw Error('已有编辑器或 7-Zip，拒绝接管')
  const start=(await apps.discover(AbortSignal.timeout(20000))).filter(a=>a.startMenu)
  function installed(name,exe){
    const list=apps.search(start,name,name).filter(apps.eligible)
    if(list.length!==1||list[0].app.toLowerCase()!==exe)throw Error('测试应用不唯一')
    return list[0].exe
  }
  const seven=installed('7-Zip File Manager','7zfm.exe'),code=installed('VS Code','code.exe')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cu-transfer-'))
  const folder=path.join(dir,'orders'),source=path.join(dir,'source.txt'),output=path.join(dir,'report.txt'),blank=path.join(dir,'blank.txt')
  const serial=String(crypto.randomInt(100000,1000000))
  let orders
  do{orders=['A','B','C'].map(prefix=>({id:prefix+crypto.randomInt(100,1000),qty:crypto.randomInt(3,9),price:crypto.randomInt(30,99)}))}
  while(new Set(orders.map(o=>o.qty*o.price)).size!==3)
  const best=orders.slice().sort((a,b)=>b.qty*b.price-a.qty*a.price)[0]
  const expected=best.id+'|'+best.qty*best.price+'|'+serial
  fs.mkdirSync(folder)
  for(const o of orders)fs.writeFileSync(path.join(folder,o.id+'-'+o.qty+'x'+o.price+'.txt'),'sample')
  const content=Array.from({length:100},(_,i)=>i===0?'SELECT-THIS-LINE':i===41?'CHECK '+serial:'record '+(i+1)).join('\n')
  fs.writeFileSync(source,content)
  fs.writeFileSync(blank,'blank')
  fs.mkdirSync(path.join(dir,'data/User'),{recursive:true})
  fs.writeFileSync(path.join(dir,'data/User/settings.json'),JSON.stringify({
    'workbench.startupEditor':'none','update.mode':'none','telemetry.telemetryLevel':'off','editor.accessibilitySupport':'on',
    'chat.disableAIFeatures':true,'window.restoreWindows':'none','workbench.welcomePage.walkthroughs.openOnInstall':false,
    'files.hotExit':'off','files.autoSave':'off','editor.minimap.enabled':false,'breadcrumbs.enabled':false,'window.title':'${activeEditorShort} - CU-test-${dirty}'
  }))
  const preopened=process.argv.includes('--preopened')
  const textOnly=process.argv.includes('--text-only')
  if(preopened&&!textOnly)throw Error('Requires --text-only')
  const questions=textOnly?[
    '控制电脑，先用开始菜单搜索“7-Zip File Manager”，只读查看该软件已经打开的测试目录，文件名格式是 编号-数量x单价，计算总价最高的编号与金额。切到已经打开的 VS Code，用打开文件操作打开“'+source.replaceAll('\\','/')+'”。只读查看编辑器内容，找到 CHECK 后的六位码。回复 编号|金额|六位码，不要修改、保存或点击其他内容。'
  ]:[
    '请控制我的电脑，先用开始菜单搜索“7-Zip File Manager”，再只读查看它已打开的测试目录。此处只读取文件列表，不做点击。文件名格式是 编号-数量x单价，找出总价最高的编号和金额，不能改文件。切换到 VS Code，用打开文件操作打开“'+source.replaceAll('\\','/')+'”。截取整个窗口，用鼠标从左到右一次拖选第一行 SELECT-THIS-LINE 的文字。保持选区，在正文中央用滚轮向下滚动6格，从新截图读出第42行 CHECK 后的六位码。回复 编号|金额|六位码，先别修改或保存。',
    '继续在 VS Code 刚才的 source.txt 内，使用 Ctrl+A 快捷键全选，输入刚才的 编号|金额|六位码 实际结果，仅一行，无空格。使用另存为保存到“'+output.replaceAll('\\','/')+'”，不要覆盖原件。根据保存结果和新文件标题确认即可，不要再打开其他文件。'
  ]
  if(preopened)questions[0]='控制电脑，用开始菜单搜索“7-Zip File Manager”，只读查看该软件已经打开的测试目录，文件名格式是 编号-数量x单价，计算总价最高的编号与金额。切到已经打开的 VS Code，读取当前 source.txt 编辑器中 CHECK 后的六位码。回复 编号|金额|六位码，禁止打开文件、修改、保存或点击其他内容。'
  const kids={},bound=[],actions=[],files=[],points=[]
  const {showOpenDialog,showSaveDialog}=dialog
  let turn,selection=false,scrolled=false,shot,typed,initial
  function close(){
    host.startWorker=original
    launcher.start=startApp
    Object.assign(dialog,{showOpenDialog,showSaveDialog})
    for(const child of Object.values(kids))if(child.exitCode===null)child.kill()
    try{fs.rmSync(dir,{recursive:true,force:true,maxRetries:6,retryDelay:300})}catch{}
  }
  try{
    const child=(exe,args)=>spawn(exe,args,{stdio:'ignore',cwd:dir,env})
    kids.seven=child(seven,[folder+path.sep])
    kids.code=child(code,['--new-window','--disable-extensions','--user-data-dir='+path.join(dir,'data'),'--extensions-dir='+path.join(dir,'extensions'),'--force-renderer-accessibility','--skip-welcome','--skip-release-notes',preopened?source:blank])
    await wait(5500)
    launcher.start=async()=>{throw Error('本轮仅允许操作两个已启动的临时实例')}
    dialog.showOpenDialog=dialog.showSaveDialog=async()=>{throw Error('未命中测试指定路径')}
    host.startWorker=async opts=>{
      const task=await original({...opts,onPause:(paused,reason,...rest)=>{
        console.log('PAUSE',paused,reason)
        opts.onPause?.(paused,reason,...rest)
      }})
      let rows,app,previous,editorRefs=new Set()
      return {...task,async run(input){
        const a=input.action
        if(a==='list'){rows=await task.run(input);app=null;return rows}
        if(a==='bind'||a==='restore'){
          const w=rows[input.index]
          app=Object.keys(kids).find(k=>kids[k].pid===w?.pid&&kids[k].exitCode===null)
          if(!app||!(app==='code'?w.title.includes('CU-test-'):w.title.includes(path.basename(dir))))throw Error('非测试实例')
          bound.push(app)
        }
        if(!app)throw Error('未绑定')
        if(preopened&&!['bind','observe','screenshot','screen_probe','watch_screen'].includes(a))throw Error('仅允许读取专用测试实例')
        if(!['bind','restore','observe','screenshot','screen_probe','watch_screen'].includes(a)&&
          !(a==='window'&&['focus','info'].includes(input.operation))){
          if(app!=='code')throw Error('禁止操作 7-Zip')
          if(turn===1&&a==='open_file'&&input.text===source&&!files.length)files.push('source')
          else if(turn===2&&a==='focus_control'&&!typed&&editorRefs.has(input.ref)){}
          else if(turn===2&&a==='hotkey'&&input.text==='17+65'&&!typed){}
          else if(turn===2&&a==='type_text'&&!typed&&/^[ABC]\d{3}\|\d{2,4}\|\d{6}$/.test(input.text))typed=input.text
          else if(turn===2&&a==='save_file'&&input.text===output&&typed&&files.length===1)files.push('report')
          else if(!textOnly&&turn===1&&['drag','scroll_at','move_pointer','hold_pointer'].includes(a)&&shot&&files.length&&shot.region==='window'){
            const inside=(x,y)=>x>shot.width*.06&&x<shot.width*.91&&y>shot.height*.085&&y<shot.height*.82
            const timed=a==='hold_pointer'||a==='move_pointer'
            if(timed&&(input.keys||input.button&&input.button!=='left'))throw Error('测试仅允许移动鼠标和左键拖动')
            const scale=timed&&input.space==='1000'
            const [x,y,x2,y2]=[input.x,input.y,input.x2??input.x,input.y2??input.y].map((v,i)=>
              scale?Math.round(v*((i%2?shot.height:shot.width)-1)/1000):v)
            if(!inside(x,y)||a!=='scroll_at'&&(!inside(x2,y2)||y<88||y2<88))throw Error('不在编辑区')
            points.push([a,x,y,x2,y2,input.direction,input.amount])
          }else throw Error('动作超出测试范围 · '+a)
        }
        console.log('CU',app,a)
        const out=await task.run(input).catch(e=>{console.log('CU error',e.message.slice(0,120));throw e})
        if(preopened&&app==='code'&&out.items?.some(i=>i.value?.includes('CHECK '+serial)||i.name?.includes('CHECK '+serial)))files.push('source')
        if(out.retry)console.log('CU refresh',out.error)
        editorRefs=new Set((out.items||[]).filter(item=>item.actions?.includes('focus_control')&&
          ['Edit','Document'].includes(item.role)&&/source\.txt|SELECT-THIS-LINE|editor content|编辑器内容/i.test([item.name,item.value].join(' '))).map(item=>item.ref))
        actions.push(a)
        if(out.ref&&app==='code'&&(out.image||out.delta?.unchanged)){
          shot=out
          const crop=out.image&&PNG.sync.read(Buffer.from(out.image,'base64'))
          let image=crop
          if(out.delta){
            if(previous?.ref!==out.delta.baseRef)throw Error('增量截图缺少对应底图')
            image=previous.image
            if(crop)PNG.bitblt(crop,image,0,0,crop.width,crop.height,out.delta.x,out.delta.y)
          }
          previous={ref:out.ref,image}
          if(a==='screenshot'&&files.length&&out.region==='window'&&!initial)initial={data:Buffer.from(image.data)}
          if(a==='drag'||a==='hold_pointer'){
            let pixels=0
            for(let y=86;y<155;y++)for(let x=122;x<310;x++){
              const k=(y*image.width+x)*4
              if(image.data[k+2]-image.data[k]>65&&image.data[k+2]>90)pixels++
            }
            selection=pixels>250
          }
          if(a==='scroll_at'&&initial){
            let changes=0
            for(let y=160;y<620;y++)for(let x=70;x<250;x++){
              const k=(y*image.width+x)*4
              if(Math.abs(image.data[k]-initial.data[k])>50)changes++
            }
            scrolled=changes>600
          }
        }
        return out
      }}
    }
    return {questions,setTurn(i){turn=i},close,check(row){
      const report=fs.existsSync(output)?fs.readFileSync(output,'utf8'):null
      const sourceIntact=fs.readFileSync(source,'utf8')===content
      Object.assign(row,{orders,expected,report,sourceIntact,selection,scrolled,points,bound,actions,files})
      row.verified=row.finalText&&sourceIntact&&!row.picks&&!row.errors.length&&!row.approvals.length&&!row.failure&&
        (textOnly?row.calls.includes('search_start')&&bound.includes('seven')&&bound.includes('code')&&files.includes('source')&&row.reply.includes(expected):turn===1?row.calls.includes('search_start')&&bound.includes('seven')&&files.includes('source')&&selection&&scrolled&&row.images>=3&&
          [best.id,String(best.qty*best.price),serial].every(value=>row.reply.includes(value)):report===expected&&actions.includes('hotkey')&&files.includes('report'))
    }}
  }catch(e){close();throw e}
}
module.exports={thirdParty}
