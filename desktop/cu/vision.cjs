const {randomUUID}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')

function sameArea(a,b,x,y){
  if(!a||!b||a.width!==b.width||a.height!==b.height)return false
  let changed=0,total=0
  for(let j=Math.max(y-18,0);j<=Math.min(a.height-1,y+18);j++){
    for(let i=Math.max(x-18,0);i<=Math.min(a.width-1,x+18);i++){
      const k=(j*a.width+i)*4
      total++
      if([0,1,2].some(offset=>Math.abs(a.data[k+offset]-b.data[k+offset])>12))changed++
    }
  }
  return total>0&&changed/total<.025
}
function point(frame,x,y){
  if(!frame||![x,y].every(Number.isInteger)||x<0||x>=frame.width||y<0||y>=frame.height)
    throw Error('请使用最新截图范围内的整数像素坐标')
  return {x:x+frame.left,y:y+frame.top}
}
const actions=['click_at','double_click_at','right_click_at','drag','scroll_at']
// A patch is always expressed in the previous region's pixel grid. Retain
// full pixels locally for hit testing, even when no image is sent.
function changes(old,shot){
  if(!old||old.pid!==shot.pid||old.windowId!==shot.windowId||old.region!==shot.region||old.width!==shot.width||
    old.height!==shot.height||old.pixels.width!==shot.pixels.width||old.pixels.height!==shot.pixels.height||
    JSON.stringify(old.bounds)!==JSON.stringify(shot.bounds))return
  const {width,height,left,top,pixels}=shot
  let x0=width,y0=height,x1=-1,y1=-1
  const a=old.pixels.data,b=pixels.data
  for(let y=0;y<height;y++){
    let i=((y+top)*pixels.width+left)*4
    for(let x=0;x<width;x++,i+=4){
      if(a[i]===b[i]&&a[i+1]===b[i+1]&&a[i+2]===b[i+2]&&a[i+3]===b[i+3])continue
      x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=y
    }
  }
  if(x1<0)return {baseRef:old.ref,unchanged:true}
  const x=Math.max(0,x0-24),y=Math.max(0,y0-24)
  const w=Math.min(width,x1+25)-x,h=Math.min(height,y1+25)-y
  if(w*h<=width*height*0.65)return {baseRef:old.ref,x,y,width:w,height:h}
}
function vision(c,driver,PNG,send,validate,interact,beforeClick=()=>{}){
  const session='pi-cu-'+randomUUID()
  let frame
  async function capture(w,region){
    await validate(w)
    const {pid,windowId}=w
    const s=await driver.getWindowState(c.GetWindowStateInput.new({session,pid,windowId,
      includeAccessibilityTree:false,includeScreenshot:true,maxImageDimension:region==='window'?1280:1920}))
    const image=s.images?.[0],bounds=s.windowBounds
    if(s.pid!==pid||s.windowId!==windowId||s.screenshotFrameValid!==true||!bounds||
      ![bounds.x,bounds.y,bounds.width,bounds.height].every(Number.isFinite)||bounds.width<=0||bounds.height<=0||
      image?.mimeType!=='image/png'||s.images.length!==1||image.dataBase64.length>16*1024*1024)
      throw Error('无法核实目标窗口截图')
    const pixels=PNG.sync.read(Buffer.from(image.dataBase64,'base64'))
    if(pixels.width!==s.screenshotWidth||pixels.height!==s.screenshotHeight)throw Error('截图尺寸不一致')
    const width=region==='window'?pixels.width:Math.ceil(pixels.width/2)
    const height=region==='window'?pixels.height:Math.ceil(pixels.height/2)
    const left=region.endsWith('right')?pixels.width-width:0
    const top=region.startsWith('bottom')?pixels.height-height:0
    await validate(w)
    return {pixels,bounds,width,height,left,top,region,pid,windowId,ref:randomUUID().slice(0,12)}
  }
  async function screenshot(w,region='window',incremental=false,previous=frame){
    frame=null
    const shot=await capture(w,region)
    const {pixels,width,height,left,top,ref}=shot
    const delta=incremental?changes(previous,shot):undefined
    const result={width,height,region,ref,...delta?{delta}:{}}
    if(delta?.unchanged){frame=shot;return result}
    const cw=delta?.width??width,ch=delta?.height??height
    const crop=new PNG({width:cw,height:ch})
    PNG.bitblt(pixels,crop,left+(delta?.x||0),top+(delta?.y||0),cw,ch,0,0)
    const data=PNG.sync.write(crop).toString('base64')
    if(data.length>6*1024*1024)throw Error('截图过大，请选择局部区域')
    frame=shot
    return {...result,image:data}
  }
  async function act(w,{action,x,y,x2,y2,direction,amount=1,ref,sourceRef,incremental}){
    const old=frame
    frame=null
    if(!old||old.windowId!==w.windowId||old.ref!==ref||(!actions.includes(action)&&action!=='drop_file'))
      return {retry:true,error:'截图已失效，请重新截图'}
    const p=point(old,x,y)
    const end=action==='drag'?point(old,x2,y2):p
    const pointer=action==='drag'||action==='scroll_at'||w.elevated===true
    if(pointer)await interact(w,'focus')
    let fresh=await capture(w,old.region)
    const stationary=()=>JSON.stringify(fresh.bounds)===JSON.stringify(old.bounds)
    const unchanged=()=>sameArea(old.pixels,fresh.pixels,p.x,p.y)&&sameArea(old.pixels,fresh.pixels,end.x,end.y)
    // A blinking text caret may obscure a drag endpoint. Check a second
    // capture before sending input, retaining the same pixel thresholds.
    if(action==='drag'&&stationary()&&!unchanged()){
      await delay(420)
      fresh=await capture(w,old.region)
    }
    if(!stationary()||!unchanged())
      return {retry:true,region:old.region,error:'窗口位置、尺寸或操作区域已变化，未执行，请重新截图'}
    const {pid,windowId}=w
    const physical={x:fresh.bounds.x+p.x*fresh.bounds.width/fresh.pixels.width,
      y:fresh.bounds.y+p.y*fresh.bounds.height/fresh.pixels.height}
    await validate(w,physical)
    if(action==='drop_file'){
      const result=await interact(w,action,[physical.x,physical.y].map(Math.round).join(','),sourceRef)
      if(result.point)send({type:'pointer',point:result.point})
      return {dispatched:result.dispatched,items:[]}
    }
    if(pointer){
      const dest={x:fresh.bounds.x+end.x*fresh.bounds.width/fresh.pixels.width,
        y:fresh.bounds.y+end.y*fresh.bounds.height/fresh.pixels.height}
      const axis=action==='drag'?0:action==='scroll_at'?(['up','down'].includes(direction)?1:2):
        ({click_at:3,double_click_at:4,right_click_at:5})[action]
      const ticks=['left','down'].includes(direction)?-amount:amount
      send({type:'pointer',point:{...physical,phase:axis?'move':'down'}})
      await interact(w,'pointerInput',[physical.x,physical.y,dest.x,dest.y,axis,ticks].map(Math.round).join(','))
      send({type:'pointer',point:{...dest,phase:axis?'move':'up'}})
      await delay(500)
      return {dispatched:true,...await screenshot(w,old.region,incremental,old)}
    }
    send({type:'pointer',point:{...physical,phase:'click'}})
    // The pinned Windows driver consumes pixels in its latest window capture,
    // not global screen pixels or Electron DIPs. Never fall back to global input.
    beforeClick()
    const result=await driver.click(c.ClickInput.new({session,target:c.ActionTarget.Window.new({pid,windowId}),
      position:c.ClickPosition.Coordinates.new(p),deliveryMode:c.InputDeliveryMode.Background,
      count:action==='double_click_at'?2:1,button:action==='right_click_at'?c.ClickButton.Right:c.ClickButton.Left}))
    if(result.error||result.isError)throw Error('驱动未确认点击结果，请检查窗口，不要重放')
    await delay(350)
    return {dispatched:true,...await screenshot(w,old.region,incremental,old)}
  }
  return {screenshot,act,invalidate(){frame=null}}
}
module.exports={vision,point,sameArea,changes,actions}
