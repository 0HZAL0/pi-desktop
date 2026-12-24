import {chromium} from 'playwright-core'
import {createHash} from 'node:crypto'
import {mapWord,viewport} from './viewport.mjs'
import {firstDocument} from './navigation.mjs'
import {documentGate} from './load-guard.mjs'

// The host supplies the exact page, never a model-provided URL. Other documents require a new grant.
export async function openPage({url,editable=false,channel='msedge',headless=true,perception,frameUrl,reveal,canvas,second,challenge,profileRoot,wide,editShape,baseline,custom},signal,driverFixture,pointer){
  const allowed=new URL(url)
  if(allowed.protocol!=='https:'||allowed.username||allowed.password)throw Error('只允许无凭据 HTTPS 页面')
  signal.throwIfAborted()
  if(profileRoot&&(driverFixture||editable||perception||canvas||second||frameUrl))
    throw Error('专用浏览器仅允许读取指定网页正文')
  const persistent=profileRoot?await (await import('./profile.mjs')).openProfile(profileRoot,signal):null
  const launch={channel,headless,env:Object.fromEntries(
    ['SystemRoot','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)']
      .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))}
  const visible=pointer&&(editable||canvas)&&!persistent&&!driverFixture
  if(visible)Object.assign(launch,{headless:false,args:['--force-renderer-accessibility','--window-size=1320,870']})
  const server=driverFixture?await chromium.launchServer({...launch,host:'127.0.0.1',headless:false,
    args:['--force-renderer-accessibility','--window-size=1320,870']}):null
  const browser=persistent||(server?await chromium.connect(server.wsEndpoint()).catch(async e=>{await server.close();throw e}):
    await chromium.launch(launch))
  let cursor
  const close=async()=>{
    const active=cursor
    cursor=undefined
    await active?.close().catch(()=>{})
    await browser.close().catch(()=>{})
    await server?.close().catch(()=>{})
  }
  signal.addEventListener('abort',close,{once:true})
  try{
    signal.throwIfAborted()
    const context=persistent||await browser.newContext({acceptDownloads:false,serviceWorkers:'block',locale:canvas?'en-US':'zh-CN',
      ...(wide?{viewport:wide==='laptop'?{width:1366,height:768}:{width:1440,height:900}}:{})})
    if(persistent&&(context.pages().length!==1||context.pages()[0].url()!=='about:blank'))
      throw Error('专用浏览器有其他标签，请手动关闭后重试')
    const page=persistent?context.pages()[0]:await context.newPage()
    const other=second?await context.newPage():null
    if(other&&(new URL(second).protocol!=='https:'||editable||canvas||perception))throw Error('第二标签只允许 HTTPS 只读模式')
    page.setDefaultTimeout(4500)
    let changed=false,opened=false
    context.on('page',other=>{changed=true;other.close().catch(()=>{})})
    for(const tab of context.pages())tab.on('dialog',dialog=>{changed=true;dialog.dismiss().catch(()=>{})})
    const gate=documentGate()
    await context.route('**/*',route=>{
      const req=route.request()
      if(!['GET','HEAD'].includes(req.method()))return route.abort()
      if(req.isNavigationRequest()&&req.url()!==allowed.href&&req.url()!==frameUrl&&req.url()!==second)return route.abort()
      if(!gate.allow(req))return route.abort()
      return route.continue()
    })
    page.on('framenavigated',frame=>{if(opened&&frame===page.mainFrame())changed=true})
    const load=(tab,destination)=>firstDocument({url:destination,signal,
      canRetry:!baseline&&!custom&&!persistent&&!driverFixture&&!editable&&!canvas&&!perception,
      withinScope:()=>!changed&&!opened&&!tab.isClosed()&&
        (tab===page||!page.isClosed()&&page.url()===allowed.href)&&
        ['about:blank','chrome-error://chromewebdata/',destination].includes(tab.url()),
      go:()=>gate.load(tab,destination)})
    const response=await load(page,allowed.href)
    if(!response?.ok())throw Error('网页请求失败 '+response?.status())
    if(other){
      const result=await load(other,second)
      if(!result?.ok()||other.url()!==second)throw Error('第二标签打开失败')
      other.on('framenavigated',f=>{if(f===other.mainFrame())changed=true})
    }
    if(frameUrl&&!page.frame({url:frameUrl}))await page.waitForEvent('framenavigated',{predicate:f=>f.url()===frameUrl,timeout:9000})
    const frame=frameUrl?page.frame({url:frameUrl}):page.mainFrame()
    if(!frame)throw Error('找不到获准的内嵌页面')
    await frame.waitForLoadState('domcontentloaded')
    opened=true
    const check=()=>{
      signal.throwIfAborted()
      if(changed||page.isClosed()||page.url()!==allowed.href||frame.isDetached()||other&&(other.isClosed()||other.url()!==second)||
        frame.url()!==(frameUrl||allowed.href))throw Error('页面已变化，请重新授权')
    }
    if(challenge&&perception==='image'&&url==='https://www.selenium.dev/selenium/web/web-form.html'&&/^\d{6}$/.test(challenge)){
      check()
      await page.getByRole('textbox',{name:'Text input',exact:true}).fill(challenge)
    }
    if(driverFixture)return await driverFixture({page,other,check,close,pid:server.process().pid})
    if(visible){
      const {pagePointer}=await import('./pointer.mjs')
      cursor=await pagePointer(browser,page,signal,pointer).catch(()=>undefined)
      check()
    }
    if(editShape&&canvas&&url==='https://excalidraw.com/')
      return await (await import('./shape-edit.mjs')).editShape(page,check,close,signal,cursor)
    if(canvas&&url==='https://excalidraw.com/')return await (await import('./canvas.mjs')).drawing(page,check,close,undefined,cursor)
    if(perception){
      await page.waitForLoadState('load',{timeout:9000})
      await page.evaluate(async()=>{
        await document.fonts.ready
        await Promise.allSettled(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getTiming().iterations))
          .map(a=>Promise.race([a.finished,new Promise(resolve=>setTimeout(resolve,900))])))
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))
      })
      check()
    }
    const capture=viewport(async()=>{
      check()
      if(await frame.locator('input[type=password]:visible:not(:placeholder-shown)').count()&&
        await frame.locator('input[type=password]').evaluateAll(fields=>fields.some(f=>f.value)))
        throw Error('页面含有密码内容，拒绝截图')
      const image=await page.screenshot({type:'png',scale:'css',animations:'disabled',timeout:5000})
      check()
      return image
    })
    return {close,
      ...(other?{other:{close:async()=>{},async observe(){
        check()
        await other.bringToFront()
        const text=(await other.locator('body').innerText()).trim().slice(0,3200)
        check()
        return {text,version:text,items:[]}
      }}}:{}),
      ...(perception==='image'?{image:async(abort,text)=>({...await capture(abort,text),text:'已授权网页视口，区域单位为 CSS 像素'})}:{}),
      ...(perception==='ocr'?{ocr:async(abort,text)=>{
        const {default:ocr}=await import('../../desktop/attachment-ocr.cjs')
        const {image,region,remaining}=await capture(abort,text)
        const words=await ocr.words(image,abort)
        return {text:'本机 OCR 文字和边界，视口 CSS 像素',region,remaining,words:words.slice(0,120).map(w=>mapWord(w,region))}
      }}:{}),
      async observe(){
      check()
      if(other)await page.bringToFront()
      const main=frame.locator('main:visible')
      const body=await main.count()===1?main:frame.locator('body')
      if(persistent&&await frame.locator('input[type=password]:visible,[autocomplete=one-time-code]:visible').count())
        throw Error('检测到登录页，请在专用浏览器自行登录后重试')
      const text=(await body.innerText()).trim().slice(0,3200)
      const items=[]
      if(editable){
        if(await frame.locator('dialog[open]:visible,[aria-modal="true"]:visible').count())
          throw Error('有弹窗遮挡，请重新观察')
        // Two controls can have identical accessibility names and values after a redraw.
        // Compare DOM identity inside this document without exposing a selector to Pi.
        const bind=handle=>({handle,matches:next=>handle.evaluate((node,other)=>
          node===other&&node.isConnected,next.handle).catch(()=>false)})
        const fields=frame.locator('input:not([type]):visible,input[type=text]:visible,input[type=search]:visible,textarea:visible')
        for(const el of (await fields.all()).slice(0,15)){
          if(!await el.isEditable())continue
          const handle=await el.elementHandle()
          if(!handle)continue
          const label=await el.ariaSnapshot()
          items.push({kind:'fill',label,value:await handle.inputValue(),...bind(handle),lowRisk:true})
        }
        if(reveal&&!items.length){
          const button=frame.getByRole('button',{name:reveal,exact:true})
          if(await button.count()===1)items.push({kind:'click',label:reveal,...bind(await button.elementHandle()),lowRisk:true})
        }
      }
      check()
      const version=createHash('sha256').update(JSON.stringify([text,items.map(i=>[i.label,i.value])])).digest('hex')
      return {version,text,items}
    },async act(item,text,abort){
      check()
      abort.throwIfAborted()
      if(editable&&reveal&&item.kind==='click'&&item.label===reveal){
        await cursor?.control(item.handle,'click',abort)
        check()
        abort.throwIfAborted()
        await item.handle.click()
        await frame.locator('input[type=text]:visible,input:not([type]):visible').first().waitFor({state:'visible'})
        check()
        return
      }
      if(!editable||item.kind!=='fill')throw Error('仅允许操作获准的空白字段')
      const {handle}=item
      if(await handle.inputValue())throw Error('字段已有内容')
      if(cursor){
        await cursor.control(handle,'fill',abort)
        if(await handle.inputValue())throw Error('字段已有内容')
      }
      check()
      abort.throwIfAborted()
      await handle.fill(text)
      check()
      if(await handle.inputValue()!==text)throw Error('字段回读不一致')
    }}
  }catch(e){await close();throw e}
}
