import {setTimeout as wait} from 'node:timers/promises'
import {dragPoints} from './edge.mjs'
// Rounded diamond vertices fall inside the drag box. Check both the center
// and the outline, rather than allowing a larger error for every shape.
export function matchesBounds(tool,[x,y,X,Y],state){
  if(!state||state.count<80)return false
  const w=Math.abs(X-x),h=Math.abs(Y-y)
  const fits=(span,actual)=>Math.abs(span-actual)<=15||
    tool==='Diamond'&&actual>=span*.92&&actual<=span
  if(!fits(w,state.width)||!fits(h,state.height))return false
  if(tool!=='Diamond')return true
  return Math.abs(state.cx-(x+X)/2)<=6&&Math.abs(state.cy-(y+Y)/2)<=6&&
    state.outline>=state.count*.9
}
const shapes=['Rectangle','Diamond','Ellipse','Line','Arrow']

// Only the fresh Excalidraw document. Events stay in this private CDP target.
export async function canvas({evaluate,guard,call,signal}){
  let receipt,after,changed=false
  let diamond=null
  const layer=()=>evaluate('('+function(box){
    const el=document.querySelector('canvas.static')
    if(!el||el.width!==1280||el.height!==720)return null
    const data=el.getContext('2d').getImageData(470,210,560,370).data
    let count=0,left=560,top=370,right=0,bottom=0,hash=0,outline=0
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]<80||Math.min(data[i],data[i+1],data[i+2])>195)continue
      const x=(i/4)%560,y=Math.floor(i/2240)
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
      if(box){
        const [a,b,c,d]=box
        const radius=Math.abs((2*(470+x)-a-c)/(c-a))+Math.abs((2*(210+y)-b-d)/(d-b))
        if(Math.abs(radius-1)<=.18)outline++
      }
      count++
      hash=(Math.imul(hash,31)+i+data[i]*17+data[i+1]*11+data[i+2])|0
    }
    return {count,hash,width:right-left,height:bottom-top,cx:470+(left+right)/2,cy:210+(top+bottom)/2,outline}
  }.toString()+')('+JSON.stringify(diamond)+')')
  async function controls(){
    await guard()
    const {nodes}=await call('Accessibility.getFullAXTree')
    const buttons=nodes.filter(n=>n.role?.value==='button'&&!n.ignored&&shapes.includes(n.name?.value))
    const current=buttons.find(n=>n.properties.some(p=>p.name==='pressed'&&String(p.value.value)==='true'))
    return {buttons,current:current?.name.value}
  }
  const mouse=(type,x,y,buttons)=>call('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons,clickCount:1})
  return {preflight(item,text){
    if(item.kind==='drag')dragPoints(text)
  },async observe(){
    const {buttons,current}=await controls()
    const state=await layer()
    if(!state)throw Error('画布尺寸变化')
    if(receipt){
      if(changed||JSON.stringify(state)!==JSON.stringify(after)){
        changed=true
        throw Error('操作结果待核对，画布已变化')
      }
      return {text:JSON.stringify(receipt),version:JSON.stringify(state),items:[],evidence:state}
    }
    const items=buttons.map(n=>({kind:'click',label:n.name.value}))
    if(current)items.push({kind:'drag',label:current+'，text 填 x1,y1,x2,y2，x 在 470–1029，y 在 210–579，跨度至少 50 像素'})
    return {text:'空白画布，当前工具 '+(current||'未选中'),items,
      version:JSON.stringify([state,current,buttons.map(n=>n.backendDOMNodeId)])}
  },async act(item,text){
    if(receipt)throw Error('已绘图')
    const {buttons,current}=await controls()
    if(item.kind==='click'){
      const chosen=buttons.filter(n=>n.name.value===item.label)
      if(chosen.length!==1)throw Error('绘图工具不唯一')
      const {object}=await call('DOM.resolveNode',{backendNodeId:chosen[0].backendDOMNodeId})
      await call('Runtime.callFunctionOn',{objectId:object.objectId,functionDeclaration:'function(){this.click()}'})
      for(let i=0;i<12;i++){
        await wait(100,null,{signal})
        if((await controls()).current===item.label)return
      }
      throw Error('未选中工具')
    }
    if(item.kind!=='drag'||!current)throw Error('未选择绘图工具')
    const [x,y,X,Y]=dragPoints(text)
    const before=await layer()
    if(!before||before.count>0)throw Error('画布非空')
    const points=Array.from({length:13},(_,i)=>[Math.round(x+(X-x)*i/12),Math.round(y+(Y-y)*i/12)])
    if(!await evaluate(JSON.stringify(points)+'.every(([x,y])=>document.elementFromPoint(x,y)?.matches("canvas.interactive"))'))
      throw Error('画布有遮挡')
    await mouse('mouseMoved',x,y,0)
    await mouse('mousePressed',x,y,1)
    try{
      for(const [px,py] of points.slice(1)){
        await wait(18,null,{signal})
        await mouse('mouseMoved',px,py,1)
      }
    }finally{if(!signal.aborted)await mouse('mouseReleased',X,Y,0)}
    // Wait for the renderer to stabilize without replaying the drag.
    if(current==='Diamond')diamond=[x,y,X,Y]
    let last,stable=0
    for(let i=0;i<20;i++){
      await wait(110,null,{signal})
      after=await layer()
      stable=after?.count>=80&&after.hash===last?.hash?stable+1:0
      if(stable>=3)break
      last=after
    }
    if(stable<3||!matchesBounds(current,[x,y,X,Y],after))throw Error('画布真实范围不符')
    receipt={tool:current,x,y,X,Y,pixels:after.count,width:after.width,height:after.height}
  }}
}
