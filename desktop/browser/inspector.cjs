const {randomUUID}=require('node:crypto')
const {clean,sleep}=require('./page.cjs')
const {safe,shot}=require('./actions.cjs')
const diagnostics=['network','console','performance','assets','export_asset','simulate']
const devices={laptop:[1366,768],phone:[390,844],tablet:[820,1180],desktop:[1440,900]}
function add(list,value,max=80){list.push(value);if(list.length>max)list.shift()}
function install(t,policy,win){
  const wc=t.view.webContents
  const tools=new Map(),responses=new Map(),assets=new Map(),pending=new Map()
  const logs=[],network=t.network=[]
  t.logs=logs
  t.inflight=()=>pending.size
  require('./diagnostics.cjs').install(t,policy)
  require('./resources.cjs').install(t,assets,policy,win)
  t.resetAnalysis=()=>{tools.clear();assets.clear();pending.clear();network.length=logs.length=0;t.discovery=null;t.previous=null;t.lastText=null;t.hash=null}
  wc.debugger.on('detach',()=>{t.mcp=false;t.resetAnalysis()})
  t.event=(m,p)=>{
    if(m==='WebMCP.toolsRemoved'||m==='WebMCP.toolsAdded')t.discovery=null
    if(m==='WebMCP.toolsAdded')for(const x of p.tools)if(x.toolId&&tools.size<100)tools.set(x.toolId,x)
    if(m==='WebMCP.toolsRemoved')for(const x of p.tools)tools.delete(x.toolId)
    if(m==='WebMCP.toolResponded'){
      responses.set(p.invocationId,{status:p.status,output:clean(JSON.stringify(p.output??p.errorText)).slice(0,5000)})
      if(responses.size>30)responses.delete(responses.keys().next().value)
    }
    if(m==='Runtime.exceptionThrown')add(logs,{level:'exception',text:clean(p.exceptionDetails.text),stack:require('./diagnostics.cjs').stack(p.exceptionDetails.stackTrace)})
    if(m==='Runtime.consoleAPICalled'){
      add(logs,{level:p.type,text:clean(p.args.map(x=>x.value??x.type).join(' ')).slice(0,300),
        stack:require('./diagnostics.cjs').stack(p.stackTrace)})
    }
    if(m==='Network.requestWillBeSent'){
      const row={method:p.request.method,origin:safe(p.request.url),type:p.type,time:Date.now(),start:p.timestamp}
      pending.set(p.requestId,row)
      if(pending.size>300)pending.delete(pending.keys().next().value)
      add(network,row)
    }
    if(m==='Network.responseReceived'){
      const r=p.response,row=pending.get(p.requestId)||{time:Date.now(),origin:safe(r.url)}
      if(!pending.has(p.requestId))add(network,row)
      Object.assign(row,{status:r.status,mime:r.mimeType,ms:Math.round((p.timestamp-(row.start||p.timestamp))*1000)})
      if(r.status===200&&/^https?:/.test(r.url)&&/^(image\/|font\/|text\/css|application\/(pdf|font|woff))/.test(r.mimeType)&&assets.size<150)
        if(![...assets.values()].some(x=>x.url===r.url))assets.set(randomUUID(),{requestId:p.requestId,mime:r.mimeType,origin:safe(r.url),url:r.url})
    }
    if(m==='Network.loadingFinished'||m==='Network.loadingFailed'){
      const row=pending.get(p.requestId)
      if(row)Object.assign(row,{totalMs:Math.round((p.timestamp-row.start)*1000),bytes:p.encodedDataLength,error:clean(p.errorText)})
      for(const [id,x] of assets)if(x.requestId===p.requestId){if(p.errorText)assets.delete(id);else x.size=p.encodedDataLength}
      pending.delete(p.requestId)
    }
    if(['Network.webSocketCreated','Network.webSocketClosed','Network.webSocketHandshakeResponseReceived','Network.webSocketFrameError'].includes(m))
      add(network,{type:m.slice(8),origin:safe(p.url),status:p.response?.status,time:Date.now()})
    t.deepEvent(m,p)
  }
  t.extra=async a=>{
    const op=a.action,url=wc.getURL(),epoch=t.epoch
    if(['assets','manifest','export_asset','export_assets','thumbnail'].includes(op))await t.eval('check')
    const resource=await t.resource(a)
    if(resource)return resource
    if(![...diagnostics,'webmcp','invoke','attach_files','drop_files','device','external'].includes(op))return
    await t.eval('check')
    const guard=()=>{t.guard();if(epoch!==t.epoch)throw Error('页面已更改')}
    guard()
    if(diagnostics.includes(op))await policy.ask(t,op==='simulate'?'simulate':'debug',url)
    if(op==='console'){
      const rows=structuredClone(logs.filter(x=>!a.text||x.level===a.text||x.text.includes(a.text)).slice(-30))
      if(t.mode===2&&t.folder&&['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname))
        await require('./sources.cjs').mapFrames(t.folder,rows)
      guard()
      return {logs:rows}
    }
    if(op==='device'){
      const d=Object.hasOwn(devices,a.text)&&devices[a.text]
      if(!d)throw Error('设备预设无效')
      await policy.ask(t,'simulate',url)
      await t.command('Emulation.setDeviceMetricsOverride',{width:d[0],height:d[1],deviceScaleFactor:1,mobile:a.text!=='desktop'})
      t.frame=t.prefix=null
      await sleep(200)
      return shot(t)
    }
    if(op==='simulate'){
      const slow=a.text==='slow'
      await t.command('Emulation.setCPUThrottlingRate',{rate:slow?4:1})
      await t.command('Network.emulateNetworkConditions',{offline:a.text==='offline',latency:slow?300:0,downloadThroughput:slow?180000:-1,uploadThroughput:slow?60000:-1})
      return {simulation:a.text}
    }
    if(op==='external'){await policy.external(t,a.text);return {opened:true}}
    if(t.uncertain)throw Error('请先核实上次操作')
    if(op==='webmcp'){
      if(!t.mcp){
        try{await t.command('WebMCP.enable');t.mcp=true;t.capable=true}catch{t.capable=false;return {supported:false,fallback:'observe'}}
      }
      const {frameTree}=await t.command('Page.getFrameTree')
      guard()
      t.discovery={run:t.run,epoch,ids:new Set()}
      return {untrusted:[...tools.values()].filter(x=>x.frameId===frameTree.frame.id&&x.toolId).slice(0,20).map(x=>{
        t.discovery.ids.add(x.toolId)
        return {ref:x.toolId,name:clean(x.name),description:clean(x.description).slice(0,500),schema:clean(JSON.stringify(x.inputSchema)).slice(0,1500)}
      })}
    }
    if(op==='invoke'){
      const tool=tools.get(a.ref)
      if(!tool||t.discovery?.run!==t.run||!t.discovery.ids.has(a.ref)||tool.annotations?.consequential||tool.annotations?.autosubmit)throw Error('请重新发现工具或手动处理敏感操作')
      const input=JSON.parse(a.text||'{}')
      require('./webmcp.cjs').validate(input,tool.inputSchema||{type:'object'})
      if(/delete|purchase|send|pay|login|submit|删除|发送|付款|购买/i.test(tool.name))throw Error('需用户手动确认')
      await policy.ask(t,'mcp',url,'网页提供的工具 '+tool.name+'\n'+JSON.stringify(input),true)
      guard()
      if(tools.get(a.ref)!==tool)throw Error('工具已更新')
      t.uncertain=true
      if(t.checkpoint)t.checkpoint.changed=true
      const {invocationId:id}=await t.command('WebMCP.invokeTool',{frameId:tool.frameId,toolId:tool.toolId,input})
      for(let i=0;i<100;i++){
        guard()
        if(responses.has(id)){t.uncertain=false;return {untrusted:responses.get(id)}}
        await sleep(100)
      }
      throw Error('网页工具超时')
    }
    if(!t.prefix||!a.ref?.startsWith(t.prefix+'-'))throw Object.assign(Error('尚未发送文件。请 observe 获取上传控件的 ref，files 返回的文件引用放入 refs 数组。'),{beforeDispatch:true})
    t.uncertain=true
    if(t.checkpoint)t.checkpoint.changed=true
    try{
      const result=await policy.upload(t,a)
      if(result.verification?.matched)t.uncertain=false
      return result
    }catch(e){if(e.beforeDispatch)t.uncertain=false;throw e}
  }
}
module.exports={install,diagnostics}
