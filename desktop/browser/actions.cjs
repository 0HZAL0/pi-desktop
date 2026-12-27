const {randomUUID,createHash}=require('node:crypto')
const {sleep,clean}=require('./page.cjs')

function address(value){
  const u=new URL(value)
  if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error('仅支持不含凭据的 HTTP(S) 地址')
  return u.href
}
function safe(value){try{return new URL(value).origin}catch{return ''}}
async function load(t,url){
  const wc=t.view.webContents
  t.guard()
  let timer
  try{
    await Promise.race([wc.loadURL(url),new Promise((_,reject)=>{
      timer=setTimeout(()=>{
        reject(Error('导航超时，请先检查页面'))
        if(!wc.isDestroyed())wc.stop()
      },20000)
    })])
  }finally{clearTimeout(timer)}
}
async function ready(t,text){
  for(let i=0;i<60;i++){
    t.guard()
    if(t.dialog)return
    if(!t.view.webContents.isLoadingMainFrame()){
      const r=await t.eval('read',{text})
      if(r.ready!=='loading'&&(!text||r.found))return
    }
    await sleep(160)
  }
  throw Error('页面尚未就绪，请检查当前状态')
}
async function observe(t,a={}){
  if(t.dialog)return {dialog:t.dialog}
  const prefix=t.prefix||randomUUID(),epoch=t.epoch
  const state=await t.eval('observe',{prefix,query:a.text})
  t.guard()
  if(epoch!==t.epoch)throw Error('页面已更新，请重新观察')
  t.prefix=prefix
  t.frame=null
  t.uncertain=false
  if(state.text)state.text=clean(state.text)
  if(state.title)state.title=clean(state.title)
  for(const e of state.elements||[]){
    e.label=clean(e.label)
    if(e.context)e.context=clean(e.context)
    if(e.options)e.options=e.options.map(clean)
  }
  if(t.failedFields?.size){
    const failures=[...t.failedFields].filter(ref=>state.elements.some(e=>e.ref===ref))
    if(failures.length)state.failedInputs=failures
  }
  const previous=t.previous
  t.previous=new Map((state.elements||[]).map(e=>[e.ref,JSON.stringify(e)]))
  if(a.delta&&previous){
    state.removed=[...previous.keys()].filter(k=>!t.previous.has(k))
    state.elements=state.elements.filter(e=>t.previous.get(e.ref)!==previous.get(e.ref))
    if(t.lastText===state.text)delete state.text
  }
  if(state.text)t.lastText=state.text
  const current=t.view.webContents.getURL()
  const location=require('./state.cjs').locator(current)
  return {...state,networkSeq:t.seq||0,origin:safe(current),path:location?clean(new URL(location).pathname).slice(0,320):undefined,tab:t.id}
}
async function shot(t,a={}){
  const size=await t.eval('view'),epoch=t.epoch
  t.guard()
  const before=await t.eval('capture')
  let clip
  if(a.full){
    const {cssContentSize:s}=await t.command('Page.getLayoutMetrics')
    clip={x:0,y:0,width:s.width,height:s.height,scale:1}
  }else if(a.width)clip={x:size.scrollX+(a.x||0),y:size.scrollY+(a.y||0),width:a.width,height:a.height,scale:1}
  if(clip&&!(clip.width>0&&clip.height>0&&clip.width*clip.height<=16000000))throw Error('请缩小截图区域')
  let {data}=await t.command('Page.captureScreenshot',{format:'png',captureBeyondViewport:!!clip,clip})
  if(data.length>8000000||epoch!==t.epoch)throw Error('画面过大或页面已变化')
  const after=await t.eval('capture')
  if(JSON.stringify(before)!==JSON.stringify(after))throw Error('敏感区域已变化，请重新观察')
  if(after.masks?.length){
    if(clip)throw Error('存在受保护区域，仅支持脱敏视口截图')
    const img=require('electron').nativeImage.createFromBuffer(Buffer.from(data,'base64'))
    data=require('./surface.cjs').mask(img,after).toPNG().toString('base64')
  }
  const [width,height]=[16,20].map(i=>Buffer.from(data.slice(0,32),'base64').readUInt32BE(i))
  const hash=require('node:crypto').createHash('sha256').update(data).digest('hex')
  const unchanged=t.hash===hash
  t.hash=hash
  if(clip)return {image:a.delta&&unchanged?undefined:data,unchanged,width,height}
  t.frame={ref:randomUUID(),width,height,size,at:Date.now()}
  // A read-only capture does not replace the isolated world's DOM map.
  // Navigation and emulation invalidate it separately. Element actions still
  // revalidate identity, visibility and coverage before dispatch.
  const diff=require('./surface.cjs').delta(t,data,width,height,a.delta)
  return {image:a.delta&&unchanged||diff?.unchanged?undefined:data,unchanged,ref:t.frame.ref,width,height,...diff}
}
async function point(t,a,x,y){
  const f=t.frame
  if(!f||a.ref!==f.ref||Date.now()-f.at>30000||!(x>=0&&x<f.width&&y>=0&&y<f.height)||
    JSON.stringify(await t.eval('view'))!==JSON.stringify(f.size))throw Error('画面已过期，请重新截图')
  return {x:x*f.size.width/f.width,y:y*f.size.height/f.height,point:true}
}
function dispatched(t){
  t.guard()
  t.uncertain=true
  if(t.checkpoint)t.checkpoint.changed=true
}
async function settle(t){
  const end=Date.now()+1500
  let since=Date.now(),last
  await ready(t)
  while(Date.now()<end&&!t.dialog){
    t.guard()
    if(t.view.webContents.isLoadingMainFrame()){await ready(t);break}
    const view=await t.eval('view')
    const key=[t.epoch,view.revision,view.scrollX,view.scrollY].join(':')
    if(last!==key||t.inflight?.()){since=Date.now();last=key}
    if(Date.now()-since>=300)break
    await sleep(100)
  }
}
// The job checkpoint stores hashes only. A fresh ref, different wait parameters
// or a reload must not turn the last confirmed action into a new submission.
function guardClick(t,target){
  const job=t.job
  const url=new URL(t.view.webContents.getURL())
  url.hash=''
  const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
  const scope=[url.href,t.child?.origin,target.state,target.point,target.paging?t.lastText:null]
  const node=hash([scope,target.token])
  const control=hash([scope,target.path,target.label])
  if(job.last?.node===node||job.last?.control===control)
    throw Error('该控件已点击，请读取现有结果或等待，禁止重复提交')
  Object.assign(job.pending,{node,control})
}
async function mouse(t,a,emit){
  const start=a.ref===t.frame?.ref?await point(t,a,a.x,a.y):{ref:a.ref}
  const pos=await t.eval('locate',start)
  const end=a.action==='drag'?await t.eval('locate',await point(t,a,a.x2,a.y2)):null
  const size=await t.eval('view'),epoch=t.epoch
  const check=()=>{
    t.guard()
    if(epoch!==t.epoch)throw Error('目标页面变化')
  }
  if(pos.rect&&!t.child){
    const {x,y,width,height}=pos.rect
    t.target={x:x/size.width,y:y/size.height,width:width/size.width,height:height/size.height}
  }
  const right=a.action==='right_click',click=a.action==='click'||a.action==='double_click'
  let count=1
  let popupBefore
  const send=async(type,p,down)=>{
    const point=t.child?await t.translate(p):{x:p.x,y:p.y}
    if(type==='mousePressed'){
      check()
      if(count===1){
        popupBefore=t.popupSeq||0
        t.beforeSeq=t.seq||0
        t.beforeTime=Date.now()
        t.beforeDownload=t.downloadSeq||0
      }
    }
    const ack=t.command('Input.dispatchMouseEvent',{type,...point,
      button:type==='mouseMoved'&&!down?'none':right?'right':'left',buttons:down?(right?2:1):0,clickCount:type==='mouseMoved'?0:count},click)
    if(click&&type==='mouseReleased'&&p===pos)t.receipt.clicks=count
    if(t.dialog&&type==='mouseReleased'){void ack.catch(()=>{});return}
    return ack
  }
  async function move(from,to,down){
    const steps=down?8:3
    for(let i=1;i<=steps;i++){
      check()
      const x=from.x+(to.x-from.x)*i/steps,y=from.y+(to.y-from.y)*i/steps
      t.cursor={x:x/size.width,y:y/size.height,down}
      emit()
      await send('mouseMoved',{x,y},down)
      await sleep(18)
    }
  }
  await move({x:(t.cursor?.x??.5)*size.width,y:(t.cursor?.y??.5)*size.height},pos,false)
  if(start.point)await point(t,a,a.x,a.y)
  const final=await t.eval('locate',start)
  check()
  if(Math.hypot(final.x-pos.x,final.y-pos.y)>2)throw Error('目标移动，请重新观察')
  if(a.action==='hover')return
  if(click){
    t.receipt={id:randomUUID(),event:a.action==='double_click'?'dblclick':'click',clicks:0}
    const track=!!t.job?.pending
    const target=await t.eval('armClick',{...start,...t.receipt,track})
    check()
    if(track)guardClick(t,target)
  }
  dispatched(t)
  if(a.action==='double_click'){
    await send('mousePressed',pos,true)
    if(t.dialog)return popupBefore
    check()
    await send('mouseReleased',pos,false)
    await sleep(50)
    if(t.dialog)return popupBefore
    check()
    const next=await t.eval('locate',start)
    check()
    if(t.dialog)return popupBefore
    if(Math.hypot(next.x-pos.x,next.y-pos.y)>2)throw Error('目标移动')
    count=2
  }
  t.cursor.down=true
  emit()
  let last=pos
  try{
    await send('mousePressed',pos,true)
    if(end){await move(pos,end,true);last=end}
    await sleep(75)
  }finally{
    if(t.cursor)t.cursor.down=false
    if(epoch===t.epoch)await send('mouseReleased',t.cancelled()||end&&last!==end?{x:-1,y:-1}:last,false)
    emit()
  }
  return popupBefore
}
async function perform(t,a,emit){
  const wc=t.view.webContents,action=a.action
  if(t.surface){
    if(['frame','frames'].includes(action))await t.connect()
    const r=await t.surface(a)
    if(r)return r
  }
  if(action==='history')return {records:t.records.map(({snapshot,...r},index)=>({...r,index}))}
  if(action==='replay'){
    const r=t.records[a.index]
    if(!r)throw Error('记录不存在')
    return {readOnly:true,...r}
  }
  if(action==='diagnostics')return {errors:t.errors.slice(-20),checkpoint:t.checkpoint}
  if(['navigate','reload','recover'].includes(action)&&t.uncertain)throw Error('上次派发结果不明，请接管核实')
  await t.connect()
  t.guard()
  if(['open','navigate','reload','recover'].includes(action)){
    const url=address(action==='recover'?t.restore:action==='reload'?wc.getURL():a.url)
    if(action==='recover'&&(!t.checkpoint||t.checkpoint.changed))throw Error('无可安全恢复的只读检查点')
    if(action==='reload'||action==='recover')t.errors=[]
    t.uncertain=true
    // Explicit GET only. Never resubmit a previous form via reload().
    try{await load(t,url)}
    catch(e){
      if(t.job?.permission){t.uncertain=false;throw e}
      if(!/ERR_(NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|CONNECTION_REFUSED)/.test(e.message))throw e
      // Only failures before a connection was made can be retried safely.
      await sleep(500)
      try{await load(t,url)}catch(error){
        if(/ERR_(NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|CONNECTION_REFUSED)/.test(error.message))t.uncertain=false
        throw error
      }
    }
    await ready(t)
    t.restore=wc.getURL()
    t.checkpoint={origin:safe(t.restore),changed:false}
    return observe(t)
  }
  if(action==='extract'){
    const offset=a.index??0
    if(!Number.isSafeInteger(offset)||offset<0)throw Error('正文偏移无效')
    const r=await t.eval('extract')
    // Redact before slicing so a URL or secret cannot straddle two replies.
    const body=clean(r.text)
    if(offset>body.length||/[\uDC00-\uDFFF]/.test(body[offset]||''))throw Error('正文偏移已失效，请重新读取')
    let end=Math.min(offset+3000,body.length)
    if(end<body.length&&/[\uD800-\uDBFF]/.test(body[end-1]))end--
    return {origin:safe(wc.getURL()),title:clean(r.title),text:body.slice(offset,end),offset,
      next:end<body.length?end:undefined,truncated:r.truncated||end<body.length}
  }
  if(action==='observe')return observe(t,a)
  if(action==='wait')return waited(t,a)
  if(action==='screenshot')return shot(t,a)
  if(t.dev){const result=await t.dev(a);if(result)return result}
  if(t.extra){
    const result=await t.extra(a)
    if(result)return result
  }
  if(action==='viewport'){
    await t.eval('check')
    t.guard()
    const {width,height,mobile=false}=a
    if(width!==0&&!(width>=240&&width<=2400&&height>=240&&height<=2400))throw Error('宽高需为 240–2400')
    await t.command(width?'Emulation.setDeviceMetricsOverride':'Emulation.clearDeviceMetricsOverride',
      width?{width,height,mobile,deviceScaleFactor:1}:{})
    t.prefix=t.frame=t.note=null
    return shot(t)
  }
  if(action==='accessibility'){
    const {masks,hasPrivate}=await t.eval('capture')
    if(hasPrivate||masks.length)throw Error('存在受保护区域，请使用 DOM 观察')
    t.guard()
    const {nodes}=await t.command('Accessibility.getFullAXTree')
    return {tree:nodes.filter(n=>!n.ignored&&n.name?.value).slice(0,160).map(n=>[n.role.value,clean(n.name.value).slice(0,120)])}
  }
  if(action==='annotate'){
    const p=await point(t,a,a.x,a.y),q=await point(t,a,a.x2,a.y2),s=t.frame.size
    t.note={x:Math.min(p.x,q.x)/s.width,y:Math.min(p.y,q.y)/s.height,w:Math.abs(p.x-q.x)/s.width,h:Math.abs(p.y-q.y)/s.height,label:clean(a.text).slice(0,80)}
    return t.note
  }
  if(action==='scroll'){
    if(t.uncertain)throw Error('请先核实上次操作结果')
    const scroll=await t.eval('scroll',{ref:a.ref,x:a.x,y:a.y??600})
    await sleep(120)
    const result=await observe(t)
    if(scroll.local)result.containerScroll=scroll
    return result
  }
  if(!a.ref||!(t.prefix&&a.ref.startsWith(t.prefix+'-')||t.frame?.ref===a.ref))throw Object.assign(Error('请用最新观察结果中的引用'),{beforeDispatch:!t.uncertain})
  if(action==='inspect')return t.eval('inspect',{ref:a.ref})
  if(t.uncertain)throw Error('先观察上次操作结果，禁止重复提交')
  const clickDocument=t.documentVersion
  let verification,popupBefore
  const field=action==='fill'||action==='select'
  try{
    if(action==='check'){
      if((await t.eval('checkState',a)).checked!==(a.checked!==false))await mouse(t,a,emit)
    }else if(['focus','highlight','reveal'].includes(action))verification=await t.eval(action,a)
    else if(['key','type'].includes(action))await require('./interactions.cjs').keyboard(t,a,()=>dispatched(t))
    else if(['click','drag','hover','double_click','right_click'].includes(action))popupBefore=await mouse(t,a,emit)
    else if(field&&typeof a.text==='string'){
      const input={ref:a.ref,text:a.text}
      await t.eval(action,{...input,validate:true})
      dispatched(t)
      await t.eval(action,input)
    }else throw Error('缺少有效操作参数')
  }catch(e){
    if(!t.uncertain)e.beforeDispatch=true
    throw e
  }
  if(verification?.text)verification.text=clean(verification.text)
  t.frame=null
  if(action==='click'&&a.until)return waited(t,a,popupBefore,clickDocument)
  await settle(t)
  if(t.dialog&&['click','double_click'].includes(action))return {dialog:t.dialog,waiting:true,dispatched:true,clicks:t.receipt.clicks}
  if(!t.dialog){
    if(action==='click'||action==='double_click')verification=await clickEvidence(t,clickDocument)
    if(field){
      verification=await t.eval('verifyValue',{ref:a.ref,text:a.text})
      if(verification.matched)t.failedFields?.delete(a.ref)
      else (t.failedFields??=new Set()).add(a.ref)
    }
    if(action==='check')verification={kind:'checked',matched:(await t.eval('checkState',a)).checked===(a.checked!==false)}
  }
  return observedResult(t,{},verification)
}
async function clickEvidence(t,clickDocument){
  if(clickDocument!==t.documentVersion)return {kind:'navigation',documentChanged:true}
  const receipt=await t.eval('clickReceipt',t.receipt)
  if(receipt.received===true)return receipt
  return {...receipt,received:false,warning:'未取得原控件的点击回执，先核实页面变化，禁止重复提交'}
}
async function observedResult(t,options,verification){
  const current=await observe(t,options)
  if(verification?.received===false){
    t.uncertain=true
    return {...current,verification,dispatched:true,uncertain:true}
  }
  return {...current,verification}
}
async function waited(t,a,popupBefore,clickDocument){
  const result=await (a.until?require('./interactions.cjs').wait(t,a,popupBefore):ready(t,a.text))
  if(result?.dialog||t.dialog)return {dialog:result?.dialog||t.dialog,waiting:true,dispatched:a.action==='click'}
  const download=a.until==='download'
  const verification=download?{kind:'download',matched:result.status==='已保存'}:{kind:'wait',condition:a.until,matched:true}
  if(a.action==='click'){
    const {kind,...evidence}=await clickEvidence(t,clickDocument)
    Object.assign(verification,evidence)
    if(evidence.received===false)verification.matched=false
  }
  const state=await observedResult(t,a,verification)
  return download?{...state,download:result}:state
}
module.exports={perform,address,safe,load,shot,mouse}
