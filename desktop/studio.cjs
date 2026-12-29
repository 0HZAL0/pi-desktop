const {randomUUID}=require('node:crypto')
const sanitize=require('sanitize-html')
function endpoint(raw){
  const u=new URL(raw)
  if(u.protocol!=='https:'||u.username||u.password||u.hash)throw Error('请填写无凭据的 HTTPS 地址')
  return u
}
async function request(url,init={},id){
  const response=await fetch(endpoint(url),{...init,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!response.ok)throw Error('请求失败 · HTTP '+response.status)
  const session=response.headers.get('Mcp-Session-Id')
  if(response.status===202)return {session}
  const streaming=response.headers.get('content-type')?.includes('text/event-stream')
  let size=0,text=''
  const decoder=new TextDecoder()
  for await(const chunk of response.body){
    if((size+=chunk.length)>2*1024**2)throw Error('内容超过 2 MB')
    text+=decoder.decode(chunk,{stream:true})
    if(streaming){
      const events=text.split(/\r?\n\r?\n/)
      text=events.pop()
      for(const event of events){
        const value=event.split(/\r?\n/).filter(s=>s.startsWith('data:')).map(s=>s.slice(5)).join('\n')
        if(value&&JSON.parse(value).id===id)return {text:value,session}
      }
    }
  }
  return {text:text+decoder.decode(),session}
}
async function mcp(url,tool,args,fetcher=request){
  const protocolVersion='2025-06-18'
  const headers={'Content-Type':'application/json',Accept:'application/json, text/event-stream'}
  async function send(method,params,id){
    const {session,text}=await fetcher(url,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',method,params,id})},id)
    if(session)headers['Mcp-Session-Id']=session
    if(!id)return
    const data=JSON.parse(text)
    if(data.id!==id||data.error||!data.result)throw Error('MCP 请求未成功 · '+method)
    return data.result
  }
  const hello=await send('initialize',{protocolVersion,capabilities:{},clientInfo:{name:'Pi Desktop',version:require('../package.json').version}},1)
  if(hello.protocolVersion!==protocolVersion)throw Error('服务不支持 '+protocolVersion)
  headers['MCP-Protocol-Version']=protocolVersion
  await send('notifications/initialized',{})
  if(!tool)return (await send('tools/list',{},2)).tools.slice(0,100).map(t=>({title:t.name,body:JSON.stringify(t.inputSchema,null,2).slice(0,4000),tool:t.name,readOnly:t.annotations?.readOnlyHint===true&&t.annotations?.destructiveHint!==true}))
  const result=await send('tools/call',{name:tool,arguments:JSON.parse(args||'{}')},2)
  return [{title:tool+(result.isError?' · 失败':''),body:JSON.stringify(result.content,null,2).slice(0,16000)}]
}
const {stdio,localSpec}=require('./mcp-local.cjs')
function github(raw){
  const u=endpoint(raw)
  if(u.hostname==='github.com')u.pathname=u.pathname.replace('/blob/','/')
  else if(u.hostname!=='raw.githubusercontent.com')throw Error('请选择 GitHub 中的 SKILL.md 文件')
  if(!/^\/[\w.-]+\/[\w.-]+\/[^/]+\/(.*\/)?SKILL\.md$/i.test(u.pathname)||u.search)throw Error('请填写 GitHub 上的 SKILL.md 文件链接')
  return 'https://raw.githubusercontent.com'+u.pathname
}
async function skillFolder(folder){
  const path=require('node:path'),fs=require('node:fs/promises')
  let size=0,files=0
  async function read(file){
    const stat=await fs.lstat(file)
    if(!stat.isFile()||stat.nlink>1||(size+=stat.size)>200000||++files>40)throw Error('技能只支持普通 Markdown，最多 40 份、共 200 KB')
    return fs.readFile(file,'utf8')
  }
  if(!(await fs.lstat(folder)).isDirectory())throw Error('请选择普通技能目录')
  let body=await read(path.join(folder,'SKILL.md'))
  const refs=path.join(folder,'references')
  const stat=await fs.lstat(refs).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(stat?.isDirectory()){
    for(const item of await fs.readdir(refs,{withFileTypes:true})){
      if(!item.isFile()||!item.name.toLowerCase().endsWith('.md'))continue
      body+='\n\n## references/'+item.name+'\n'+await read(path.join(refs,item.name))
    }
  }
  if(!body.trim()||body.length>200000)throw Error('技能内容为空或超出上限')
  return {id:randomUUID(),title:body.match(/^name:\s*(.+)$/m)?.[1]?.slice(0,80)||path.basename(folder),body,on:false}
}
function studio({library,save,owner,pick,test,root,storage,documents,admit,installDependency}){
  const persist=(key,value)=>{
    const old=library[key]
    library[key]=value
    try{save()}catch(e){library[key]=old;throw e}
    return value
  }
  const scopes=require('./extension-scopes.cjs'),scope=scopes.scope
  const all=()=>library.resources||{}
  const empty={search:'',read:false,mcp:[],skills:[]}
  const settings=c=>all()[scope(c)]||empty
  const expose=s=>({...s,mcp:s.mcp.map(({secret,...item})=>({...item,authenticated:!!secret}))})
  function available(){
    const c=owner(),s=settings(c),policy=scopes.policy(library,c)
    if(policy==='manual'||policy==='inherit'&&!s.auto)return []
    return [...(s.search?['search']:[]),...(s.read?['read']:[]),
      ...scopes.catalog(library,c,'skills').filter(({item})=>scopes.allowed(item)).map(({item:t})=>'skill/'+t.id+' '+t.title),
      ...scopes.catalog(library,c,'mcp').flatMap(({item:t})=>(t.tools||[]).filter(tool=>t.allowed?.includes(tool.title)&&
        scopes.allowed(t,tool.title)&&(c.mode!==1||scopes.readonly(t,tool.title))).map(tool=>'mcp/'+t.id+'/'+tool.title+' '+tool.body.slice(0,500)))]
  }
  const api={
    extensionScopes(input){
      const c=owner()
      if(!c||input.id!==c.id)throw Error('会话已切换')
      return input.layer?scopes.change(library,c,input,persist):scopes.view(library,c)
    },
    memory:require("./memory.cjs").memory({library,owner,persist,pick,root,documents,save,admit}),
    async resources({id,op,key,webMode,value,url,q,tool,args,token,command,server,title,locked,expectedPreviousUrl,expectedBody,body:content},checkRun){
      const c=owner()
      if(!c||id!==c.id)throw Error('请重新打开当前会话')
      // Editing another mode must not expose its tools or allow running them.
      const scoped=webMode!==undefined
      if(scoped&&(checkRun||key!=='web'||![0,1,2].includes(webMode)||!['get','search','read'].includes(op)))throw Error('联网设置范围无效')
      const target=scoped&&webMode!==c.mode?{mode:webMode}:c
      const name=scope(target)
      const config=()=>settings(target)
      const publicConfig=s=>scoped?{search:s.search||'',read:!!s.read}:expose(s)
      const change=patch=>publicConfig(persist('resources',{...all(),[name]:{...config(),...patch}})[name])
      const patch=(k,target,diff)=>change({[k]:config()[k].map(t=>t.id===target?{...t,...diff}:t)})
      const log=(title,ok)=>change({log:[{title,ok,time:Date.now()},...(config().log||[])].slice(0,40)})
      const unique=(name,item,skip)=>{
        const same=t=>name==='skills'?t.body.trim()===item.body.trim()||item.source&&item.source===t.source:
          item.command?t.command?.toLowerCase()===item.command.toLowerCase()&&JSON.stringify(t.args)===JSON.stringify(item.args):item.url===t.url
        if(config()[name].some(t=>t.id!==skip&&same(t)))throw Error(name==='skills'?'相同技能已添加，请编辑或更新原技能':'服务已添加，请编辑已有配置')
      }
      if(op==='get'){
        if(scoped)return publicConfig(config())
        const result=expose(config())
        result.policy=scopes.policy(library,c)
        result.inherited={}
        for(const kind of ['skills','mcp']){
          result.inherited[kind]=scopes.catalog(library,c,kind).filter(x=>x.home!==name).map(({item:t})=>kind==='skills'?
            {title:t.title,id:t.id,body:t.body}:{title:t.title,id:t.id,url:t.url,
              allowed:(t.allowed||[]).filter(tool=>c.mode!==1||scopes.readonly(t,tool))})
        }
        for(const kind of ['skills','mcp'])result[kind]=result[kind].map(t=>({...t,activeHere:scopes.resolve(c,name,t).enabled}))
        return result
      }
      if(op==='slashCatalog'||op==='slashSkills'){
        const selected=op==='slashSkills'&&Array.isArray(value)?new Set(value):null
        return scopes.catalog(library,c,'skills').map(({item})=>item).filter(t=>!selected||selected.has(t.id)).map(({id,title,body})=>{
          if(op==='slashSkills')return {id,title,body}
          const summary=body.match(/^description:[ \t]*(.+)$/im)?.[1]?.replace(/^['"]|['"]$/g,'')
          const description=summary&&!/^[>|][-+]?$/.test(summary)?summary:
            body.replace(/^---\r?\n[\s\S]*?\r?\n---\s*/,'').split(/\r?\n/).find(line=>line.trim()&&!line.startsWith('#'))
          return {id,title,description:description?.trim().slice(0,100)||'使用技能'}
        })
      }
      if(op==='chooseProgram'&&key==='mcp'){
        const file=await pick('executable')
        if(owner()!==c)throw Error('会话已切换，请重新选择')
        return file
      }
      if(op==='lockSkill'&&key==='skills'){
        const skill=config().skills.find(t=>t.id===value)
        if(!skill)throw Error('技能已移除')
        if(typeof locked!=='boolean')throw Error('请指定锁定状态')
        return patch(key,value,{locked})
      }
      if(['dependencies','installDependency'].includes(op)&&key==='mcp'){
        const item=config().mcp.find(t=>t.id===server)
        if(!item?.command)throw Error('请选择已登记的本地服务')
        const spec=localSpec(item.command,item.args)
        const stat=await require('node:fs/promises').stat(spec.command).catch(()=>null)
        if(owner()!==c||!config().mcp.includes(item))throw Error('配置已变化')
        const dependency=!stat&&installDependency&&require('./mcp-local.cjs').dependency(spec.command)
        if(op==='dependencies')return dependency?{available:false,dependency:dependency.id}:{available:!!stat?.isFile()}
        if(!dependency||url!==item.url)throw Error('请先重新检查依赖')
        const valid=()=>owner()===c&&config().mcp.includes(item)
        if(!await installDependency(dependency,valid))return {message:'已取消安装'}
        if(!valid())throw Error('服务配置已变化')
        const available=!!(await require('node:fs/promises').stat(spec.command).catch(()=>null))?.isFile()
        return {available,message:available?'本地程序可用，未启动':'安装结束，请核对实际安装路径并编辑服务'}
      }
      if((op==='edit'||op==='restoreConfig')&&key==='mcp'){
        const old=config().mcp.find(t=>t.id===server)
        if(!old)throw Error('服务已移除')
        const prior=op==='restoreConfig'?old.previousConfig:null
        if(op==='restoreConfig'&&(!prior||old.command||prior.url!==expectedPreviousUrl))throw Error('没有可恢复的远程配置')
        if(value&&value!==server&&value!==old.url)throw Error('服务地址已变化，请重新打开')
        const spec=old.command?localSpec(command,JSON.parse(args||'[]')):{url:endpoint(prior?prior.url:url).href}
        unique(key,spec,server)
        const item={...spec,id:server,title:String((prior?prior.title:title)||'').trim().slice(0,80),on:false,allowed:[],tools:[]}
        if(!old.command)item.previousConfig={url:old.url,title:old.title}
        if(spec.url===old.url)item.secret=old.secret
        return change({mcp:config().mcp.map(t=>t===old?item:t)})
      }
      if((op==='edit'||op==='rollback')&&key==='skills'){
        const old=config().skills.find(t=>t.id===value)
        if(!old)throw Error('技能已移除')
        if(old.locked)throw Error('请先解除技能版本锁定')
        if(typeof expectedBody==='string'&&expectedBody!==old.body)throw Error('技能已变化，请重新打开')
        const body=op==='rollback'?old.previous:content
        if(!body?.trim()||body.length>200000)throw Error('技能不能为空或超过 20 万字')
        unique(key,{body},old.id)
        return patch(key,old.id,{scopeRules:undefined,instructionsOnly:false,body,previous:old.body,title:String(title||old.title).slice(0,80),on:false})
      }
      if(op==='auto')return change({auto:!!value})
      if(op==='permission'){
        const t=config().mcp.find(s=>s.id===server)
        if(t?.url!==url||!t?.tools?.some(r=>r.title===tool))throw Error('工具列表已变化')
        const allowed=new Set(t.allowed)
        if(value)allowed.add(tool);else allowed.delete(tool)
        return patch('mcp',server,{allowed:[...allowed]})
      }
      if(op==='import'){
        const file=(await pick('mcp'))?.[0]
        if(!file)return
        if(owner()!==c)throw Error('会话已切换，请重新选择')
        const data=JSON.parse(file.bytes.toString('utf8'))
        const next=Object.values(data.mcpServers||{}).map(t=>({
          ...t.url?{url:endpoint(t.url).href}:localSpec(t.command,t.args),id:randomUUID(),on:false
        }))
        if(!next.length)throw Error('未找到 mcpServers，认证请单独设置')
        const seen=new Set(config().mcp.map(t=>t.url))
        const added=next.filter(t=>!seen.has(t.url)&&seen.add(t.url))
        if(!added.length)throw Error('所有服务均已添加')
        return change({mcp:[...config().mcp,...added]})
      }
      if(op==='auth'){
        const service=config().mcp.find(t=>t.id===server)
        if(!service||service.command||url!==service.url)throw Error('服务地址已变化，请重新核对后保存认证')
        const secret=token?storage.encryptString(token).toString('base64'):''
        return patch('mcp',server,{secret,safeTools:[]})
      }
      if(op==='directory'&&key==='skills'){
        const dir=await documents('folder')
        if(!dir)return
        const item=await skillFolder(dir)
        if(owner()!==c)throw Error('会话已切换')
        unique(key,item)
        return change({skills:[...config().skills,item]})
      }
      if(op==='github'||op==='refresh'||op==='previewUpdate'){
        const old=config().skills.find(t=>t.id===value)
        if(old?.locked)throw Error('请先解除技能版本锁定')
        if(op!=='github'&&!old)throw Error('技能已移除')
        const source=github(old?.source||url)
        const body=test?'# 示例技能\n按顺序整理任务。':(await request(source)).text
        if(body.length>200000)throw Error('技能文件过大')
        const item={id:value||randomUUID(),title:body.match(/^name:\s*(.+)$/m)?.[1]?.slice(0,80)||source.split('/').at(-2),source,body,on:false}
        if(owner()!==c)throw Error('会话已切换')
        if(old&&!config().skills.includes(old))throw Error('技能已变化，请重新打开')
        unique('skills',item,old?.id)
        if(op==='previewUpdate')return {body,title:item.title}
        if(old){item.previous=old.body;item.scopeRules=undefined;item.instructionsOnly=false}
        return old?patch('skills',value,item):change({skills:[...config().skills,item]})
      }
      if(op==='read')return change({read:!!value})
      if(op==='search')return change({search:value?endpoint(value).href:''})
      if(op==='add'){
        if(key==='mcp'){
          const item={id:randomUUID(),...(command?localSpec(command,JSON.parse(args||'[]')):{url:endpoint(url).href}),on:false}
          unique('mcp',item)
          return change({mcp:[...config().mcp,item]})
        }
        const file=(await pick('skill'))?.[0]
        if(!file)return expose(config())
        if(!/\.md$/i.test(file.name))throw Error('请选择 SKILL.md 文件')
        const body=file.bytes.toString('utf8')
        if(owner()!==c||!body.trim()||body.length>200000)throw Error('会话已切换或技能内容为空、超过 20 万字')
        unique('skills',{body})
        return change({skills:[...config().skills,{id:randomUUID(),title:body.match(/^name:\s*(.+)$/m)?.[1]?.slice(0,80)||file.name,body,on:false}]})
      }
      if(['mcp','skills'].includes(key)&&['toggle','remove'].includes(op))
        return change({[key]:config()[key].flatMap(t=>t.id!==value?[t]:op==='remove'?[]:[{...t,on:!t.on}])})
      if(op==='web'&&config().read){
        const source=endpoint(url).href
        const body=test?'示例页面 · 本地测试内容。':sanitize((await request(source)).text,{allowedTags:[],allowedAttributes:{}}).replace(/\s+/g,' ').slice(0,16000)
        return [{title:new URL(source).host,body,source}]
      }
      if(op==='query'&&config().search&&q.trim()){
        const target=endpoint(config().search)
        target.searchParams.set('q',q);target.searchParams.set('format','json')
        if(test)return [{title:'设计规范 · 对话与动效',source:'https://example.org/design',body:'示例搜索结果，包含界面布局、控件状态和无障碍规范。'}]
        return JSON.parse((await request(target)).text).results.slice(0,8).flatMap(r=>{
          try{return [{title:String(r.title).slice(0,180),source:endpoint(r.url).href,body:String(r.content||'').slice(0,1000)}]}catch{return []}
        })
      }
      if(op==='tools'){
        const match=scopes.catalog(library,c,'mcp').find(({item})=>server?item.id===server:item.url===url)
        const t=match?.item
        if(!t||t.url!==url||tool&&!t.allowed?.includes(tool))throw Error('工具尚未授权')
        if(c.mode===1&&tool&&(!scopes.readonly(t,tool)||args&&args.trim()!=='{}'))throw Error('查阅仅允许已确认的本地只读工具')
        const check=()=>{
          if(checkRun&&!checkRun()||owner()!==c||!scopes.catalog(library,c,'mcp').some(x=>x.item===t))throw Error('服务已变化，请重新连接')
        }
        const label=tool||'连接测试'
        try{
          let rows
          if(test)rows=tool?[{title:tool,body:'示例结果 · 3 个待办事项'}]:[{title:'list_notes',tool:'list_notes',body:'{"type":"object","properties":{}}'}]
          else if(t.command)rows=await stdio(t,send=>mcp(t.url,tool,args,(...params)=>{check();return send(...params)}))
          else rows=await mcp(t.url,tool,args,(address,init,id)=>{
            check()
            if(t.secret)init.headers.Authorization='Bearer '+storage.decryptString(Buffer.from(t.secret,'base64'))
            return request(address,init,id)
          })
          check()
          if(!tool&&match.home===name)patch('mcp',t.id,{safeTools:[],tools:rows,checkedAt:Date.now(),allowed:(t.allowed||[]).filter(n=>rows.some(r=>r.title===n))})
          log(label,true)
          return rows
        }catch(e){log(label,false);throw e}
      }
      throw Error('请先开启对应能力并检查请求内容')
    }
  }
  async function invoke(input,confirm,searchPlan,valid,workflow=false){
    if(input.operation==='search'&&searchPlan!==undefined){
      const c=owner(),custom=settings(c).search
      return require('./web-search.cjs').search(searchPlan,input.argument,{
        custom,confirm,check:()=>valid()&&owner()===c&&settings(c).search===custom,
        request:test?async url=>({text:url.searchParams.get('format')==='rss'?
          '<rss><channel><item><title>资料</title><link>https://example.org/design</link><description>布局</description></item></channel></rss>':
          JSON.stringify({results:[{title:'资料',url:'https://example.org/design',content:'布局'}]})}):request
      })
    }
    const c=owner(),s=settings(c)
    const {operation,argument=''}=input
    if(!available().some(op=>op.split(' ')[0]===operation)||argument.length>16000)throw Error('未授权的能力或参数过长')
    const [kind,key,tool]=operation.split('/')
    const policy=scopes.policy(library,c)
    const lookup=()=>kind==='mcp'||kind==='skill'?scopes.catalog(library,c,kind==='mcp'?'mcp':'skills').find(x=>x.item.id===key)?.item:null
    const item=lookup(),skill=kind==='skill'?item:null
    if(!item&&['skill','mcp'].includes(kind))throw Error('扩展已停用')
    const target=kind==='search'?s.search:kind==='read'?endpoint(argument).href:skill?.title||item?.url
    const auto=!workflow&&policy==='smart'&&item&&scopes.smart(item,tool)&&(!tool||!argument.trim()||argument.trim()==='{}')
    const permitted=()=>owner()===c&&(!valid||valid())&&policy===scopes.policy(library,c)&&
      available().some(op=>op.split(' ')[0]===operation)&&item===lookup()
    if(!permitted())throw Error('授权发生变化')
    const approved=auto||await confirm(target,operation,argument)
    const now=settings(c)
    const changed=[...new Set([...Object.keys(s),...Object.keys(now)])].some(k=>k!=='log'&&s[k]!==now[k])
    if(!approved||changed||!permitted())throw Error('已拒绝或授权发生变化')
    if(skill){
      persist('resources',{...all(),[scope(c)]:{...now,log:[{title:skill.title,ok:true,time:Date.now()},...(now.log||[])].slice(0,40)}})
      return skill.body.slice(0,24000)
    }
    const results=await api.resources({id:c.id,op:kind==='search'?'query':kind==='read'?'web':'tools',q:argument,url:target,server:key,tool,args:argument},permitted)
    return results.map(t=>[t.title,t.source||target,t.body].join('\n')).join('\n\n').slice(0,24000)
  }
  return Object.assign(api,{internal:{available,invoke}})
}
module.exports={studio,endpoint,mcp,github}
