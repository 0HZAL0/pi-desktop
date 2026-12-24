const {randomUUID}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const motion=require('./motion.cjs')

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
function vision(c,driver,PNG,send,validate,interact,beforeClick=()=>{},prepare=async()=>{}){
  const session='pi-cu-'+randomUUID()
  let frame
  async function capture(w,region,focus){
    await validate(w)
    const {pid,windowId}=w
    let s
    try{
      s=await driver.getWindowState(c.GetWindowStateInput.new({session,pid,windowId,
        includeAccessibilityTree:false,includeScreenshot:true,maxImageDimension:region==='window'?1280:1920}))
    }catch{throw Object.assign(Error('窗口截图不可用'),{captureFailed:true})}
    const image=s?.images?.[0],bounds=s?.windowBounds
    if(!s||s.pid!==pid||s.windowId!==windowId||s.screenshotFrameValid!==true||!bounds||
      ![bounds.x,bounds.y,bounds.width,bounds.height].every(Number.isFinite)||bounds.width<=0||bounds.height<=0||
      image?.mimeType!=='image/png'||s.images.length!==1||typeof image.dataBase64!=='string'||image.dataBase64.length>16*1024*1024)
      throw Object.assign(Error('无法核实目标窗口截图'),{captureFailed:true})
    let pixels
    try{pixels=PNG.sync.read(Buffer.from(image.dataBase64,'base64'))}
    catch{throw Object.assign(Error('截图格式不可用'),{captureFailed:true})}
    if(pixels.width!==s.screenshotWidth||pixels.height!==s.screenshotHeight)throw Object.assign(Error('截图尺寸不一致'),{captureFailed:true})
    const width=region==='window'?pixels.width:Math.ceil(pixels.width/2)
    const height=region==='window'?pixels.height:Math.ceil(pixels.height/2)
    const left=region.endsWith('right')?pixels.width-width:0
    const top=region.startsWith('bottom')?pixels.height-height:0
    await validate(w,undefined,focus)
    return {pixels,bounds,width,height,left,top,region,pid,windowId,ref:randomUUID().slice(0,12)}
  }
  async function screenshot(w,region='window',incremental=false,previous=frame,focus='snapshot'){
    frame=null
    const shot=await capture(w,region,focus)
    return publish(shot,incremental,previous)
  }
  function publish(shot,incremental,previous){
    beforeClick()
    const {pixels,width,height,left,top,ref,region}=shot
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
  async function watch(w,input){
    const old=frame
    frame=null
    let result
    try{
      result=await motion.monitor(input,()=>capture(w,input.region||'window'),{check:beforeClick})
    }catch(e){
      if(!e.captureFailed)throw e
      return {items:[],dispatched:false,error:'驱动未返回可核实的窗口画面。请尝试窗口化模式或通过控件观察。',capture:'unavailable'}
    }
    if(result.error)return result
    const {shot,observation}=result
    if(observation.capture!=='visible')return {items:[],observation,dispatched:false,error:'目标画面疑似空白，暂停持续输入，请核对窗口或切到窗口化模式。'}
    return {...publish(shot,input.incremental,old),observation}
  }
  async function gesture(w,input){
    const old=frame
    frame=null
    const blocked=error=>({error,items:[],dispatched:false})
    if(!old||old.pid!==w.pid||old.windowId!==w.windowId||input.ref!==old.ref)
      return blocked('请先读取目标画面，使用最新 ref')
    const plan=motion.gesture(input,old)
    await prepare('gesture')
    let fresh
    try{fresh=await capture(w,old.region)}catch(e){
      if(!e.captureFailed)throw e
      return blocked('无法复核当前窗口画面，未派发持续操作')
    }
    if(JSON.stringify(fresh.bounds)!==JSON.stringify(old.bounds)||fresh.pixels.width!==old.pixels.width||
      fresh.pixels.height!==old.pixels.height)return blocked('窗口位置或尺寸已变化，请重新检查画面')
    if(motion.sample(fresh).blank)return blocked('目标画面疑似空白，不派发持续操作')
    if(plan.kind>=2){
      for(const [x,y] of [[plan.x,plan.y],[plan.x2,plan.y2]]){
        const p=point(old,x,y)
        if(!sameArea(old.pixels,fresh.pixels,p.x,p.y))return blocked('按下位置或终点的画面已变化，请重新截图')
      }
    }
    beforeClick()
    const outcome=await interact(w,{action:'motion',text:motion.encode(plan,fresh)})
    if(!outcome?.dispatched||!outcome.released)throw Error('持续输入结果或松键状态待核对，请勿重复执行')
    await delay(100)
    beforeClick()
    let after
    try{after=await capture(w,old.region)}catch(e){
      if(!e.captureFailed)throw e
      return {...outcome,uncertain:true,error:'输入已派发，无法读取操作后画面，禁止重放'}
    }
    const end=motion.sample(after)
    if(end.blank)return {...outcome,uncertain:true,error:'输入已派发，后续画面疑似空白，禁止重放'}
    const changePercent=motion.difference(motion.sample(fresh),end)
    return {...outcome,changePercent,...publish(after,input.incremental,old)}
  }
  async function act(w,input,foreground=false,rechecked=false){
    const {action,x,y,x2,y2,direction,amount=1,ref,sourceRef,incremental}=input
    const old=frame
    frame=null
    if(!old||old.pid!==w.pid||old.windowId!==w.windowId||old.ref!==ref||(!actions.includes(action)&&action!=='drop_file'))
      return {retry:true,error:'截图已失效，请重新截图'}
    const p=point(old,x,y)
    const end=action==='drag'?point(old,x2,y2):p
    const wheel=action==='scroll_at'
    const pointer=foreground||action==='drag'||wheel&&!driver.scroll||w.elevated===true
    if(pointer&&!foreground)await prepare('foreground')
    if(pointer&&!rechecked)await interact(w,{action:'focus'})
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
      const result=await interact(w,{action,sourceRef,text:[physical.x,physical.y].map(Math.round).join(',')})
      if(result.point)send({type:'pointer',point:result.point})
      return {dispatched:result.dispatched,items:[]}
    }
    if(pointer){
      const dest={x:fresh.bounds.x+end.x*fresh.bounds.width/fresh.pixels.width,
        y:fresh.bounds.y+end.y*fresh.bounds.height/fresh.pixels.height}
      const axis=action==='drag'?0:action==='scroll_at'?(['up','down'].includes(direction)?1:2):
        ({click_at:3,double_click_at:4,right_click_at:5})[action]
      const ticks=['left','down'].includes(direction)?-amount:amount
      const outcome=await interact(w,{action:'pointerInput',text:[physical.x,physical.y,dest.x,dest.y,axis,ticks].map(Math.round).join(',')})
      if(outcome?.obstructed&&outcome.dispatched===false){
        if(rechecked)throw Error('鼠标路径仍被遮挡')
        await prepare('obstructed')
        beforeClick()
        frame=old
        return act(w,input,true,true)
      }
      if(!outcome?.dispatched)throw Error('驱动未确认操作结果，请检查窗口，不要重放')
      await delay(500)
      return {dispatched:true,...await screenshot(w,old.region,incremental,old,wheel?'snapshot':'clicked')}
    }
    // Driver coordinates are in the latest window image, not screen DIPs.
    // Refusal is distinct from an unverified, partial or timed-out delivery.
    if(await prepare('background')){
      fresh=await capture(w,old.region)
      if(!stationary()||!unchanged())return {retry:true,region:old.region,error:'等待期间操作区域已变化，未执行'}
    }
    beforeClick()
    const options={session,target:c.ActionTarget.Window.new({pid,windowId}),deliveryMode:c.InputDeliveryMode.Background}
    let result
    try{
      result=wheel?await driver.scroll(c.ScrollInput.new({...options,...p,by:c.ScrollBy.Line,amount:BigInt(amount),
        direction:c.ScrollDirection[direction[0].toUpperCase()+direction.slice(1)]})):
        await driver.click(c.ClickInput.new({...options,position:c.ClickPosition.Coordinates.new(p),
          count:action==='double_click_at'?2:1,button:action==='right_click_at'?c.ClickButton.Right:c.ClickButton.Left}))
    }catch{throw Error('驱动未确认操作结果，请检查窗口，不要重放')}
    if(!result)throw Error('驱动未确认操作结果，请检查窗口，不要重放')
    const outcome=wheel?result.action:result
    const refused=outcome&&c.ActionEffect&&outcome.effect===c.ActionEffect.Refused
    if(refused&&outcome.error?.code==='background_unavailable'||
       wheel&&!outcome&&result.isError&&result.errorCode==='background_unavailable'){
      await prepare('foreground')
      beforeClick()
      frame=old
      return act(w,input,true)
    }
    if(refused||outcome?.error||result.isError)throw Error('驱动未确认操作结果，请检查窗口，不要重放')
    send({type:'pointer',point:{...physical,phase:wheel?'move':'click'}})
    const uncertain=!!result.degraded||!!outcome&&!!c.ActionEffect&&outcome.effect!==c.ActionEffect.Confirmed
    await delay(350)
    return {dispatched:true,...uncertain?{uncertain:true,hint:'驱动未确认效果，请核对新画面，不要重放'}:{},
      ...await screenshot(w,old.region,incremental,old,wheel?'snapshot':'clicked')}
  }
  return {screenshot,act,gesture,watch,invalidate(){frame=null}}
}
module.exports={vision,point,sameArea,changes,actions}
