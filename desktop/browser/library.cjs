const {dialog,shell,app}=require('electron')
const fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {safe,address,shot}=require('./actions.cjs')
const {clean}=require('./page.cjs')
function library({win,tabs,policy,emit,downloads,files,delivery,spaces,selected}){
  const {data,save}=policy
  const transfers=new Map(),closed=[],frames=[]
  let bytes=0
  files.cancel=id=>transfers.get(id)?.cancel()
  function download(event,item,t){
    if(t)t.downloadSeq=(t.downloadSeq||0)+1
    try{
      if(!t||t.view.webContents.isDestroyed())throw Error()
      const url=address(item.getURL())
      const name=path.basename(item.getFilename()).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/[. ]+$/,'')||'download'
      if(/\.(exe|com|bat|cmd|ps1|vbs|scr|lnk|msi|dll|reg|hta|url|js|jar|iso|cpl|pif|wsf|application|chm|scf|sct|docm|xlsm)$/i.test(name)||/[\u202a-\u202e]/.test(name))throw Error('危险文件')
      policy.check(t,'download',url,name+' · '+item.getMimeType())
      const dir=data.directory||app.getPath('downloads')
      const {name:stem,ext}=path.parse(name)
      let target=path.join(dir,name),i=0
      while(fs.existsSync(target)||[...transfers.values()].some(x=>x.getSavePath()===target))
        target=path.join(dir,stem+' ('+(++i)+')'+ext)
      if(data.saveAs){
        if(!t.manual)throw Error('请接管选择保存位置')
        target=dialog.showSaveDialogSync(win,{defaultPath:target})
        if(!target||fs.existsSync(target))throw Error('未选择新文件')
      }
      item.setSavePath(target)
      const entry={id:randomUUID(),time:Date.now(),origin:safe(url),owner:t.owner,tab:t.id,job:t.job?.id,name:path.basename(target),status:'下载中',total:item.getTotalBytes(),received:0}
      files.urls.set(entry.id,url)
      entry.seq=t.downloadSeq
      downloads.unshift(entry)
      transfers.set(entry.id,item)
      item.on('updated',()=>{entry.received=item.getReceivedBytes();emit()})
      item.once('done',(_,status)=>{
        transfers.delete(entry.id)
        entry.status=status==='completed'?'已保存':'已取消或失败'
        if(status==='completed'){
          entry.file=target
          try{entry.ref=files.register(entry.owner,target,'下载',entry.job)}catch{}
        }else entry.error=status
        emit()
      })
      emit()
    }catch(e){
      if(t){
        const id=randomUUID()
        downloads.unshift({id,seq:t.downloadSeq,owner:t.owner,tab:t.id,job:t.job?.id,time:Date.now(),origin:safe(item.getURL()),name:'下载',status:'已阻止',error:clean(e.message)})
        if(e.beforeDispatch)files.urls.set(id,item.getURL())
        emit()
      }
      event.preventDefault()
    }
  }
  function checkpoint(){
    const open=[]
    for(const t of tabs.values()){
      if(!t.persistent||t.view.webContents.isDestroyed())continue
      const url=t.view.webContents.getURL()
      if(!t.restoring&&!/^https?:/.test(url))continue
      open.push({space:t.space,profile:t.profile,active:spaces?.active(t)??(selected?.()===t.id),pinned:t.pinned,
        url:t.restoring?.url||url.split(/[?#]/)[0],review:!!(t.restoring?.review||t.uncertain||t.checkpoint?.changed)})
    }
    data.sessions=[...(spaces?.restore||[]),...open]
    save()
  }
  function trim(){
    while(bytes>data.retention*1024*1024||frames.length>250)bytes-=frames.shift().src.length
  }
  async function record(t,action){
    if(!t.recording||t.manual||t.child||t.dialog||t.capturing||!t.connected||!t.guard||t.cancelled())return
    if(action==='录像'&&t.recording!=='continuous')return
    t.capturing=true
    const epoch=t.epoch
    try{
      const before=await t.eval('capture')
      const img=await t.view.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})
      const after=await t.eval('capture')
      if(JSON.stringify(before)!==JSON.stringify(after))return
      if(img.isEmpty()||t.manual||!t.recording||t.epoch!==epoch||t.cancelled())return
      const src='data:image/jpeg;base64,'+require('./surface.cjs').mask(img,after).resize({width:800}).toJPEG(68).toString('base64')
      if(action==='录像'&&frames.at(-1)?.src===src)return
      const frame={tab:t.id,owner:t.owner,job:t.job?.id,time:Date.now(),action,origin:safe(t.view.webContents.getURL()),src}
      frames.push(frame);delivery.keep(frame)
      bytes+=src.length;trim()
    }catch{}finally{t.capturing=false}
  }
  function discard(id){
    for(let i=frames.length-1;i>=0;i--)if(frames[i].tab===id)bytes-=frames.splice(i,1)[0].src.length
  }
  async function mention(t,a,owner){
    const wc=t.view.webContents,url=address(wc.getURL()),title=wc.getTitle(),epoch=t.epoch
    if(!owner||t.busy||t.picking||t.owner&&owner!==t.owner||a.url!==url||a.title!==title.slice(0,70))throw Error('标签已变化或属于其他任务')
    policy.check(t,'read',url)
    const data={name:'@'+clean(title||safe(url)),origin:safe(url),path:clean(new URL(url).pathname)}
    let before
    if(a.kind!=='tab'){
      if(!t.manual)throw Error('请先接管网页再添加内容')
      const session=Object.create(t)
      session.guard=()=>{if(epoch!==t.epoch||!t.manual||wc.isDestroyed())throw Error('标签已变化')}
      // Reuse the fixed isolated-world reader with a temporary UI-only guard.
      const previous=t.guard
      t.busy=true;t.guard=session.guard
      try{
        await t.connect()
        if(a.kind==='body'){
          const body=await wc.executeJavaScriptInIsolatedWorld(999,[{code:"(document.body?.innerText||'').slice(0,24000)"}])
          session.guard()
          data.text=clean(body)
        }else if(a.kind==='selection')data.text=clean((await t.eval('selection')).text)
        else before='data:image/png;base64,'+(await shot(t,{full:a.kind==='full'})).image
      }finally{
        if(!wc.isDestroyed()&&wc.debugger.isAttached())wc.debugger.detach()
        t.busy=false;t.guard=previous
      }
    }
    if(epoch!==t.epoch||wc.getURL()!==url||wc.getTitle()!==title)throw Error('标签已更新，请重新添加')
    return {id:randomUUID(),tab:t.id,identity:{epoch,title:title.slice(0,70),url},data,before,comment:'请参考此网页'+(before?'截图':a.kind==='body'?'正文':data.text?'选区':'标签')+'。'}
  }
  async function ui(t,a,owner){
    const wc=t?.view.webContents,url=wc?.getURL()
    switch(a.op){
      case 'mention':return mention(t,a,owner)
      case 'policy':policy.rule(url,a.type,a.value);for(const x of tabs.values())x.once?.clear();break
      case 'configure':
        if(['model','vision'].includes(a.key))data[a.key]=String(a.value).slice(0,300)
        if(a.key==='limit')data.limit=Math.max(1,Math.min(4,Number(a.value)||1))
        if(a.key==='retention'){data.retention=Math.max(1,Math.min(64,Number(a.value)||16));trim()}
        if(a.key==='engine'&&['bing','google','baidu'].includes(a.value))data.engine=a.value
        break
      case 'directory':{
        const r=await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']})
        if(!r.canceled)data.directory=r.filePaths[0]
        break
      }
      case 'cancel-download':transfers.get(a.ref)?.cancel();break
      case 'locate-download':{
        const f=downloads.find(x=>x.id===a.ref)?.file
        if(f)shell.showItemInFolder(f)
        break
      }
      case 'external':await policy.external(t,a.target);break
      case 'bookmark':{
        const link=address(url).split(/[?#]/)[0]
        if(a.folder)data.folders[link]=String(a.folder).slice(0,50)
        data.bookmarks=data.bookmarks.includes(link)&&!a.add?data.bookmarks.filter(x=>x!==link):[link,...data.bookmarks.filter(x=>x!==link)].slice(0,200)
        break
      }
      case 'clear-category':
        if(a.key==='history'||a.key==='bookmarks')data[a.key].length=0
        if(a.key==='history')data.dates=[]
        if(a.key==='bookmarks')data.folders={}
        if(a.key==='downloads')for(let i=downloads.length-1;i>=0;i--)if(!transfers.has(downloads[i].id))downloads.splice(i,1)
        if(a.key==='timeline'){discard(t.id);t.records=[]}
        break
      case 'site-clear':{
        const origin=safe(address(url))
        if(dialog.showMessageBoxSync(win,{message:'清除 '+origin+' 的网站数据？',buttons:['取消','清除'],cancelId:0,defaultId:0})===1)
          await t.session.clearStorageData({origin})
        break
      }
      case 'find':if(a.text)wc.findInPage(a.text);else wc.stopFindInPage('clearSelection');break
      case 'zoom':wc.setZoomFactor(Math.min(3,Math.max(.4,wc.getZoomFactor()+a.step)));break
      case 'print':if(t.manual)wc.print({silent:false});break
      case 'pdf':{
        if(!t.manual)throw Error('请先接管页面')
        const {filePath}=await dialog.showSaveDialog(win,{defaultPath:'page.pdf'})
        if(filePath&&wc.getURL()===url){
          const write=require('../save-file.cjs').destination(filePath,{exclusive:true})
          const pdf=await wc.printToPDF({})
          if(wc.isDestroyed()||wc.getURL()!==url)throw Error('页面已变化，请重新导出')
          await write(pdf)
        }
        break
      }
      case 'record':
        if(!owner||t.owner!==owner||t.manual)throw Error('请先将标签交给当前对话')
        if(!t.recording&&dialog.showMessageBoxSync(win,{message:'记录此标签的后台画面？',detail:'可能含私人内容。'+(data.keepFilm?'将在本机加密保存。':'仅保存在当前窗口内存。')+'接管时暂停，交还后恢复。',buttons:['取消','开始'],cancelId:0,defaultId:0})!==1)break
        t.recording=t.recording?false:a.kind==='continuous'?'continuous':'key';break
      case 'timeline':return frames.filter(f=>f.tab===t.id&&f.owner===owner)
      case 'report':{
        const {filePath}=await dialog.showSaveDialog(win,{defaultPath:'browser-report.json'})
        if(filePath)await require('../save-file.cjs').destination(filePath,{exclusive:true})(JSON.stringify({records:t.records,errors:t.errors,checkpoint:t.checkpoint},null,2))
        break
      }
    }
    save();emit()
  }
  return {download,record,discard,checkpoint,closed,ui,frames}
}
module.exports={library}
