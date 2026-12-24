const {dialog,shell,app}=require('electron')
const fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {safe,address,shot}=require('./actions.cjs')
const {clean}=require('./page.cjs')
function library({win,tabs,policy,emit,downloads}){
  const {data,save}=policy
  const transfers=new Map(),closed=[],frames=[]
  let bytes=0
  function download(event,item,t){
    try{
      if(!t||t.view.webContents.isDestroyed())throw Error()
      const url=address(item.getURL())
      const name=path.basename(item.getFilename()).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/[. ]+$/,'')||'download'
      policy.check(t,'download',url,name+' · '+item.getMimeType())
      const dir=data.directory||app.getPath('downloads')
      const {name:stem,ext}=path.parse(name)
      let target=path.join(dir,name),i=0
      while(fs.existsSync(target)||[...transfers.values()].some(x=>x.getSavePath()===target))
        target=path.join(dir,stem+' ('+(++i)+')'+ext)
      item.setSavePath(target)
      const entry={id:randomUUID(),name:path.basename(target),status:'下载中',total:item.getTotalBytes(),received:0}
      downloads.unshift(entry)
      transfers.set(entry.id,item)
      item.on('updated',()=>{entry.received=item.getReceivedBytes();emit()})
      item.once('done',(_,status)=>{
        transfers.delete(entry.id)
        entry.status=status==='completed'?'已保存':'已取消或失败'
        if(status==='completed')entry.file=target
        emit()
      })
      emit()
    }catch{event.preventDefault()}
  }
  function checkpoint(){
    data.sessions=[...tabs.values()].filter(t=>t.persistent&&!t.view.webContents.isDestroyed()&&/^https?:/.test(t.view.webContents.getURL())).map(t=>({
      profile:t.profile,url:t.view.webContents.getURL().split(/[?#]/)[0],pinned:t.pinned,review:!!(t.uncertain||t.checkpoint?.changed)}))
    save()
  }
  function trim(){
    while(bytes>data.retention*1024*1024||frames.length>250)bytes-=frames.shift().src.length
  }
  async function record(t,action){
    if(!t.recording||t.manual||t.capturing||!t.connected||!t.guard||t.cancelled())return
    t.capturing=true
    const epoch=t.epoch
    try{
      await t.eval('capture')
      const img=await t.view.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})
      await t.eval('capture')
      if(img.isEmpty()||t.manual||!t.recording||t.epoch!==epoch||t.cancelled())return
      const src='data:image/jpeg;base64,'+img.resize({width:800}).toJPEG(68).toString('base64')
      if(action==='录像'&&frames.at(-1)?.src===src)return
      frames.push({tab:t.id,time:Date.now(),action,origin:safe(t.view.webContents.getURL()),src})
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
        if(a.kind==='selection')data.text=clean((await t.eval('selection')).text)
        else before='data:image/png;base64,'+(await shot(t,{full:a.kind==='full'})).image
      }finally{
        if(!wc.isDestroyed()&&wc.debugger.isAttached())wc.debugger.detach()
        t.busy=false;t.guard=previous
      }
    }
    if(epoch!==t.epoch||wc.getURL()!==url||wc.getTitle()!==title)throw Error('标签已更新，请重新添加')
    return {id:randomUUID(),tab:t.id,identity:{epoch,title:title.slice(0,70),url},data,before,comment:'请参考此网页'+(before?'截图':data.text?'选区':'标签')+'。'}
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
        data.bookmarks=data.bookmarks.includes(link)?data.bookmarks.filter(x=>x!==link):[link,...data.bookmarks].slice(0,200)
        break
      }
      case 'clear-category':
        if(a.key==='history'||a.key==='bookmarks')data[a.key].length=0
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
        if(filePath&&wc.getURL()===url)await fs.promises.writeFile(filePath,await wc.printToPDF({}),{flag:'wx'})
        break
      }
      case 'record':
        if(!t.recording&&dialog.showMessageBoxSync(win,{message:'记录此标签的后台画面？',detail:'可能含私人内容。仅保存在当前窗口内存，接管时停止。',buttons:['取消','开始'],cancelId:0,defaultId:0})!==1)break
        t.recording=!t.recording;break
      case 'timeline':return frames.filter(f=>f.tab===t.id)
      case 'report':{
        const {filePath}=await dialog.showSaveDialog(win,{defaultPath:'browser-report.json'})
        if(filePath)await fs.promises.writeFile(filePath,JSON.stringify({records:t.records,errors:t.errors,checkpoint:t.checkpoint},null,2),{flag:'wx'})
        break
      }
    }
    save();emit()
  }
  return {download,record,discard,checkpoint,closed,ui}
}
module.exports={library}
