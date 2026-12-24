// Cua Driver comparison. Playwright owns the temporary test fixture and checks
// URL, focus and effects. Only the native accessibility tree exposes candidates.
// All clicks, drags and keyboard input in this lane go through Cua Driver.
import * as c from '@trycua/cua-driver'
import {setTimeout as delay} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'
import {openPage} from './browser.mjs'
import {drawing} from './canvas.mjs'

export function openNativeRelease(signal){
  return openNativePage({url:'https://github.com/0HZAL0/pi-desktop/releases',match:'0HZAL0/pi-desktop'},signal)
}
export function openNativePage(scope,signal){
  return openPage(scope,signal,async({page,other,check,close:dispose,pid})=>{
    const driver=c.CuaDriver.create()
    const session='cu-'+randomUUID().slice(0,12)
    let windowId
    const fieldFor=tab=>scope.reveal?tab.locator('input:not([type]):visible:enabled:not([readonly]),input[type=text]:visible:enabled:not([readonly])'):
      tab.getByRole('textbox',{name:'Text input',exact:true})
    async function close(){
      try{await driver.endSession(c.EndSessionInput.new({session}))}
      finally{
        await driver.shutdown()
        driver.uniffiDestroy()
        await dispose()
      }
    }
    async function identify(tab){
      check()
      if(!pid)throw Error('无独立进程')
      const title=(await tab.title())||new URL(tab.url()).pathname.split('/').at(-1)
      if(!title)throw Error('无标题页面')
      const {windows}=await driver.listWindows(c.ListWindowsInput.new({pid,onScreenOnly:false}),{signal})
      const list=windows.filter(w=>w.pid===pid&&w.isOnScreen&&w.title.includes(title)&&w.appName.toLowerCase()==='msedge.exe')
      if(list.length!==1)return
      windowId??=list[0].windowId
      if(list[0].windowId!==windowId)throw Error('窗口已变化')
      return {pid,windowId}
    }
    async function inspect(tab,capture=false){
      const id=await identify(tab)
      if(!id)return
      const state=await driver.getWindowState(c.GetWindowStateInput.new({...id,session,includeAccessibilityTree:true,
        includeScreenshot:capture,maxImageDimension:0,maxElements:1200}),{signal})
      check()
      if(state.pid!==pid||state.windowId!==windowId)throw Error('目标已变化')
      const rows=state.elements||[]
      const title=(await tab.title())||new URL(tab.url()).pathname.split('/').at(-1)
      const doc=rows.find(e=>e.role==='Document'&&e.label?.includes(title))
      if(!doc)return
      const content=[],items=[]
      for(const e of rows.slice(rows.indexOf(doc)+1)){
        if(e.depth<=doc.depth)break
        if(!e.isPassword&&e.label&&e.label!==content.at(-1))content.push(e.label)
        if(e.isPassword||!e.elementToken||e.enabled===false)continue
        if(scope.editable&&e.role==='Edit'&&(scope.reveal||e.label?.includes('Text input')))
          items.push({label:e.label||'textbox',kind:'fill',key:e.elementToken,value:e.value||'',lowRisk:true})
        if((scope.reveal&&e.label===scope.reveal)||(scope.canvas&&/^(Rectangle|Diamond|Arrow|Ellipse|Line)$/.test(e.label)))
          items.push({label:e.label,kind:'click',key:e.elementToken,lowRisk:true})
      }
      const text=content.join('\n').slice(0,12000)
      return {text,items,bounds:doc.frame,window:state.windowBounds}
    }
    const target=()=>c.ActionTarget.Window.new({pid,windowId})
    function checkDelivery(result){
      if(result.isError&&result.errorCode==='background_unavailable'){
        throw Object.assign(Error('原生驱动不支持该窗口的后台输入，未请求前台控制'),{code:'BACKGROUND_UNAVAILABLE'})
      }
    }
    let scene
    async function observe(tab){
      check()
      if(other)await tab.bringToFront()
      for(let i=0;i<25;i++){
        const view=await inspect(tab)
        if(view&&(view.text.trim()||view.items.length)){
          if(scope.canvas){
            const state=await scene.observe()
            for(const item of state.items.filter(i=>i.kind==='click')){
              const candidate=view.items.find(e=>e.label===item.label)
              if(!candidate)throw Error('原生控件树缺少绘图工具')
              item.key=candidate.key
            }
            return state
          }
          if(scope.editable){
            const fill=view.items.filter(i=>i.kind==='fill')
            if(fill.length===1){
              const field=fieldFor(tab)
              if(await field.count()!==1)throw Error('输入目标不唯一')
              fill[0].value=await field.inputValue()
              view.items=fill
            }
          }
          const {text,items}=view
          return {text,items,version:JSON.stringify([text,items.map(i=>[i.label,i.value])])}
        }
        await delay(300,null,{signal})
      }
      throw Error('独立窗口未暴露可读文档')
    }
    async function click(item,abort){
      if(!item.key||!await identify(page))throw Error('目标已变化')
      abort.throwIfAborted()
      const result=await driver.click(c.ClickInput.new({target:target(),session,
        position:c.ClickPosition.Element.new({elementToken:item.key}),deliveryMode:c.InputDeliveryMode.Background}),{signal:abort})
      if(result.isError)throw Error('原生控件拒绝点击')
    }
    async function drag([x,y,X,Y],abort){
      const view=await inspect(page,true)
      const box=view?.bounds
      if(!box||box.w<1050||box.h<620||box.x<0||box.y<0)throw Error('无法确认原生文档边界')
      const sx=box.w/1280,sy=box.h/720
      if(Math.abs(sx-sy)>0.02||box.x>120||box.y>300)throw Error('原生窗口坐标无法对齐')
      const px=n=>Math.round(box.x+n*sx),py=n=>Math.round(box.y+n*sy)
      abort.throwIfAborted()
      const result=await driver.drag(c.DragInput.new({session,target:target(),fromX:px(x),fromY:py(y),
        toX:px(X),toY:py(Y),durationMs:400n,steps:12n}),{signal:abort})
      checkDelivery(result)
      if(result.isError)throw Error('原生驱动拒绝拖动 '+result.errorCode)
    }
    try{
      await driver.startSession(c.StartSessionInput.new({session}))
      if(scope.canvas)scene=await drawing(page,check,close,{click,drag})
      return {close,observe:()=>observe(page),
        ...(other?{other:{observe:()=>observe(other),close:async()=>{}}}:{}),
        async act(item,text,abort){
          if(scene)return scene.act(item,text,abort)
          if(item.value)throw Error('表单已有内容')
          await click(item,abort)
          if(item.kind==='fill'){
            await delay(200,null,{signal:abort})
            const field=fieldFor(page)
            if(!await identify(page)||await field.count()!==1||!await field.evaluate(el=>el===document.activeElement&&!el.value))
              throw Error('目标控件未获得焦点')
            abort.throwIfAborted()
            const result=await driver.typeText(c.TypeTextInput.new({target:target(),session,text}),{signal:abort})
            await delay(350,null,{signal:abort})
            if(await field.inputValue()==='')checkDelivery(result)
            if(result.isError||await field.inputValue()!==text)throw Error('原生键入未核实')
          }else await delay(2300,null,{signal:abort})
        }}
    }catch(e){await close().catch(()=>{});throw e}
  })
}
