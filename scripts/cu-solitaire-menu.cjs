// Explicit menu or single-player smoke. Only the installed Microsoft package is eligible.
// Only explicitly named game controls. No login, store, ads, or general input.
const {ps}=require('./cu-office-real.cjs')
const {setTimeout:delay}=require('node:timers/promises')
const host=require('../desktop/cu/host.cjs'),launcher=require('../desktop/cu/launch.cjs')
const packageName='Microsoft.MicrosoftSolitaireCollection_8wekyb3d8bbwe!App'
const button=process.argv.includes('--rules')?'我知道规则':process.argv.includes('--klondike-ocr')?'Klondike':''
const card=process.argv.includes('--play-ace')
const point=!!button||card
const {PNG}=require('../plugins/computer-use/node_modules/pngjs')
function board(image,boxes=[]){
  const {width,height,data}=PNG.sync.read(Buffer.from(image,'base64'))
  if(width!==1280||height!==994)return {}
  function white(x,y){
    let n=0
    for(let i=x;i<x+100;i++)for(let j=y;j<y+100;j++){
      const k=(j*width+i)*4
      if(Math.min(data[k],data[k+1],data[k+2])>230)n++
    }
    return n/10000
  }
  const label=boxes.filter(w=>w.x>=900&&w.x<1100&&w.y>=45&&w.y<85)
    .sort((a,b)=>a.x-b.x).map(w=>w.text).join('')
  const digits=label.match(/^分数[:：](\d+)$/)?.[1]
  return {source:white(270,362),above:[590,750,910,1070].map(x=>white(x,130)),score:digits===undefined?null:Number(digits)}
}
function verifiedMove(boards,reply){
  const start=boards[0],end=boards.at(-1)
  return boards.length>=2&&start.score===0&&end.score===15&&
    start.above.every(n=>n<.1)&&end.above.filter(n=>n>.5).length===1&&
    Math.abs(end.source-start.source)>.1&&/(?:分数[^0-9]{0,12}15(?!\d)|(?<!\d)15\s*分)/.test(reply)
}
function onLabel(boxes,x,y){
  for(let i=0;i<boxes.length;i++){
    let label=''
    const first=boxes[i]
    for(const word of boxes.slice(i,i+button.length)){
      label+=word.text
      if(Math.abs(word.y-first.y)>10||!button.toLowerCase().startsWith(label.toLowerCase()))break
      if(label.toLowerCase()===button.toLowerCase()&&x>=first.x&&x<=word.x+word.width&&y>=first.y&&y<=first.y+first.height)return true
    }
  }
  return false
}
const safe=/^(?:Solitaire|Microsoft Solitaire Collection|Solitaire & Casual Games|菜单|设置|选项|帮助|主题|主页|经典纸牌|纸牌|每日挑战|蜘蛛纸牌|空当接龙|Menu|Settings|Options|Help|Home|Themes|Klondike|Spider|FreeCell|Pyramid|TriPeaks|Daily Challenges|Sign in|登录|更新|Update|Play|开始|隐私|Privacy|同意|接受|Accept|继续|Continue)$/i
async function menu(){
  const original=host.startWorker,start=launcher.start
  const getPid=()=>ps("$pkg=Get-AppxPackage Microsoft.MicrosoftSolitaireCollection; Get-Process -Name Solitaire -ErrorAction SilentlyContinue | Where-Object Path -eq (Join-Path $pkg.InstallLocation 'Solitaire.exe') | Select-Object -ExpandProperty Id;exit 0")
  let pid=getPid()
  if(!pid){
    ps("Start-Process -FilePath 'shell:AppsFolder\\"+packageName+"'")
    for(let i=0;i<15&&!pid;i++){await delay(1000);pid=getPid()}
  }
  if(!/^\d+$/.test(pid))throw Error('无法唯一定位 Solitaire 包进程')
  await delay(4500)
  const actions=[],labels=new Set(),clicked=[],after=[],boards=[]
  launcher.start=async()=>{throw Error('禁止启动其他程序')}
  host.startWorker=async opts=>{
    const worker=await original(opts)
    let rows,shot,bound=false
    return {...worker,async run(input){
      const a=input.action
      if(a==='list'){
        rows=await worker.run(input)
        return rows.filter(w=>String(w.childPid||w.pid)===pid&&/^Solitaire\.exe$/i.test(w.app))
      }
      if(a==='bind'){
        const w=rows?.[input.index]
        bound=String(w?.childPid||w?.pid)===pid&&/^Solitaire\.exe$/i.test(w.app)
      }
      const aimed=point&&a==='hold_pointer'&&input.durationMs<=180&&!input.keys&&(!input.button||input.button==='left')&&[undefined,input.x].includes(input.x2)&&[undefined,input.y].includes(input.y2)&&!clicked.length&&shot?.ref===input.ref&&shot&&(!input.space||input.space==='pixel')&&(card?
        shot.board.source>.5&&shot.board.above.every(n=>n<.1)&&input.x>=270&&input.x<=365&&input.y>=365&&input.y<=505&&shot.boxes.some(w=>w.text==='提'):
        onLabel(shot.boxes,input.x,input.y))
      const info=a==='window'&&input.operation==='info'
      if(!bound||!info&&!aimed&&!['bind','observe','screenshot','screen_probe'].includes(a))throw Error('仅允许只读查看指定游戏菜单控件')
      if(aimed)clicked.push(button||'second card')
      const result=await worker.run(input)
      if(info)return result
      if(result.image){
        const {words}=require('../desktop/attachment-ocr.cjs')
        const boxes=await words(result.image,opts.signal)
        if(clicked.length&&result.region==='window')after.push(boxes.map(w=>w.text).join('').match(/我知道规则|向我展示玩法|难度|简单|初级|中级|困难|容易|大师|随机|新游戏|新牌局|发牌|提示|撤消|分数/g)||[])
        shot=result.region==='window'?{ref:result.ref,boxes,board:card?board(result.image,boxes):null}:undefined
        if(shot?.board)boards.push(shot.board)
        for(const word of boxes)if(safe.test(word.text))labels.add(word.text)
        if(result.region==='window')require('node:fs').writeFileSync('dist/pi-solitaire-window.png',Buffer.from(result.image,'base64'))
        actions.push(a)
        return result
      }
      actions.push(a)
      result.items=(result.items||[]).filter(i=>safe.test(i.name)).map(i=>{
        labels.add(i.name)
        return {name:i.name,role:i.role,actions:[]}
      })
      return result
    }}
  }
  return {questions:[card?'请在已打开的 Solitaire & Casual Games (Solitaire.exe) 经典单人纸牌简单牌局，先用 screen_probe 核对牌桌和完整窗口尺寸，不要调用 window。1280×994 窗口第二列可见的黑桃 A 中心在图内像素 (319,435)，只用一次 hold_pointer 左键原地 110ms，让它自动移入上方收牌区。再观察一次整窗，报告最新分数。不要点击其他位置或登录、消费。':button==='我知道规则'?'在 Solitaire & Casual Games (Solitaire.exe) 用 ocr 读取完整窗口，确认是克朗代克欢迎页后用 hold_pointer 在「我知道规则」文字中心按住左键 110ms，不移动。只按一次。接着用 ocr 核对完整窗口，报告界面和按钮。不点其他内容、不登录、不消费。':point?'在 Solitaire & Casual Games (Solitaire.exe) 用 ocr 读取完整窗口，先核实主页有 Spider 和 Klondike，如果仍在主页，使用 hold_pointer 按住左键 110ms 后自动松开，位置为 Klondike 文字中心，不移动进入经典纸牌。然后只观察完整窗口，报告当前界面和是否出现难度选项。如果仍在主页就如实报告并停止。不得登录、消费或点击其他内容。':'只读查看已打开的 Solitaire & Casual Games（Solitaire.exe）主菜单，报告实际可见的菜单项和设置入口原文。使用控件观察，控件不足时用 ocr 读取游戏窗口，不要报告账户信息，无法读取时明确说明。禁止点击、登录、开始对局或更改设置。'],
    setTurn(){},close(){host.startWorker=original;launcher.start=start},
    check(row){
      row.labels=[...labels];row.actions=actions;row.clicked=clicked;row.after=after;row.boards=boards
      const changed=after.some(items=>items.filter(x=>row.reply.includes(x)).length>=2&&(button!=='我知道规则'||!items.includes(button)))
      row.verified=actions.includes('bind')&&row.finalText&&!row.errors.length&&!row.failure&&!row.picks&&
        (card?clicked.length===1&&actions.includes('hold_pointer')&&verifiedMove(boards,row.reply):point?clicked.length===1&&actions.includes('hold_pointer')&&changed:row.labels.filter(x=>row.reply.includes(x)).length>=2)
    }}
}
module.exports={menu,board,verifiedMove}
