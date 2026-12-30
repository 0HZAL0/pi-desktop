// Only portable preferences belong here. Secrets, permissions and conversation data stay outside profiles.
const modeSettings=(()=>{
  const rules={
    observation:['image','ocr','off'],continuation:['smart','read','manual'],resourcePolicy:['inherit','manual','ask','smart'],
    send:['enter','ctrl'],during:['followUp','steering'],predict:false,restore:true,
    webPolicy:['manual','off','explicit','smart'],webPrimary:['bing','custom'],webFallback:false,
    retrieval:['manual','specified','smart'],memoryWrite:['manual','ask','explicit','auto'],defaultModel:null,effort:['auto','off','low','medium','high','xhigh','max'],
    prediction:null,hidden:[],order:[],fallbacks:[],fallback:false,
    temperature:[0,2],topP:[0,1],output:[1,1000000],advanced:false,
    density:['standard','compact','relaxed'],width:['standard','wide','full'],follow:['smart','manual','never'],
    reasoning:['collapsed','auto','open','hidden'],log:['compact','full','status'],foldTools:true,
    codeFold:false,lineNumbers:['auto','on','off'],codeWrap:['auto','on','off'],syntax:true,
    statsView:['hover','minimal','brief','detail','custom'],statsWhen:['hover','always'],
    statModel:false,statProvider:false,statEffort:false,statDuration:true,statFirst:false,statIO:false,statCache:false,statTime:true,statRetries:false,
    tokens:false,speed:true,cost:false,link:['browser','system','ask'],fileLink:['panel','editor'],externalEditor:['auto','code','cursor','insiders'],quickTools:[],
    codeTheme:['auto','dark','light'],summaryModel:null,compression:['inherit','remind','needed','smart','threshold'],threshold:[30,95]
  }
  const shared={wheel:['direct','alt','off'],layout:['auto','split','chat','manual'],density:['standard','compact','relaxed'],
    font:'',mono:'',size:[12,24],codeSize:[11,22],accent:['default','blue','green','purple','rose'],darkAccent:['same','default','blue','green','purple','rose'],theme:['current','system','light','dark'],shortcuts:{}}
  const keys=['new','search','hide','settings','directory','workspace','summary','editor','model','attachments','templates','memory','usage','context','side','focus','fileFind','fileSave','fileFormat']
  const launches={side:['messages-square','侧边聊天'],file:['file-code-2','文件预览'],terminal:['square-terminal','终端'],git:['git-branch','Git'],
    log:['scroll-text','执行记录'],star:['bookmark','收藏'],memory:['brain','记忆与知识库'],context:['chart-pie','上下文']}
  const projectTools=['terminal','git'],codeTools=[...projectTools,'log']
  function launcher(k,mode,linked=true){
    return k==='file'&&mode===2&&linked?['folder-tree','项目文件']:launches[k]
  }
  function expandTools(items){
    if(!items.includes('bench'))return items
    return [...new Set(items.flatMap(k=>k==='bench'?['file',...projectTools]:[k]))]
  }
  const defaults=i=>Object.fromEntries(Object.entries(i===-1?shared:rules).map(([k,v])=>[k,
    k==='send'&&i===2?'ctrl':Array.isArray(v)?!v.length?[]:typeof v[0]==='number'?({size:16,codeSize:14,threshold:80}[k]??null):v[0]:v]))
  const validId=s=>typeof s==='string'&&s.trim()&&s.length<=512
  const key=m=>JSON.stringify([m.provider,m.id])
  const model=m=>{
    if(!validId(m?.provider)||!validId(m.id))throw Error('无效模型')
    return {provider:m.provider,id:m.id}
  }
  function clean(i,patch){
    if(![-1,0,1,2].includes(i)||!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('设置范围无效')
    const out={},schema=i===-1?shared:rules
    for(const [k,v] of Object.entries(patch)){
      if(!Object.hasOwn(schema,k))throw Error('不支持的设置项')
      const r=schema[k]
      if(r===null)out[k]=v===null?null:model(v)
      else if(Array.isArray(r)&&!r.length){
        if(!Array.isArray(v)||v.length>10000)throw Error('列表无效')
        if(k==='quickTools'){
          const tools=expandTools(v)
          if(!tools.every(x=>typeof x==='string'&&Object.hasOwn(launches,x)))throw Error('工具无效')
          out[k]=[...new Set(tools)]
        }else out[k]=Array.from(new Map(v.map(x=>[key(model(x)),model(x)])).values())
      }else if(k==='shortcuts'){
        out[k]={}
        for(const [id,s] of Object.entries(v)){
          if(!keys.includes(id)||typeof s!=='string'||s.length>48)throw Error('快捷键无效')
          out[k][id]=s
        }
      }else if(Array.isArray(r)&&typeof r[0]==='number'){
        if(!(v===null&&['temperature','topP','output'].includes(k))&&
          !(Number.isFinite(v)&&v>=r[0]&&v<=r[1]&&(['temperature','topP'].includes(k)||Number.isInteger(v))))throw Error('数值超出范围')
        out[k]=v
      }else if(Array.isArray(r)?r.includes(v):typeof v===typeof r&&(typeof v!=='string'||v.length<=100))out[k]=v
      else throw Error('设置值无效')
    }
    return out
  }
  const read=(data,i)=>({...defaults(i),...data?.[i]})
  function visible(all,prefs){
    const hidden=new Set(prefs.hidden.map(key)),order=new Map(prefs.order.map((m,i)=>[key(m),i]))
    return all.filter(m=>!hidden.has(key(m))).sort((a,b)=>(order.get(key(a))??Infinity)-(order.get(key(b))??Infinity))
  }
  const exclusive={observation:[1,'单次窗口观察仅适用于查阅模式'],fileLink:[2,'打开项目文件仅适用于编程模式'],externalEditor:[2,'外部编辑器仅适用于编程模式']}
  function quickTools(i,value){
    const tools=value.length?expandTools(value):['side','file',...codeTools,'star']
    return tools.filter(k=>i===2||!codeTools.includes(k))
  }
  function compatible(source,target,i,models,from=i){
    const next=clean(i,source),skipped=[]
    // Keep old snapshots readable, but never copy or reset another mode's private fields.
    for(const [k,[mode,reason]] of Object.entries(exclusive)){
      if(!Object.hasOwn(next,k)||i===mode&&from===mode)continue
      if(i!==from&&next[k]!==target[k])skipped.push(reason)
      next[k]=target[k]
    }
    const available=new Set(models.map(key))
    for(const k of ['defaultModel','prediction','summaryModel']){
      if(!next[k]||available.has(key(next[k])))continue
      skipped.push(next[k].id+' 未启用')
      next[k]=target[k]
      if(k==='prediction')next.predict=target.predict
    }
    for(const k of ['fallbacks','order','hidden']){
      if(!next[k])continue
      const valid=next[k].filter(m=>available.has(key(m)))
      if(valid.length===next[k].length)continue
      skipped.push(...next[k].filter(m=>!available.has(key(m))).map(m=>m.id+' 未启用'))
      next[k]=valid.length?valid:target[k]
      if(k==='fallbacks'&&!valid.length)next.fallback=target.fallback
    }
    if(i!==2&&next.quickTools?.length){
      for(const k of codeTools)if(next.quickTools.includes(k))skipped.push(launches[k][1]+'仅适用于编程模式')
      next.quickTools=quickTools(i,next.quickTools)
      if(!next.quickTools.length)next.quickTools=[...(target.quickTools||[])]
    }
    return {next,skipped:[...new Set(skipped)]}
  }
  function select(c,profile,preset,last){
    if(c.title&&c.selectedModel)return c.selectedModel
    if(c.assistantId&&preset?.model)return preset.model
    return profile.defaultModel||last||c.selectedModel
  }
  function sendKey(prefs,busy,ctrl){
    if(!busy)return prefs.send==='enter'||ctrl?'send':'newline'
    return ctrl?(prefs.during==='followUp'?'steering':'followUp'):prefs.during
  }
  function changeLimits(scope,limits,current,maxMB){
    const changes={}
    for(const [k,v] of Object.entries(limits)){
      const max=k==='concurrency'?6:k==='attachmentMB'?maxMB:0
      if(scope!==-1||!Number.isInteger(v?.to)||v.to<1||v.to>max)throw Error('偏好限制无效')
      if(current[k]!==v.from)throw Error('限制已更新，请重新核对')
      changes[k]=v.to
    }
    return changes
  }
  return {read,clean,key,compatible,defaults,visible,select,sendKey,quickTools,launches,launcher,projectTools,changeLimits}
})()
if(typeof module!=='undefined')module.exports=modeSettings
