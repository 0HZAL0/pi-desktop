import {parseDrag,changedPixels} from '../plugins/computer-use/canvas.mjs'
import {setTimeout as wait} from 'node:timers/promises'

const names=new Map([['矩形','Rectangle'],['菱形','Diamond'],['箭头','Arrow'],['椭圆','Ellipse'],['线条','Line']])
export function referenceCanvas(browser,url,signal){
  let receipt
  async function inspect(){
    signal.throwIfAborted()
    const state=await browser.page('snapshot',{boxes:true},signal)
    if(state.url!==url||state.tabs.length!==1||state.dialog)throw Error('画布目标已变化')
    const tools=[]
    let active,undo=false
    for(const line of state.snapshot.split('\n')){
      if(/- dialog/.test(line)){
        const box=line.match(/box=(\d+),\d+,(\d+),/)
        if(!box||Number(box[1])+Number(box[2])>460)throw Error('画布弹窗遮挡')
      }
      const match=line.match(/- button "([^"]+)".*?\[ref=(\w+)\]/)
      if(!match)continue
      const label=names.get(match[1])||match[1]
      if(['Undo','撤销'].includes(label)&&!line.includes('[disabled]'))undo=true
      if(![...names.values()].includes(label))continue
      tools.push({kind:'click',label,key:match[2],lowRisk:true})
      if(line.includes('[pressed]'))active=label
    }
    return {tools,active,undo}
  }
  async function image(){
    const shot=await browser.request('screenshot',{css:true},signal)
    if(shot.url!==url)throw Error('画布已跳转')
    const buf=Buffer.from(shot.png,'base64')
    const size=shot.derive?.geometry
    if(size?.innerWidth<1050||size?.innerHeight<620||!size&&(buf.readUInt32BE(16)<1050||buf.readUInt32BE(20)<620))
      throw Error('实际窗口不足以容纳授权画布')
    return buf
  }
  return {close:()=>browser.close(),async observe(){
    let view
    for(let i=0;i<30;i++){
      view=await inspect()
      if(view.tools.length===5)break
      await wait(350,null,{signal})
    }
    if(view.tools.length!==5)throw Error('未加载画布工具')
    const items=receipt?[]:view.tools
    if(view.active&&!receipt)items.push({kind:'drag',label:'用 '+view.active+' 绘制一个图形。text 填写整数 x1,y1,x2,y2，x 在 470–1029，y 在 210–579，跨度至少 50。',lowRisk:true})
    return {text:receipt?JSON.stringify(receipt):'绘图工具 '+(view.active||'尚未选择'),items,
      version:JSON.stringify([view.active,receipt,view.undo])}
  },async act(item,text,abort){
    abort.throwIfAborted()
    if(receipt)throw Error('禁止重复绘图')
    if(item.kind==='click'){
      await browser.page('act',{action:'click',target:{ref:item.key}},abort)
      if((await inspect()).active!==item.label)throw Error('工具未选中')
      return
    }
    const {active:tool,undo}=await inspect()
    if(!tool||undo||item.kind!=='drag')throw Error('无法核实初始画布')
    const [x,y,X,Y]=parseDrag(text)
    const before=await image()
    abort.throwIfAborted()
    await browser.page('act',{action:'timeline',events:[
      {type:'move',x,y},{type:'button_down',button:'left'},
      {type:'move',x:X,y:Y,steps:10},{type:'button_up',button:'left'}
    ]},abort)
    await wait(400,null,{signal:abort})
    const pixels=changedPixels(before,await image())
    if(!(await inspect()).undo||pixels<80)throw Error('绘制未核实')
    receipt={tool,x,y,X,Y,pixels}
  }}
}
