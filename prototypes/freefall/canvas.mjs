import {setTimeout as wait} from 'node:timers/promises'
import {dragPoints} from './edge.mjs'
const shapes=['Rectangle','Diamond','Ellipse','Line','Arrow']

// Only the fresh Excalidraw document. Events stay in this private CDP target.
export async function canvas({evaluate,guard,call,signal}){
  let receipt,after,changed=false
  const layer=()=>evaluate('('+function(){
    const el=document.querySelector('canvas.static')
    if(!el||el.width!==1280||el.height!==720)return null
    const data=el.getContext('2d').getImageData(470,210,560,370).data
    let count=0,left=560,top=370,right=0,bottom=0,hash=0
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]<80||Math.min(data[i],data[i+1],data[i+2])>195)continue
      const x=(i/4)%560,y=Math.floor(i/2240)
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
      count++
      hash=(Math.imul(hash,31)+i+data[i]*17+data[i+1]*11+data[i+2])|0
    }
    return {count,hash,width:right-left,height:bottom-top}
  }.toString()+')()')
  async function controls(){
    await guard()
    const {nodes}=await call('Accessibility.getFullAXTree')
    const buttons=nodes.filter(n=>n.role?.value==='button'&&!n.ignored&&shapes.includes(n.name?.value))
    const current=buttons.find(n=>n.properties.some(p=>p.name==='pressed'&&String(p.value.value)==='true'))
    return {buttons,current:current?.name.value}
  }
  const mouse=(type,x,y,buttons)=>call('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons,clickCount:1})
  return {async observe(){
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
      await wait(100,null,{signal})
      if((await controls()).current!==item.label)throw Error('未选中工具')
      return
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
    await wait(330,null,{signal})
    after=await layer()
    if(!after||after.count<80||Math.abs(after.width-Math.abs(X-x))>15||Math.abs(after.height-Math.abs(Y-y))>15)
      throw Error('画布真实范围不符')
    receipt={tool:current,x,y,X,Y,pixels:after.count,width:after.width,height:after.height}
  }}
}
