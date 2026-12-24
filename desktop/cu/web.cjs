const {randomUUID}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const fs=require('node:fs')
const path=require('node:path')
const {fileName}=require('./input.cjs')
const writes=['web_open','web_switch','web_click','web_fill','web_select','web_scroll','web_upload','web_download']
const actions=[...writes,'web_tabs','web_observe','web_wait','web_screenshot']
const browser=app=>/^(chrome|msedge|firefox|brave|vivaldi|opera|chromium)(\.exe)?$/i.test(app||'')
function address(value){
  if(typeof value!=='string'||value.length>1500||!/^https:\/\//i.test(value)||/[\s\\\x00-\x1f]/.test(value))throw Error('请提供完整 HTTPS 地址')
  const u=new URL(value)
  if(u.username||u.password||u.port||u.hash||u.search)throw Error('网址不能含凭据、端口、查询参数或片段')
  return u.href
}
function requested(value,instruction){
  const url=address(value)
  const urls=instruction.match(/https:\/\/[^\s<>"'“”‘’，。；！？、（）【】]+/ig)||[]
  if(!urls.some(token=>{
    try{return address(token.replace(/[.,;)]+$/,''))===url}catch{return false}
  }))throw Error('仅允许打开用户本轮明确提供的 HTTPS 地址')
  return url
}
const limit=25*1024*1024
function checkedFile(file,download){
  fileName(file)
  const info=fs.lstatSync(file,{throwIfNoEntry:false})
  if(download?!!info:!info?.isFile()||info.size>limit)throw Error(download?'请另选未使用的文件名':'请选择不超过 25 MB 的普通文档或图片')
  return file
}
async function saveDownload(download,file,guard){
  checkedFile(file,true)
  const suffix=path.extname(file).toLowerCase()
  if(path.extname(download.suggestedFilename()).toLowerCase()!==suffix)throw Error('文件类型不一致')
  const stream=await download.createReadStream()
  guard()
  const temporary=path.join(path.dirname(file),'.pi-download-'+randomUUID()+'.part')
  const fd=await fs.promises.open(temporary,'wx')
  let size=0
  try{
    try{
      for await(const chunk of stream){
        guard()
        size+=chunk.length
        if(size>limit)throw Error('文件过大')
        await fd.writeFile(chunk)
      }
    }finally{await fd.close()}
    if(!size)throw Error('下载为空')
    guard()
    await fs.promises.copyFile(temporary,file,fs.constants.COPYFILE_EXCL)
    return size
  }finally{
    await fs.promises.unlink(temporary).catch(()=>{})
  }
}

// This function is serialized by Playwright. No selector, expression or
// executable code is accepted from the model. Never expose input values.
function describeElement(node){
  const tag=node.localName,type=node.type||''
  const role=node.getAttribute('role')||({a:'link',button:'button',textarea:'textbox',select:'combobox',
    input:type==='checkbox'?'checkbox':type==='radio'?'radio':type==='file'?'file':'textbox'})[tag]||tag
  const name=(node.getAttribute('aria-label')||node.labels?.[0]?.innerText||node.innerText||node.placeholder||node.title||node.alt||'')
    .replace(/\s+/g,' ').trim().slice(0,160)
  const blocked=node.matches(':disabled,[aria-disabled=true]')||node.closest('[inert],[aria-hidden=true]')||
    node.autocomplete?.match(/password|one-time-code|cc-/i)||type==='password'||type==='hidden'||!node.isConnected
  const actions=[]
  if(!blocked){
    if(type==='file')actions.push('web_upload')
    else if(tag==='select'&&!node.multiple)actions.push('web_select')
    else if(tag==='textarea'||tag==='input'&&['text','search','url','tel','email','number'].includes(type)){
      if(!node.readOnly)actions.push('web_fill')
    }else{
      actions.push('web_click')
      if(tag==='a'||tag==='button')actions.push('web_download')
    }
  }
  const options=tag==='select'?Array.from(node.options).filter(o=>!o.disabled).slice(0,20).map(o=>o.label.slice(0,80)):undefined
  return {tag,type,role,name,actions,options,id:String(node.id||'').slice(0,80),href:tag==='a'?String(node.href):''}
}
const token=()=>randomUUID().slice(0,12)
function session(chromium,guard){
  let instance,active,generation=0
  const pages=new Map(),refs=new Map()
  function invalidate(){
    generation++
    for(const item of refs.values())void item.node.dispose().catch(()=>{})
    refs.clear()
  }
  async function close(){
    invalidate()
    pages.clear()
    await instance?.close().catch(()=>{})
  }
  function trusted(tab){
    if(!tab||tab.page.isClosed())throw Error('标签已关闭')
    const url=new URL(tab.page.url())
    if(url.origin!==tab.origin||url.username||url.password)throw Error('页面已离开授权站点')
    return tab.page
  }
  async function checkPage(tab){
    const page=trusted(tab)
    if(await page.locator('input[type=password]:visible,input[autocomplete=one-time-code]:visible,input[autocomplete^="cc-"]:visible').count())
      throw Error('敏感表单需要用户处理')
    guard()
    return trusted(tab)
  }
  async function open(url){
    if(pages.size>=8)throw Error('标签数已达上限')
    if(!instance)instance=await chromium.launch({channel:'msedge',headless:true,chromiumSandbox:true,
      env:Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)']
        .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))})
    guard()
    const context=await instance.newContext({acceptDownloads:true,serviceWorkers:'block',locale:'zh-CN',viewport:{width:1280,height:800}})
    try{
      const origin=new URL(url).origin
      const page=await context.newPage()
      const tab={id:token(),page,origin}
      page.setDefaultTimeout(4000)
      page.setDefaultNavigationTimeout(14000)
      context.on('page',other=>{if(other!==page)void other.close().catch(()=>{})})
      page.on('dialog',dialog=>{tab.blocked=true;void dialog.dismiss().catch(()=>{})})
      page.on('download',d=>{if(!tab.saving)void d.cancel().catch(()=>{})})
      page.on('close',()=>{pages.delete(tab.id);if(active===tab){active=undefined;invalidate()}})
      page.on('framenavigated',frame=>{if(active===tab&&frame===page.mainFrame())invalidate()})
      await context.route('**/*',route=>{
        let allowed=false
        try{
          const req=route.request(),target=new URL(req.url())
          allowed=target.protocol==='https:'&&!target.username&&!target.password&&
            (!req.isNavigationRequest()||target.origin===origin&&req.frame()===page.mainFrame())
        }catch{}
        return (allowed?route.continue():route.abort()).catch(()=>{})
      })
      guard()
      await page.goto(url,{waitUntil:'domcontentloaded'})
      trusted(tab)
      pages.set(tab.id,tab)
      active=tab
    }catch(e){await context.close().catch(()=>{});throw e}
  }
  async function observe(query=''){
    invalidate()
    const tab=active,page=await checkPage(tab),url=page.url(),version=generation
    const needle=query.trim().toLowerCase()
    const snapshot=await page.evaluateHandle(()=>{
      const nodes=[]
      for(const n of document.querySelectorAll('a[href],button,input,textarea,select,[role=button],[role=link],[role=checkbox],[role=tab]')){
        if(n.getClientRects().length&&getComputedStyle(n).visibility==='visible')nodes.push(n)
        if(nodes.length>=160)break
      }
      return nodes
    })
    const entries=await snapshot.getProperties()
    await snapshot.dispose()
    const items=[]
    try{
      for(const handle of entries.values()){
        if(items.length===80)break
        const node=handle.asElement()
        if(!node)continue
        const meta=await node.evaluate(describeElement)
        if(!meta.actions.length||needle&&![meta.name,meta.id,meta.role].some(v=>v.toLowerCase().includes(needle)))continue
        const ref=token()
        refs.set(ref,{tab,url,node,meta,version})
        const {role,id,name,actions,options}=meta
        items.push({role,id,name,actions,options,ref})
      }
      const content=await page.evaluate(needle=>{
        const raw=document.body?.innerText||'',text=raw.slice(0,120000)
        if(!needle)return {text:text.slice(0,4500),incomplete:raw.length>4500}
        const pos=text.toLowerCase().indexOf(needle)
        return {text:pos<0?'':text.slice(Math.max(0,pos-300),pos+1900),incomplete:raw.length>text.length}
      },needle)
      const title=(await page.title()).slice(0,180)
      await checkPage(tab)
      if(version!==generation||page.url()!==url)throw Error('页面已变化')
      return {tab:tab.id,origin:tab.origin,title,activeTitle:title,text:content.text,items,truncated:content.incomplete||entries.size>=160||items.length===80}
    }catch(e){invalidate();throw e}
    finally{
      const kept=new Set([...refs.values()].map(v=>v.node))
      for(const handle of entries.values())if(!kept.has(handle))void handle.dispose().catch(()=>{})
    }
  }
  async function run(input){
    const {action,ref,query,text,file}=input
    let dispatched=false
    try{
      guard()
      if(action==='web_tabs'){
        const tabs=[]
        for(const tab of pages.values())tabs.push({ref:tab.id,origin:tab.origin,title:(await trusted(tab).title()).slice(0,180),selected:active===tab})
        return {tabs,items:[]}
      }
      if(action==='web_open'){
        invalidate()
        dispatched=true
        await open(address(input.url))
      }else if(action==='web_switch'){
        const tab=pages.get(ref)
        trusted(tab)
        invalidate()
        dispatched=true
        // Select the Playwright page without activating a desktop window.
        active=tab
      }else if(action==='web_screenshot'){
        const tab=active,page=await checkPage(tab),url=page.url()
        if(page.frames().length!==1)throw Error('含嵌套页面')
        const image=await page.screenshot({type:'png',timeout:5000})
        await checkPage(tab)
        if(page.url()!==url||image.length>4500000)throw Error('截图已过期或过大')
        return {image:image.toString('base64'),width:image.readUInt32BE(16),height:image.readUInt32BE(20),origin:tab.origin,items:[]}
      }else if(action==='web_scroll'){
        const page=await checkPage(active)
        if(input.tab!==active.id||!['up','down'].includes(input.direction))throw Error('请核对受管标签和滚动方向')
        invalidate()
        dispatched=true
        await page.evaluate(sign=>window.scrollBy(0,sign*Math.round(window.innerHeight*0.8)),input.direction==='up'?-1:1)
        await delay(200)
      }else if(action!=='web_observe'){
        const saved=refs.get(ref)
        if(!saved||saved.tab!==active||!saved.meta.actions.includes(action))
          return {error:'网页引用过期或不支持此动作，请重新 web_observe',dispatched:false}
        const tab=active,page=await checkPage(tab),node=saved.node
        const verify=()=>{
          guard()
          if(active!==tab||generation!==saved.version||trusted(tab).url()!==saved.url)throw Error('标签已变化')
        }
        if(JSON.stringify(await node.evaluate(describeElement))!==JSON.stringify(saved.meta)||!await node.isVisible()||!await node.isEnabled())
          throw Error('网页元素已变化')
        if(action==='web_fill'&&(typeof text!=='string'||text.length>1500||/[\x00-\x1f]/.test(text)))throw Error('输入内容无效')
        if(action==='web_select'&&(!saved.meta.options.includes(text)||
          !await node.evaluate((el,label)=>Array.from(el.options).filter(o=>o.label===label&&!o.disabled).length===1,text)))
          throw Error('选项无法唯一匹配')
        if(action==='web_upload'||action==='web_download')checkedFile(file,action==='web_download')
        verify()
        refs.delete(ref)
        dispatched=true
        try{
          if(action==='web_fill')await node.fill(text,{timeout:1500})
          else if(action==='web_select')await node.selectOption({label:text},{timeout:1500})
          else if(action==='web_upload')await node.setInputFiles(file,{timeout:1500})
          else if(action==='web_download'){
            tab.saving=true
            try{
              const [download]=await Promise.all([page.waitForEvent('download',{timeout:8000}),node.click({timeout:1500})])
              try{
                if(new URL(download.url()).origin!==tab.origin)throw Error('下载来源已变化')
                tab.bytes=await saveDownload(download,file,verify)
              }finally{await download.delete().catch(()=>{})}
            }finally{tab.saving=false}
          }else await node.click({timeout:1500})
        }finally{void node.dispose().catch(()=>{});invalidate()}
        await delay(220)
      }
      if(active?.blocked){active.blocked=false;throw Error('需手动处理对话框')}
      const result=await observe(query)
      if(action==='web_download')result.savedBytes=active.bytes
      return {...result,dispatched}
    }catch{
      invalidate()
      return {items:[],dispatched,uncertain:dispatched,error:dispatched?
        '浏览器未能核实结果，请检查页面、弹窗或下载状态，不要重放。':'无法核实受管页面或控件，请重新观察。敏感页面需手动处理。'}
    }
  }
  return {run,invalidate,close}
}
module.exports={actions,writes,browser,requested,checkedFile,session}
