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
    if(!t.view.webContents.isLoadingMainFrame()){
      const r=await t.eval('read')
      if(r.ready!=='loading'&&(!text||r.text?.includes(text)))return
    }
    await sleep(160)
  }
  throw Error('页面尚未就绪，请检查当前状态')
}
async function observe(t){
  const prefix=randomUUID(),epoch=t.epoch
  const state=await t.eval('observe',{prefix})
  t.guard()
  if(epoch!==t.epoch)throw Error('页面已更新，请重新观察')
  t.prefix=prefix
  t.frame=null
  t.uncertain=false
  return {...state,origin:safe(t.view.webContents.getURL()),tab:t.id}
}
async function shot(t){
  const size=await t.eval('view'),epoch=t.epoch
  t.guard()
  const {data}=await t.command('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})
  if(data.length>8000000||epoch!==t.epoch)throw Error('画面过大或页面已变化')
  await t.eval('check')
  const [width,height]=[16,20].map(i=>Buffer.from(data.slice(0,32),'base64').readUInt32BE(i))
  t.frame={ref:randomUUID(),width,height,size,at:Date.now()}
  t.prefix=null
  return {image:data,ref:t.frame.ref,width,height}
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
  const send=(type,p,down)=>t.command('Input.dispatchMouseEvent',{type,x:p.x,y:p.y,
    button:type==='mouseMoved'&&!down?'none':'left',buttons:down?1:0,clickCount:type==='mouseMoved'?0:1})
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
      if(!/ERR_(NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|CONNECTION_REFUSED)/.test(e.message))throw e
      // Only failures before a connection was made can be retried safely.
      await sleep(500)
      await load(t,url)
    }
    await ready(t)
    t.restore=wc.getURL()
    t.checkpoint={origin:safe(t.restore),changed:false}
    return observe(t)
  }
  if(action==='wait')await ready(t,a.text)
  if(action==='observe'||action==='wait')return observe(t)
  if(action==='screenshot')return shot(t)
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
    await t.eval('check')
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
    await t.eval('scroll',{y:a.y??600})
    await sleep(120)
    return observe(t)
  }
  if(!a.ref||!(t.prefix&&a.ref.startsWith(t.prefix+'-')||t.frame?.ref===a.ref))throw Error('请用最新观察结果中的引用')
  if(action==='inspect')return t.eval('inspect',{ref:a.ref})
  if(t.uncertain)throw Error('先观察上次操作结果，禁止重复提交')
  t.uncertain=true
  if(t.checkpoint)t.checkpoint.changed=true
  let verification
  if(['click','drag'].includes(action))await mouse(t,a,emit)
  else if(['fill','select'].includes(action)&&typeof a.text==='string')verification=await t.eval(action,{ref:a.ref,text:a.text})
  else throw Error('缺少有效操作参数')
  t.frame=t.prefix=null
  await sleep(220)
  await ready(t)
  return {...await observe(t),verification}
}
module.exports={perform,address,safe,load}
