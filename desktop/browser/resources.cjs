const {randomUUID,createHash}=require('node:crypto')
const {nativeImage,dialog}=require('electron')
const {writeFile}=require('node:fs/promises')
const path=require('node:path')
const {safe}=require('./actions.cjs')
const {locationOf}=require('./diagnostics.cjs')
function install(t,assets,policy,win){
  const wc=t.view.webContents
  const list=()=>[...assets].map(([ref,{mime,origin,size,element,url}])=>({ref,mime,origin,size,element,path:locationOf(url).path}))
  t.resource=async a=>{
    if(!['assets','manifest','export_assets','export_asset','thumbnail'].includes(a.action))return
    const url=wc.getURL(),epoch=t.epoch
    await policy.ask(t,'debug',url)
    if(a.action==='assets'){
      const {found}=await t.eval('resources')
      for(const item of found){
        const x=[...assets.values()].find(x=>x.url&&x.url===item.url)
        if(x)x.element=item.tag
        else if(item.svg&&assets.size<160){
          const ref=createHash('sha256').update(item.svg).digest('hex')
          assets.set(ref,{origin:safe(url),mime:'image/svg+xml',inline:item.svg,size:Buffer.byteLength(item.svg),element:'svg'})
        }
      }
      return {assets:list().filter(x=>!a.text||x.mime.includes(a.text))}
    }
    const selected=a.action==='manifest'?[{manifest:true,origin:safe(url),mime:'application/json'}]:(a.refs||[a.ref]).slice(0,20).map(id=>assets.get(id))
    if(!selected.length||selected.some(x=>!x))throw Error('资源引用失效')
    const thumb=a.action==='thumbnail'
    for(const origin of new Set(selected.map(x=>x.origin)))await policy.ask(t,'export',origin,'导出当前页面已加载的资源，共 '+selected.length+' 项',!thumb)
    let dir=policy.data.directory||require('electron').app.getPath('downloads')
    if(!thumb&&!t.job){
      const r=await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']})
      if(!r.filePaths.length)throw Error('已取消')
      dir=r.filePaths[0]
    }
    const refs=[]
    for(const x of selected){
      t.guard()
      if(epoch!==t.epoch||x.size>12000000)throw Error('资源已过期或过大')
      let bytes
      if(x.manifest)bytes=Buffer.from(JSON.stringify(list(),null,2))
      else if(x.inline)bytes=Buffer.from(x.inline)
      else{
        const r=await t.command('Network.getResponseBody',{requestId:x.requestId})
        if(r.body.length>16000000)throw Error('资源过大')
        bytes=Buffer.from(r.body,r.base64Encoded?'base64':'utf8')
      }
      t.guard()
      if(epoch!==t.epoch)throw Error('页面已变化')
      if(thumb){
        if(!/^image\/(png|jpeg|webp)$/.test(x.mime)||bytes.length>3000000)throw Error('此格式不支持缩略图')
        const img=nativeImage.createFromBuffer(bytes)
        if(img.isEmpty())throw Error('图片不可用')
        return {image:img.resize({width:200}).toPNG().toString('base64')}
      }
      const ext=({'image/png':'png','image/jpeg':'jpg','image/svg+xml':'svg','image/webp':'webp','image/gif':'gif','text/css':'css','application/pdf':'pdf','application/json':'json','font/woff2':'woff2','font/woff':'woff','font/ttf':'ttf'})[x.mime]||'bin'
      const file=path.join(dir,'pi-'+randomUUID()+'.'+ext)
      await writeFile(file,bytes,{flag:'wx'})
      refs.push(t.files.register(t.owner,file,'导出',t.job?.id))
    }
    return {saved:refs.length,refs}
  }
}
module.exports={install}
