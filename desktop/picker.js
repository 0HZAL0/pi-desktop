const get=id=>document.getElementById(id)
const box=get('picker'),address=get('path'),find=get('find'),entries=get('entries')
const accept=get('accept'),message=get('message')
const selected=new Set()
let config,folderOnly,backup,single,current,loading=false,submitting=false,sequence=0
let droppedFolder,acceptLabel
document.body.classList.toggle('dark',localStorage.theme==='dark')
function row(name,icon,click){
  const b=document.createElement('button')
  const label=document.createElement('span')
  label.textContent=name
  b.dataset.tip=name
  b.append(lucide.createElement(lucide.icons[icon]),label)
  b.onclick=click
  return b
}
function update(error){
  message.textContent=error||(loading?'正在读取…':folderOnly?'打开目标目录后，选择此文件夹':selected.size?'已选 '+selected.size+' 个文件 · 可跨目录选择':'文本、源码和图片 · 合计不超过 '+config.limitMB+' MB')
  if(!error&&!loading&&config.kind==='attachments'&&!selected.size)message.textContent='文档、源码、图片和媒体 · 合计不超过 '+config.limitMB+' MB'
  if(!error&&!loading&&config.kind==='sound')message.textContent=selected.size?'已选择一个音频文件':'MP3、WAV、OGG、FLAC · 不超过 10 MB'
  if(!error&&!loading&&config.kind==='avatar')message.textContent=selected.size?'已选择一张图片':'PNG、JPG、WebP、GIF · 不超过 '+config.limitMB+' MB'
  if(!error&&!loading&&backup)message.textContent=selected.size?[...selected][0].split('\\').pop():'请选择 .'+(config.kind==='assistant'?'json':config.kind)+' 文件'
  if(folderOnly){
    accept.textContent=droppedFolder?(config.kind==='destination'?'导出到选中目录':'使用选中项'):acceptLabel
    if(droppedFolder&&!error&&!loading)message.textContent='已选中 '+droppedFolder.split('\\').pop()
  }
  message.classList.toggle('error',!!error)
  accept.disabled=submitting||loading||(folderOnly?(!current||address.value!==current.dir):!selected.size)
  get('up').disabled=!current||current.parent===current.dir||loading
}
function render(){
  const frag=document.createDocumentFragment()
  const q=find.value.toLowerCase()
  for(const item of current?.entries||[]){
    if(!item.name.toLowerCase().includes(q))continue
    const full=current.dir.replace(/\\$/,'')+'\\'+item.name
    if(item.dir){
      const b=row(item.name,'Folder',()=>browse(full))
      b.className='directory'
      if(full===droppedFolder)b.setAttribute('aria-pressed','true')
      frag.append(b)
    }else{
      const b=row(item.name,/\.(png|jpe?g|gif|webp)$/i.test(item.name)?'Image':'FileText',event=>{
        if(event.detail>1&&selected.has(full))return
        entries.querySelector('.located')?.classList.remove('located')
        if(selected.has(full))selected.delete(full)
        else{
          if(single)selected.clear()
          selected.add(full)
        }
        if(single){render();update();return}
        mark()
        update()
      })
      function mark(){
        const chosen=selected.has(full)
        b.setAttribute('aria-pressed',String(chosen))
        b.querySelector('.check')?.remove()
        if(chosen){
          const check=lucide.createElement(lucide.icons.Check)
          check.classList.add('check')
          b.append(check)
        }
      }
      mark()
      frag.append(b)
    }
  }
  if(!frag.childElementCount){
    const p=document.createElement('p')
    p.textContent=q?'没有匹配的项目':folderOnly?'没有子文件夹，可选择当前目录':'没有支持的文件或子文件夹'
    frag.append(p)
  }
  entries.replaceChildren(frag)
  entries.scrollTop=0
}
async function browse(dir,files){
  if(submitting)return
  const id=++sequence
  loading=true
  if(!files)address.value=dir
  entries.inert=true
  update()
  const result=await (files?window.pick('drop',files):window.pick('browse',dir))
    .catch(()=>({error:'无法打开该目录，请重新选择'}))
  if(id!==sequence||!box.open)return
  loading=false
  entries.inert=false
  if(result.error){
    address.value=current?.dir||dir||config.start
    update(result.error)
    address.select()
    return
  }
  const changed=current&&current.dir!==result.dir
  current=result
  droppedFolder=null
  if(files){
    if(single)selected.clear()
    if(folderOnly&&result.directory&&result.located)droppedFolder=result.dir.replace(/\\$/,'')+'\\'+result.located
    if(!folderOnly)for(const file of result.files)selected.add(file)
  }
  address.value=current.dir
  address.scrollLeft=address.scrollWidth
  find.value=''
  for(const b of get('places').children)b.classList.toggle('selected',b.dataset.dir===current.dir)
  render()
  if(result.located){
    const target=Array.from(entries.children).find(b=>b.dataset.tip===result.located)
    target?.classList.add('located')
    target?.scrollIntoView({block:'center'})
  }
  if(changed)motion.reveal(entries,5,185)
  update(files&&!folderOnly&&!result.directory&&!result.located?'已打开所在目录，当前选择器不支持该文件类型':'')
}
function enableDrop(){
  const clear=()=>box.classList.remove('drag-over')
  document.ondragenter=document.ondragover=e=>{
    e.preventDefault()
    if(submitting||!e.dataTransfer.types.includes('Files'))return
    e.dataTransfer.dropEffect='copy'
    box.classList.add('drag-over')
  }
  document.ondragleave=e=>{if(!e.relatedTarget)clear()}
  document.ondrop=e=>{
    e.preventDefault()
    clear()
    const files=Array.from(e.dataTransfer.files)
    if(files.length)browse(null,['files','attachments'].includes(config.kind)?files:files.slice(0,1))
  }
}
async function init(){
  config=await window.pick('init')
  if(config.kind==='link'||config.kind==='project'){
    const approved=await ask(config.kind,config.kind==='project'?config.start:config.url)
    window.pick(approved?'accept':'cancel')
    return
  }
  folderOnly=config.kind==='folder'||config.kind==='destination'
  backup=['assistant','piconfig','pichat'].includes(config.kind)
  single=backup||config.kind==='sound'||config.kind==='avatar'
  if(backup||config.kind==='destination'){
    get('symbol').dataset.lucide=backup?'file-up':'folder-open'
    get('pick-title').textContent=backup?'选择备份文件':'选择导出目录'
    accept.textContent=backup?'预览备份':'导出到此处'
    if(config.kind==='assistant'){
      get('pick-title').textContent='选择助手 JSON 文件'
      accept.textContent='预览助手'
    }
  }else if(config.kind==='avatar'){
    get('symbol').dataset.lucide='image'
    get('pick-title').textContent='选择头像'
    accept.textContent='使用图片'
  }else if(config.kind==='sound'){
    get('symbol').dataset.lucide='music'
    get('pick-title').textContent='选择提示音'
    accept.textContent='使用提示音'
  }else if(config.kind==='knowledge'){
    get('symbol').dataset.lucide='library'
    get('pick-title').textContent='导入本地资料'
    accept.textContent='导入所选文档'
  }else if(!folderOnly){
    get('symbol').dataset.lucide='paperclip'
    get('pick-title').textContent='添加附件'
    accept.textContent='添加所选文件'
  }
  acceptLabel=accept.textContent
  enableDrop()
  lucide.createIcons()
  const shortcuts=[['工作目录','FolderOpen'],['用户目录','House'],['桌面','Monitor'],['文档','FileText'],['下载','Download'],['图片','Image']]
  const locations=[config.start,...config.locations]
  shortcuts.forEach(([label,ico],i)=>{
    const dir=locations[i]
    const b=row(label,ico,()=>browse(dir))
    b.dataset.tip=b.dataset.dir=dir
    get('places').append(b)
  })
  get('address').onsubmit=e=>{
    e.preventDefault()
    if(document.activeElement===find)return
    browse(address.value.trim().replace(/^"|"$/g,''))
  }
  address.oninput=()=>update()
  get('up').onclick=()=>browse(current.parent)
  find.oninput=()=>{droppedFolder=null;render();update()}
  // The main process owns the overlay. Do not wait for a dialog animation frame.
  get('dismiss').onclick=get('cancel').onclick=()=>window.pick('cancel')
  box.onclose=()=>window.pick('cancel')
  accept.onclick=async()=>{
    submitting=true
    update()
    const result=await window.pick('accept',folderOnly?(droppedFolder||current.dir):[...selected])
    if(result?.audio){
      try{
        const decoder=new OfflineAudioContext(1,1,22050)
        await decoder.decodeAudioData(new Uint8Array(result.audio).buffer)
        return window.pick('decoded')
      }catch{
        result.error='无法播放该音频，请选择其他文件'
      }
    }
    submitting=false
    if(result?.error)update(result.error)
  }
  box.showModal()
  browse(config.start)
}
init()
