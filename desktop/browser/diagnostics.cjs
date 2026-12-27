const {randomUUID}=require('node:crypto')
const {safe,shot}=require('./actions.cjs')
const {sleep,clean}=require('./page.cjs')
const {redact}=require('./state.cjs')
const {difference}=require('./surface.cjs')
const kinds=['network','body','performance','trace','profile_cpu','layout_source','responsive','comparison']
const devices={phone:[390,844],tablet:[820,1180],laptop:[1366,768],desktop:[1440,900]}
function locationOf(raw){
  try{
    const u=new URL(raw)
    return {origin:u.origin,path:clean(u.pathname).slice(0,320),query:Object.fromEntries([...u.searchParams].slice(0,20).map(([k,v])=>[k.slice(0,60),/^(page|offset|limit|size)$/.test(k)&&/^\d{1,5}$/.test(v)?v:'***']))}
  }catch{return {}}
}
function stack(s){return s?.callFrames?.slice(0,8).map(f=>({...locationOf(f.url),fn:clean(f.functionName).slice(0,80),line:f.lineNumber+1,column:f.columnNumber+1}))}
function body(raw){
  if(!raw||raw.length>65536)return
  try{
    const json=JSON.parse(raw)
    function sanitize(x,n=0){
      if(n>5)return '…'
      if(Array.isArray(x))return x.slice(0,8).map(v=>sanitize(v,n+1))
      if(x&&typeof x==='object')return Object.fromEntries(Object.entries(x).slice(0,40).map(([k,v])=>[clean(k),/pass|auth|secret|key|token|phone|mobile|地址|email|身份证|cookie|session|code|pin|凭据|密码|验证码/i.test(k)?'***':sanitize(v,n+1)]))
      return typeof x==='string'?'string('+x.length+')':typeof x==='number'&&Math.abs(x)>100000?'number':x
    }
    return JSON.stringify(sanitize(json)).slice(0,5000)
  }catch{return '[仅显示 JSON 结构]'}
}
function install(t,policy){
  const wc=t.view.webContents
  const headers=new Map(),requests=new Map(),trace=[]
  let tracing=false,profiling=false,baseline,previous=[],shots=[],prior=[]
  t.seq=0
  t.deepEvent=(m,p)=>{
    if(m==='CSS.styleSheetAdded')headers.set(p.header.styleSheetId,locationOf(p.header.sourceURL))
    if(m==='Network.requestWillBeSent'){
      const row=t.network.at(-1)
      if(!row)return
      Object.assign(row,{...locationOf(p.request.url),seq:++t.seq,ref:randomUUID(),stack:stack(p.initiator?.stack)})
      requests.set(row.ref,p.requestId)
      if(requests.size>100)requests.delete(requests.keys().next().value)
    }
    if(m.startsWith('Network.'))t.activity=Date.now()
    if(m==='Tracing.dataCollected'&&tracing)for(const e of p.value){
      if(e.pid===wc.getOSProcessId()&&e.dur>1000&&trace.length<300)trace.push({name:clean(e.name),ms:e.dur/1000,at:e.ts/1000})
    }
  }
  async function reset(){
    if(!wc.debugger.isAttached())return
    const cmds=[['Emulation.clearDeviceMetricsOverride'],['Emulation.setTouchEmulationEnabled',{enabled:false}],['Emulation.setCPUThrottlingRate',{rate:1}],
      ['Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1}],['Performance.disable'],['CSS.disable']]
    if(profiling)cmds.push(['Profiler.stop'],['Profiler.disable'])
    if(tracing)cmds.push(['Tracing.end'])
    await Promise.allSettled(cmds.map(args=>t.command(...args)))
  }
  t.cleanup=reset
  t.clearDev=()=>{shots=[];prior=[];baseline=null;previous=[];requests.clear();headers.clear()}
  async function matrix(a){
    const results=[]
    const names=(a.devices||Object.keys(devices)).slice(0,6)
    if(a.width&&a.height)names.push(a.width+'x'+a.height)
    let bytes=0
    try{
      for(const name of names){
        t.guard()
        let [width,height]=Object.hasOwn(devices,name)?devices[name]:String(name).split('x').map(Number)
        const dpr=Math.min(3,Math.max(1,a.dpr||1))
        if(!(width>=240&&height>=240&&width<=3000&&height<=3000&&width*height*dpr*dpr<5000000))throw Error('设备尺寸超出限制')
        if(a.landscape&&width<height)[width,height]=[height,width]
        const mobile=width<1000
        await t.command('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:dpr})
        await t.command('Emulation.setTouchEmulationEnabled',{enabled:a.touch??mobile})
        await sleep(350)
        const issues=await t.eval('layoutAudit')
        issues.scaledViewport=mobile&&issues.viewportWidth>width+1
        if(issues.scaledViewport)issues.note='布局视口大于模拟设备宽度，页面可能整体缩小。overflow 只表示内容是否超出布局视口。'
        const {image}=await shot(t)
        bytes+=image.length
        if(bytes>14000000)throw Error('设备截图总量过大，请分批验证')
        results.push({name,width,height,dpr,issues,image})
      }
      prior=shots;shots=results
      return {devices:results.map(({image,...r},index)=>({...r,index}))}
    }finally{
      await t.command('Emulation.clearDeviceMetricsOverride').catch(()=>{})
      await t.command('Emulation.setTouchEmulationEnabled',{enabled:false}).catch(()=>{})
      t.frame=t.prefix=null
    }
  }
  async function layout(ref){
    const info=await t.eval('inspect',{ref})
    await t.command('DOM.enable');await t.command('CSS.enable')
    const {result}=await t.command('Runtime.evaluate',{contextId:t.context,expression:'globalThis.refs.get('+JSON.stringify(ref)+').e'})
    if(!result.objectId)throw Error('请重新观察元素')
    try{
      await t.command('DOM.getDocument',{depth:1})
      const {nodeId}=await t.command('DOM.requestNode',{objectId:result.objectId})
      const {matchedCSSRules}=await t.command('CSS.getMatchedStylesForNode',{nodeId})
      const {model}=await t.command('DOM.getBoxModel',{nodeId})
      const fonts=await t.command('CSS.getPlatformFontsForNode',{nodeId}).catch(()=>null)
      const seen=new Set()
      const rules=matchedCSSRules.slice(-16).reverse().map(({rule})=>({
        sheet:headers.get(rule.styleSheetId),line:rule.style.range?.startLine+1,selector:clean(rule.selectorList.text).slice(0,180),
        properties:rule.style.cssProperties.filter(p=>!p.disabled&&p.range).slice(0,24).map(p=>{
          const shadowed=seen.has(p.name)&&!p.important;seen.add(p.name)
          return {name:p.name,important:p.important,possiblyOverridden:shadowed}
        })
      }))
      const local=['localhost','127.0.0.1','[::1]'].includes(new URL(wc.getURL()).hostname)
      const candidates=local&&t.folder?await require('./sources.cjs').candidates(t.folder,{...info,source:rules.map(x=>x.sheet?.path).filter(Boolean)}):[]
      return {info,model,fonts,rules,candidates}
    }finally{await t.command('Runtime.releaseObject',{objectId:result.objectId}).catch(()=>{})}
  }
  t.dev=async a=>{
    const op=a.action,url=wc.getURL()
    if(!kinds.includes(op))return
    if(t.mode!==2&&require('./tool.cjs').codingOnly.has(op))throw Error('此项仅在编程模式开放')
    await policy.ask(t,'debug',url)
    await t.eval('check')
    if(op==='network'){
      const network=t.network.filter(r=>(!a.status||a.status===r.status)&&(!a.text||a.text==='failed'&&(r.error||r.status>=400)||[r.type,r.method,r.origin,r.path].join(' ').includes(a.text))).slice(-50)
      const before=previous
      previous=network.map(({path,status,totalMs})=>({path,status,totalMs}))
      return {network,changes:previous.filter(x=>!before.some(y=>x.path===y.path&&x.status===y.status&&x.totalMs===y.totalMs)).slice(0,15)}
    }
    if(op==='body'){
      const r=t.network.find(x=>x.ref===a.ref),requestId=requests.get(a.ref)
      if(!r||!requestId||r.origin!==safe(url)||!['Fetch','XHR'].includes(r.type)||!r.bytes||r.bytes>65536||!/(json|\+json)/i.test(r.mime))throw Error('仅支持当前站点已完成的小型 JSON 接口')
      await policy.ask(t,'debug',url,'查看脱敏接口结构 '+r.path,true)
      const res=await t.command('Network.getResponseBody',{requestId})
      const req=await t.command('Network.getRequestPostData',{requestId}).catch(()=>({}))
      return {request:body(req.postData),response:!res.base64Encoded&&body(res.body)}
    }
    if(op==='responsive'){await policy.ask(t,'simulate',url);return matrix(a)}
    if(op==='comparison'){
      const index=a.index||0,r=shots[index],old=prior.find(x=>x.name===r?.name&&x.dpr===r?.dpr)
      if(!r)throw Error('请先运行设备验证')
      let rect
      if(old){
        const {nativeImage}=require('electron')
        const [p,q]=[old,r].map(x=>nativeImage.createFromBuffer(Buffer.from(x.image,'base64')))
        const {width,height}=q.getSize()
        rect=difference(p.toBitmap(),q.toBitmap(),width,height)
      }
      return {image:a.text==='before'?old?.image:r.image,rect,issues:r.issues,before:old?.issues}
    }
    if(op==='layout_source')return layout(a.ref)
    if(op==='performance'){
      await t.command('Performance.enable')
      const metrics=Object.fromEntries((await t.command('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]))
      const web=await t.eval('vitals')
      const delta=baseline&&Object.fromEntries(Object.keys(metrics).map(k=>[k,metrics[k]-baseline[k]]))
      baseline=metrics
      return {metrics,delta,web}
    }
    const duration=Math.max(300,Math.min(a.timeout||1800,6000))
    if(op==='profile_cpu'){
      await t.command('Profiler.enable');profiling=true
      try{
        await t.command('Profiler.start');await sleep(duration);t.guard()
        const {profile}=await t.command('Profiler.stop')
        return {samples:profile.nodes.sort((x,y)=>y.hitCount-x.hitCount).slice(0,25).map(x=>({hits:x.hitCount,frame:stack({callFrames:[x.callFrame]})}))}
      }finally{profiling=false;await t.command('Profiler.disable').catch(()=>{})}
    }
    trace.length=0
    await t.command('Tracing.start',{categories:'devtools.timeline,blink.user_timing',transferMode:'ReportEvents'})
    tracing=true
    try{await sleep(duration)}finally{await t.command('Tracing.end').catch(()=>{});await sleep(250);tracing=false}
    return {events:trace.slice(0,120),long:trace.filter(x=>x.ms>50).slice(0,20)}
  }
}
module.exports={install,locationOf,stack,body,devices}
