import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import * as c from '@trycua/cua-driver'

// Coordinates are presentation-only and never enter Task observations or model calls.
export function pointInFrame(send,box,phase='move',text=false){
  if(!send)return
  if(!box||![box.x,box.y,box.w,box.h].every(Number.isFinite)||box.w<=0||box.h<=0)return send(null)
  send({x:box.x+(text?Math.min(box.w/2,28):box.w/2),
    y:box.y+(text?Math.min(box.h/2,30):box.h/2),phase})
}

export function fromViewport(frame,size,send){
  if(!frame||!size||!(size.width>0&&size.height>0&&frame.w>0&&frame.h>0))return
  const sx=frame.w/size.width,sy=frame.h/size.height
  if(!Number.isFinite(sx+sy)||Math.abs(sx-sy)>.03)return
  return (x,y,phase)=>{
    if(x<0||y<0||x>=size.width||y>=size.height)return send(null)
    send({x:frame.x+x*sx,y:frame.y+y*sy,phase})
  }
}

export async function pagePointer(browser,page,signal,send){
  const session='pi-cu-view-'+randomUUID()
  const dev=await browser.newBrowserCDPSession()
  let pid
  try{
    const {processInfo}=await dev.send('SystemInfo.getProcessInfo')
    pid=processInfo.find(p=>p.type==='browser')?.id
  }finally{await dev.detach()}
  if(!pid)throw Error('浏览器进程不可用')
  const driver=c.CuaDriver.create()
  let handle
  async function close(){
    try{await driver.endSession(c.EndSessionInput.new({session}))}
    finally{await driver.shutdown();driver.uniffiDestroy()}
  }
  try{await driver.startSession(c.StartSessionInput.new({session}))}
  catch(e){await close().catch(()=>{});throw e}
  async function mapping(){
    signal.throwIfAborted()
    try{
      const {windows}=await driver.listWindows(c.ListWindowsInput.new({pid,onScreenOnly:true}),{signal})
      const title=await page.title()
      const list=windows.filter(w=>w.pid===pid&&w.isOnScreen&&w.appName.toLowerCase()==='msedge.exe'&&w.title&&
        (!title||w.title.includes(title))&&(!handle||w.windowId===handle))
      if(list.length===1){
        handle??=list[0].windowId
        if(handle===list[0].windowId){
          const state=await driver.getWindowState(c.GetWindowStateInput.new({pid,windowId:handle,session,
            includeScreenshot:false,includeAccessibilityTree:true,maxElements:900}),{signal})
          const doc=state.elements?.find(e=>e.role==='Document'&&
            (e.label===page.url()||title&&e.label?.includes(title)))
          const map=fromViewport(doc?.frame,page.viewportSize(),send)
          if(map&&state.pid===pid&&state.windowId===handle)return map
        }
      }
    }catch{signal.throwIfAborted()}
    send(null)
  }
  async function control(locator,phase,abort){
    const map=await mapping()
    if(!map)return
    const box=await locator.boundingBox()
    if(!box)return send(null)
    const x=box.x+box.width/2,y=box.y+box.height/2
    map(x,y,'move')
    await delay(180,null,{signal:abort})
    const now=await locator.boundingBox()
    if(!now||now.x!==box.x||now.y!==box.y||now.width!==box.width||now.height!==box.height)
      throw Error('控件已移动，请重新观察')
    map(x,y,phase)
  }
  return {close,control,mapping}
}
