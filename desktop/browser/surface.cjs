const {randomUUID}=require('node:crypto')
const {safe}=require('./actions.cjs')
const {clean}=require('./page.cjs')
function install(t,emit){
  const wc=t.view.webContents
  // Electron 45 opens an OS message box in parallel with the CDP notification.
  // Replace only the built-in handler on this newly created Pi view. Keep
  // disableDialogs enabled so an incompatible Electron upgrade fails closed.
  const handlers=wc.listeners('-run-dialog')
  let respond
  if(handlers.length===1){
    wc.off('-run-dialog',handlers[0])
    wc.on('-run-dialog',(info,callback)=>{
      if(t.dialog||typeof info.messageText!=='string')return callback(false,'')
      respond=callback
      t.onDialog({type:info.dialogType,message:info.messageText},true)
    })
    wc.on('-cancel-dialogs',()=>{
      if(!respond)return
      respond=null;clearTimeout(t.dialogTimer);t.dialog=null;emit()
    })
    wc.once('destroyed',()=>{respond=null;clearTimeout(t.dialogTimer)})
  }
  t.onDialog=(p,native=false)=>{
    if(!native&&handlers.length===1&&p.type!=='beforeunload')return
    const ref=randomUUID(),now=Date.now()
    const sensitive=/支付|登录|删除|发送|提交|身份|密码|购买|授权|付款|转账|delete|pay|send|submit|password|purchase|sign.in|token|allow|confirm order/i.test(p.message)
    const repeated=now-(t.lastDialog||0)<1000
    t.lastDialog=now
    t.dialog={ref,type:p.type,message:clean(p.message).slice(0,320),manual:sensitive||p.type==='beforeunload'||p.type==='prompt'}
    t.status='等待处理网页对话框'
    t.dialogWake?.({dialog:t.dialog})
    emit()
    clearTimeout(t.dialogTimer)
    t.dialogTimer=setTimeout(()=>{if(t.dialog?.ref===ref)void t.answer({ref,checked:false},true).catch(()=>{})},repeated?10:90000)
  }
  t.answer=async(a,user=false)=>{
    if(!t.dialog||a.ref!==t.dialog.ref||t.dialog.manual&&!user)throw Error('请用户核实网页对话框')
    if(!user&&a.checked&&t.dialog.type!=='alert')await t.policy.ask(t,'write',wc.getURL(),t.dialog.message,true)
    if(a.ref!==t.dialog?.ref)throw Error('网页对话框已变化')
    const accept=a.checked===true,promptText=user?String(a.text||'').slice(0,500):''
    if(respond){
      const callback=respond
      respond=null
      callback(accept,promptText)
    }else await t.command('Page.handleJavaScriptDialog',{accept,promptText})
    if(t.dialog&&a.ref!==t.dialog.ref)return {answered:true}
    clearTimeout(t.dialogTimer);t.dialog=null;t.uncertain=true;t.status='请核实结果';emit()
    return {answered:true}
  }
  async function frames(){
    const {frameTree}=await t.command('Page.getFrameTree'),rows=[]
    function walk(node,depth){
      for(const x of node.childFrames||[]){
        const {id,url,loaderId}=x.frame
        if(/^https?:/.test(url)&&!/login|payment|captcha|challenge|oauth|checkout|verify|secure/i.test(url))
          rows.push({id,origin:safe(url),loader:loaderId,depth})
        walk(x,depth+1)
      }
    }
    walk(frameTree,1)
    return rows
  }
  t.frameGuard=async()=>{
    const f=t.child
    if(!f||!(await frames()).some(x=>x.id===f.id&&x.loader===f.loader&&x.origin===f.origin))throw Error('嵌套页面已更新，请返回主页面')
    await t.policy.ask(t,'read',f.origin)
  }
  t.surface=async a=>{
    if(a.action==='dialog')return {dialog:t.dialog||null}
    if(a.action==='answer_dialog')return t.answer(a)
    if(t.dialog)return {dialog:t.dialog}
    if(a.action==='frames')return {frames:(await frames()).map(({id,origin,depth})=>({ref:id,origin,depth}))}
    if(a.action==='frame'){
      const f=a.ref&&(await frames()).find(x=>x.id===a.ref)
      if(a.ref&&!f)throw Error('不可访问此嵌套页面')
      if(f&&f.origin!==safe(wc.getURL()))await t.policy.ask(t,'read',f.origin,'读取嵌套站点 '+f.origin,true)
      t.child=f||null;t.context=t.prefix=t.frame=t.previous=null
      return {selected:f?.origin||safe(wc.getURL())}
    }
    if(t.child){
      if(['screenshot','viewport','device','responsive','accessibility','attach_files','drop_files','webmcp','invoke','drag'].includes(a.action))throw Error('请切回主页面后使用该操作')
      await t.frameGuard()
    }
  }
  t.translate=async p=>{
    if(!t.child)return p
    const {backendNodeId}=await t.command('DOM.getFrameOwner',{frameId:t.child.id})
    const {model}=await t.command('DOM.getBoxModel',{backendNodeId})
    const box=model.content,v=await t.eval('view')
    if(box[1]!==box[3]||box[0]!==box[6]||t.child.depth!==1)throw Error('复杂变换或深层跨域页面，请手动操作')
    const x=box[0]+p.x*(box[2]-box[0])/v.width,y=box[1]+p.y*(box[5]-box[1])/v.height
    const hit=await t.command('DOM.getNodeForLocation',{x:Math.round(x),y:Math.round(y)})
    if(hit.frameId!==t.child.id&&hit.backendNodeId!==backendNodeId)throw Error('嵌套页面被遮挡')
    return {x,y}
  }
}
function difference(a,b,width,height){
  if(!a||a.length!==b.length)return null
  let left=width,top=height,right=-1,bottom=-1,n=0
  for(let y=0;y<height;y+=2)for(let x=0;x<width;x+=2){
    const i=4*(y*width+x)
    if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])<60)continue
    left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);n++
  }
  if(n<12||right-left<2)return {unchanged:true}
  const x=Math.max(0,left-12),y=Math.max(0,top-12)
  return {x,y,width:Math.min(width,right+14)-x,height:Math.min(height,bottom+14)-y}
}
function delta(t,data,width,height,enabled){
  if(width*height>4000000)return
  const {nativeImage}=require('electron')
  const img=nativeImage.createFromBuffer(Buffer.from(data,'base64'))
  const prev=t.screen
  t.screen={data,width,height}
  if(!enabled||!prev||prev.width!==width||prev.height!==height)return
  const rect=difference(nativeImage.createFromBuffer(Buffer.from(prev.data,'base64')).toBitmap(),img.toBitmap(),width,height)
  if(rect?.unchanged)return {unchanged:true}
  if(rect&&rect.width*rect.height<width*height*.65)return {offset:rect,image:img.crop(rect).toPNG().toString('base64')}
}
function mask(img,info){
  if(!info?.masks?.length)return img
  const {width,height}=img.getSize()
  if(!info.width||!info.height)throw Error('无法安全遮挡画面')
  const pixels=img.toBitmap(),sx=width/info.width,sy=height/info.height
  if(pixels.length!==width*height*4)throw Error('无效画面')
  for(const r of info.masks){
    const x=Math.max(0,Math.floor(r.x*sx)-3),end=Math.min(width,Math.ceil((r.x+r.width)*sx)+3)
    if(end<=x)continue
    for(let y=Math.max(0,Math.floor(r.y*sy)-3);y<Math.min(height,Math.ceil((r.y+r.height)*sy)+3);y++)
      pixels.fill(Buffer.from([40,40,40,255]),4*(y*width+x),4*(y*width+end))
  }
  return require('electron').nativeImage.createFromBitmap(pixels,{width,height})
}
module.exports={install,difference,delta,mask}
