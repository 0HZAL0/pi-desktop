// The test starts with a selected object. Only rendered pixels inside the
// granted canvas area are used to find its bounds and check each edit.
import {parseDrag,dragCanvas} from './canvas.mjs'
import {setTimeout as delay} from 'node:timers/promises'
const colors=['#1e1e1e','#e03131','#2f9e44','#1971c2','#f08c00']

export async function editShape(page,check,close,signal,cursor){
  const button=name=>page.getByRole('button',{name,exact:true})
  const surface=page.locator('canvas.interactive')
  async function guard(){
    check()
    const box=await surface.boundingBox()
    if(!box||box.x!==0||box.y!==0||box.width!==1280||box.height!==720)throw Error('画布已移动或缩放')
    for(const popup of await page.getByRole('dialog').all()){
      const area=await popup.boundingBox()
      if(!area||area.x+area.width>=470||await popup.getAttribute('class')!=='color-picker-container')
        throw Error('有弹窗遮盖目标')
    }
    check()
  }
  async function move(x,y,X,Y,abort){
    await guard()
    for(const [left,top] of [[x,y],[X,Y]])await surface.click({trial:true,position:{x:left,y:top}})
    abort.throwIfAborted()
    await dragCanvas(page,check,guard,cursor,[x,y,X,Y],abort)
    await delay(300,null,{signal:abort})
  }
  async function pixels(){
    await guard()
    const state=await page.locator('canvas.static').evaluate(canvas=>{
      const data=canvas.getContext('2d').getImageData(470,210,560,370).data
      let left=1030,right=0,top=580,bottom=0
      const counts=new Map()
      for(let i=0;i<data.length;i+=4){
        const [r,g,b,a]=data.subarray(i,i+4)
        if(a<245||Math.min(r,g,b)>190)continue
        const x=470+(i/4)%560,y=210+Math.floor(i/2240)
        const color='#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('')
        counts.set(color,1+(counts.get(color)||0))
        left=Math.min(left,x);right=Math.max(right,x)
        top=Math.min(top,y);bottom=Math.max(bottom,y)
      }
      const [stroke,count]=[...counts].sort((a,b)=>b[1]-a[1])[0]||[]
      return {left,right,top,bottom,stroke,count}
    })
    check()
    if(!state.count||state.count<100||!colors.includes(state.stroke))throw Error('未找到可核实的轮廓')
    return state
  }
  await button('Rectangle').waitFor({timeout:15000})
  await guard()
  await cursor?.control(button('Rectangle'),'click',signal)
  check()
  await button('Rectangle').click()
  await move(553,295,763,465,signal)
  const initial=await pixels()
  let moved=false,painted=false
  return {close,async observe(){
    const current=await pixels(),items=[]
    if(!painted){
      for(const label of colors)if(label!==current.stroke&&await button(label).isVisible())
        items.push({kind:'click',label:'轮廓颜色 '+label,key:label,lowRisk:true})
    }
    if(!moved)items.push({kind:'drag',label:'移动选中图形。text 为 x1,y1,x2,y2，从图形内部拖动，图形需留在 x 470–1029、y 210–579 范围内。',lowRisk:true})
    const text=JSON.stringify({initial,current,moved,painted})
    return {text,items,version:text}
  },async act(item,text,abort){
    const before=await pixels()
    if(item.kind==='click'&&!painted&&colors.includes(item.key)){
      await cursor?.control(button(item.key),'click',abort)
      check()
      abort.throwIfAborted()
      await button(item.key).click()
      await delay(200,null,{signal:abort})
      const after=await pixels()
      if(after.stroke!==item.key||Math.abs(after.left-before.left)>3||Math.abs(after.top-before.top)>3)
        throw Error('颜色变化未核实')
      painted=true
      return
    }
    if(item.kind!=='drag'||moved)throw Error('操作不可用')
    const [x,y,X,Y]=parseDrag(text)
    const dx=X-x,dy=Y-y
    if(x<before.left+15||x>before.right-15||y<before.top+15||y>before.bottom-15||
       before.left+dx<470||before.right+dx>=1030||before.top+dy<210||before.bottom+dy>=580)
      throw Error('位置越出对象或画布范围')
    await move(x,y,X,Y,abort)
    const after=await pixels()
    if(['left','right','top','bottom'].some(k=>Math.abs(after[k]-before[k]-(['left','right'].includes(k)?dx:dy))>4)||
      after.stroke!==before.stroke)throw Error('移动结果未核实')
    moved=true
  }}
}
