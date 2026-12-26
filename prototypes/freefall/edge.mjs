// Private scratch browser. There is no API for attaching to a user's browser.
import {spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import supervise from '../../desktop/desktop-agent/process-group.cjs'
import {environment} from './runtime.mjs'
import {createHash} from 'node:crypto'
import {canvas} from './canvas.mjs'
import {release as latestVersion} from './release.mjs'

const selenium='https://www.selenium.dev/selenium/web/'
const form=selenium+'web-form.html',dynamic=selenium+'dynamic.html',drawing='https://excalidraw.com/'
const release='https://github.com/0HZAL0/pi-desktop/releases'
const urls=new Set([release,form,dynamic,drawing,selenium+'iframes.html','https://books.toscrape.com/','https://playwright.dev/docs/intro'])
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
export function dragPoints(text){
  if(typeof text==='string')text=text.trim().replace(/ *[,，] */g,',')
  if(!/^\d{3,4},\d{3},\d{3,4},\d{3}$/.test(text))throw Error('需要四个整数')
  const [x,y,X,Y]=text.split(',').map(Number)
  if(Math.min(x,X)<470||Math.max(x,X)>1029||Math.min(y,Y)<210||Math.max(y,Y)>579||
     Math.max(Math.abs(X-x),Math.abs(Y-y))<50)throw Error('超出临时画布授权范围')
  return [x,y,X,Y]
}
async function transport(ws,signal,stop){
  const s=new WebSocket(ws)
  let seq=0,closed=false,invalid=false
  const pending=new Map()
  function cancel(){
    for(const job of pending.values())job.reject(Error('浏览器已断开'))
    pending.clear()
    if(!closed)stop(Error('浏览器已断开'))
  }
  s.onclose=cancel
  s.onerror=cancel
  await new Promise((resolve,reject)=>{
    s.onopen=resolve
    s.addEventListener('error',()=>reject(Error('浏览器连接失败')),{once:true})
    signal.addEventListener('abort',()=>{s.close();reject(signal.reason)},{once:true})
  })
  function send(method,params={},sessionId){
    signal.throwIfAborted()
    if(invalid)throw Error('浏览器安全状态已变化')
    const id=++seq
    return new Promise((resolve,reject)=>{
      pending.set(id,{resolve,reject})
      s.send(JSON.stringify({method,params,sessionId,id}))
    })
  }
  const pages=new Map()
  s.onmessage=({data})=>{
    const {id,method,params:p,sessionId:sid,error,result}=JSON.parse(data)
    if(id){
      const job=pending.get(id)
      pending.delete(id)
      if(error)job?.reject(Error('浏览器调用失败 '+error.code))
      else job?.resolve(result)
      return
    }
    if(signal.aborted||closed||invalid)return
    const scope=pages.get(sid)
    if(!scope)return
    if(method==='Fetch.requestPaused'){
      const {requestId,request,resourceType}=p
      const ok=['GET','HEAD'].includes(request.method)&&(resourceType!=='Document'||scope.allowed.includes(request.url))
      send(ok?'Fetch.continueRequest':'Fetch.failRequest',ok?{requestId}:{requestId,errorReason:'BlockedByClient'},sid).catch(cancel)
    }else if(method==='Page.windowOpen'||method==='Page.javascriptDialogOpening'||
       method==='Page.frameNavigated'&&scope.loaded&&!p.frame.parentId){
      invalid=true
      stop(Error('浏览器窗口或文档已变化'))
    }
  }
  return {send,pages,close(){closed=true;s.close();cancel()}}
}
async function attach(cdp,url,frameUrl,signal){
  const {targetId}=await cdp.send('Target.createTarget',{url:'about:blank'})
  const {sessionId}=await cdp.send('Target.attachToTarget',{targetId,flatten:true})
  const scope={allowed:[url,frameUrl],loaded:false}
  cdp.pages.set(sessionId,scope)
  const call=(method,params)=>cdp.send(method,params,sessionId)
  const evaluate=async expression=>{
    const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
    if(r.exceptionDetails)throw Error('页面状态不符')
    return r.result.value
  }
  await call('Page.enable')
  await call('Fetch.enable',{patterns:[{urlPattern:'*'}]})
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:1,mobile:false})
  for(let n=0;;n++){
    const r=await call('Page.navigate',{url})
    if(!r.errorText)break
    if(n>=3||!/CONNECTION_CLOSED|CONNECTION_RESET|TIMED_OUT|NETWORK_CHANGED/.test(r.errorText))throw Error('网页未加载 '+r.errorText)
    await wait(450*2**n,null,{signal})
  }
  const active=frameUrl?'document.querySelector("iframe")?.contentDocument':'document'
  for(let n=0;n<100;n++){
    const ready=await evaluate('location.href==='+JSON.stringify(url)+'&&document.readyState!=="loading"&&!!document.body&&'+
        (frameUrl?'('+active+')?.URL==='+JSON.stringify(frameUrl)+'&&('+active+').readyState!=="loading"':
        url===drawing?'!!document.querySelector("canvas.interactive")':'true')).catch(()=>false)
    if(ready){scope.loaded=true;break}
    await wait(150,null,{signal})
  }
  if(!scope.loaded)throw Error('等待授权页面超时')
  const guard=async()=>{
    if(!await evaluate('location.href==='+JSON.stringify(url)+'&&!document.querySelector("dialog[open]")'))
      throw Error('页面或弹窗已变化')
  }
  if(url===drawing)return canvas({evaluate,guard,call,signal})
  // Discover controls by their visible role and label. Re-resolve the same
  // unambiguous control and check visibility in the action's browser turn.
  const snapshot=(action=null)=>evaluate('('+function(doc,mode,action){
    if(!doc||!doc.body)return null
    const main=doc.querySelector('main')||doc.body
    let text=main.innerText.trim().slice(0,3200)
    if(mode==='release'){
      const article=Array.from(doc.querySelectorAll('section')).reverse().find(e=>
        /^Pi Desktop v\d+\.\d+\.\d+[^\n]*?\s+(?:Latest|最新)\s*$/m.test(e.innerText))
      const tag=article?.querySelector('a[href*="/releases/tag/"]')?.href
      return {text:article?.innerText.trim().slice(0,3200),tag,items:[]}
    }
    // Catalogue cards often shorten the visible title. Preserve the link's accessible title.
    if(mode==='catalog'){
      const cards=[...main.querySelectorAll('article.product_pod')]
      if(cards.length)text=cards.map(card=>{
        const link=card.querySelector('h3 a')
        return [link?.title||link?.innerText,card.querySelector('.price_color')?.innerText].join('\n')
      }).join('\n').slice(0,3200)
    }
    const items=[]
    if(mode==='form'||mode==='dynamic'){
      const nodes=[...doc.querySelectorAll('input,button')].filter(e=>
        !e.matches(':disabled')&&e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&e.getClientRects().length)
      const fields=nodes.filter(e=>e.type==='text'&&!e.readOnly&&!e.list&&
        (mode==='dynamic'||e.labels?.[0]?.innerText.trim()==='Text input'))
      const buttons=nodes.filter(e=>e.type==='button'&&/\breveal\b/i.test(e.value||e.innerText))
      let el
      if(fields.length===1){
        el=fields[0]
        items.push({kind:'fill',label:el.labels?.[0]?.innerText.trim()||el.ariaLabel||'Text input',value:el.value})
      }else if(!fields.length&&mode==='dynamic'&&buttons.length===1){
        el=buttons[0]
        items.push({kind:'click',label:el.value||el.innerText})
      }
      if(action){
        if(!el||items[0].kind!==action.kind||items[0].label!==action.label)return false
        const box=el.getBoundingClientRect()
        if(doc.elementFromPoint(box.x+box.width/2,box.y+box.height/2)!==el)return false
        if(action.kind==='click'){el.click();return true}
        if(el.value)return false
        el.value=action.value
        el.dispatchEvent(new Event('input',{bubbles:true}))
        el.dispatchEvent(new Event('change',{bubbles:true}))
        return el.value===action.value
      }
    }
    return {text,items}
  }.toString()+')('+active+','+JSON.stringify(url===form?'form':url===dynamic?'dynamic':url===release?'release':url==='https://books.toscrape.com/'?'catalog':'read')+','+JSON.stringify(action)+')')
  let filled=false
  const tag=url===release?(await snapshot())?.tag:null
  if(url===release&&(!tag?.startsWith(release+'/tag/')||!/^v\d+\.\d+\.\d+$/.test(tag.split('/').at(-1))))
    throw Error('发布页缺少版本标识')
  // GitHub replaces include-fragment while loading. Bind to the release tag
  // and use only that tag's published download links.
  const assets=tag?await evaluate('('+async function(tag){
    const url=tag.replace('/releases/tag/','/releases/expanded_assets/')
    const r=await fetch(url,{redirect:'error',credentials:'omit'})
    if(!r.ok)return ''
    const doc=new DOMParser().parseFromString(await r.text(),'text/html')
    const prefix=tag.replace('/releases/tag/','/releases/download/')+'/'
    return [...doc.querySelectorAll('a[href]')].filter(a=>new URL(a.getAttribute('href'),url).href.startsWith(prefix))
      .map(a=>a.textContent.trim()).join('\n').slice(0,800)
  }.toString()+')('+JSON.stringify(tag)+')').catch(()=>''):''
  return {async observe(){
    await guard()
    if(frameUrl&&!await evaluate('('+active+')?.URL==='+JSON.stringify(frameUrl)))throw Error('内嵌页已变化')
    const state=await snapshot()
    if(tag&&state?.tag!==tag)throw Error('发布版本已变化')
    if(!state?.text&&!state?.items?.length)throw Error('页面无正文')
    if(tag&&latestVersion(state.text)!==tag.split('/').at(-1))throw Error('版本与发布标识不一致')
    const text=tag?state.text.split(/\nAssets\s*\n/)[0]+'\nAssets\n'+assets:state.text
    return {text,items:state.items,version:digest([text,state.items])}
  },async act(item,text){
    await guard()
    if(filled||![form,dynamic].includes(url))throw Error('目标不允许写入')
    if(item.kind==='click'&&url===dynamic){
      if(await snapshot({kind:item.kind,label:item.label})!==true)throw Error('展开控件已变化')
      for(let n=0;n<30;n++){
        if((await snapshot()).items[0]?.kind==='fill')return
        await wait(150,null,{signal})
      }
      throw Error('展开超时')
    }
    if(item.kind!=='fill'||text.length>100||/[\x00-\x1f]/.test(text))throw Error('输入未授权')
    filled=true
    if(await snapshot({kind:item.kind,label:item.label,value:text})!==true)throw Error('输入被拒绝')
  }}
}
export async function openEdge(scope,signal,stop){
  if(!urls.has(scope.url)||scope.second&&!urls.has(scope.second)||
    scope.frameUrl&&scope.frameUrl!==selenium+'formPage.html')throw Error('仅允许指定公开页面')
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'pi-ff-edge-'))
  const child=spawn(path.join(environment['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe'),
    ['--user-data-dir='+profile,'--headless=new','--remote-debugging-port=0','--no-first-run','--no-default-browser-check',
      '--disable-sync','--disable-extensions','--disable-background-networking','--lang=en-US','about:blank'],
    {env:environment,windowsHide:true,stdio:'ignore'})
  const done=new Promise(resolve=>child.once('close',resolve))
  child.once('error',()=>stop(Error('Edge 启动失败')))
  supervise(child)
  let cdp,closed=false
  child.once('exit',()=>{if(!closed)stop(Error('Edge 退出'))})
  async function close(){
    closed=true
    cdp?.close()
    if(child.exitCode===null)child.kill()
    await done
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:5})
  }
  try{
    const port=path.join(profile,'DevToolsActivePort')
    for(let i=0;i<80&&!fs.existsSync(port);i++)await wait(125,null,{signal})
    const [n,endpoint]=fs.readFileSync(port,'utf8').trim().split(/\r?\n/)
    if(!/^\d+$/.test(n)||!/^\/devtools\/browser\/[\da-f-]+$/.test(endpoint))throw Error('非本次浏览器')
    cdp=await transport('ws://127.0.0.1:'+n+endpoint,signal,stop)
    const web=await attach(cdp,scope.url,scope.frameUrl,signal)
    const other=scope.second?await attach(cdp,scope.second,null,signal):null
    return {web,other,close}
  }catch(e){await close();throw e}
}
