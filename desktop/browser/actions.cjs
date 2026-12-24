const {randomUUID}=require('node:crypto')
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
      const r=await t.eval('read')
      if(r.ready!=='loading'&&(!text||r.text?.includes(text)))return
    }
    await sleep(160)
  }
  throw Error('页面尚未就绪，请检查当前状态')
}
async function observe(t,a={}){
  if(t.dialog)return {dialog:t.dialog}
  const prefix=t.prefix||randomUUID(),epoch=t.epoch
  const state=await t.eval('observe',{prefix})
  t.guard()
  if(epoch!==t.epoch)throw Error('页面已更新，请重新观察')
  t.prefix=prefix
  t.frame=null
  t.uncertain=false
  if(state.text)state.text=clean(state.text)
  if(state.title)state.title=clean(state.title)
  for(const e of state.elements||[]){
    e.label=clean(e.label)
    if(e.options)e.options=e.options.map(clean)
  }
  const previous=t.previous
  t.previous=new Map((state.elements||[]).map(e=>[e.ref,JSON.stringify(e)]))
  if(a.delta&&previous){
    state.removed=[...previous.keys()].filter(k=>!t.previous.has(k))
    state.elements=state.elements.filter(e=>t.previous.get(e.ref)!==previous.get(e.ref))
    if(t.lastText===state.text)delete state.text
  }
  if(state.text)t.lastText=state.text
  return {...state,networkSeq:t.seq||0,origin:safe(t.view.webContents.getURL()),tab:t.id}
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
  t.prefix=null
  const diff=require('./surface.cjs').delta(t,data,width,height,a.delta)
  return {image:a.delta&&unchanged||diff?.unchanged?undefined:data,unchanged,ref:t.frame.ref,width,height,...diff}
}
async function point(t,a,x,y){
  const f=t.frame
  if(!f||a.ref!==f.ref||Date.now()-f.at>30000||!(x>=0&&x<f.width&&y>=0&&y<f.height)||
    JSON.stringify(await t.eval('view'))!==JSON.stringify(f.size))throw Error('画面已过期，请重新截图')
  return {x:x*f.size.width/f.width,y:y*f.size.height/f.height,point:true}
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
  const right=a.action==='right_click'
  let count=1
  const send=async(type,p,down)=>t.command('Input.dispatchMouseEvent',{type,...(t.child?await t.translate(p):{x:p.x,y:p.y}),
    button:type==='mouseMoved'&&!down?'none':right?'right':'left',buttons:down?(right?2:1):0,clickCount:type==='mouseMoved'?0:count})
  async function move(from,to,down){
    for(let i=1;i<=8;i++){
      check()
      const x=from.x+(to.x-from.x)*i/8,y=from.y+(to.y-from.y)*i/8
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
  if(a.action==='double_click'){
    await send('mousePressed',pos,true);await send('mouseReleased',pos,false)
    await sleep(50)
    const next=await t.eval('locate',start)
    check()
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
    t.cursor.down=false
    if(epoch===t.epoch)await send('mouseReleased',t.cancelled()||end&&last!==end?{x:-1,y:-1}:last,false)
    emit()
  }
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
  if(action==='wait')await (a.until?require('./interactions.cjs').wait(t,a):ready(t,a.text))
  if(action==='observe'||action==='wait')return observe(t,a)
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
    if((await t.eval('capture')).masks.length)throw Error('存在受保护区域，请使用 DOM 观察')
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
    await t.eval('scroll',{ref:a.ref,x:a.x,y:a.y??600})
    await sleep(120)
    return observe(t)
  }
  if(!a.ref||!(t.prefix&&a.ref.startsWith(t.prefix+'-')||t.frame?.ref===a.ref))throw Error('请用最新观察结果中的引用')
  if(action==='inspect')return t.eval('inspect',{ref:a.ref})
  if(t.uncertain)throw Error('先观察上次操作结果，禁止重复提交')
  t.uncertain=true
  if(t.checkpoint)t.checkpoint.changed=true
  let verification
  if(action==='check'){
    const desired=a.checked!==false
    if((await t.eval('checkState',a)).checked!==desired)await mouse(t,a,emit)
    verification={matched:(await t.eval('checkState',a)).checked===desired}
  }else if(['focus','highlight','reveal'].includes(action))verification=await t.eval(action,a)
  else if(['key','type'].includes(action))await require('./interactions.cjs').keyboard(t,a)
  else if(['click','drag','hover','double_click','right_click'].includes(action))await mouse(t,a,emit)
  else if(['fill','select'].includes(action)&&typeof a.text==='string')verification=await t.eval(action,{ref:a.ref,text:a.text})
  else throw Error('缺少有效操作参数')
  if(verification?.text)verification.text=clean(verification.text)
  t.frame=null
  await sleep(220)
  await ready(t)
  return {...await observe(t),verification}
}
module.exports={perform,address,safe,load,shot,mouse}
