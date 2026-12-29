const fs=require('node:fs/promises')
const path=require('node:path')
const {zipSync}=require('fflate')
function prepare(items){
  if(!Array.isArray(items)||!items.length||items.length>100)throw Error('请选择 1–100 张图片')
  let total=0
  const names=new Set()
  return items.map(({name,src})=>{
    if(typeof src!=='string'||(total+=src.length)>89500000)throw Error('本次图片导出超过 64 MB')
    const match=/^data:image\/(png|jpeg|gif|webp);base64,/.exec(src)
    if(!match)throw Error('不支持的图片格式')
    const bytes=Buffer.from(src.slice(match[0].length),'base64')
    const kind=match[1],ext=kind==='jpeg'?'jpg':kind
    const valid={png:bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a',jpeg:bytes[0]===255&&bytes[1]===216,
      gif:/^GIF8[79]a/.test(bytes.subarray(0,6).toString()),webp:bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'}
    if(!valid[kind])throw Error('图片数据与格式不匹配')
    let stem=String(name||'').replace(/\.[^.]+$/,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,100).trim().replace(/[ .]+$/,'')||'图片'
    if(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem))stem='_'+stem
    let file=stem+'.'+ext
    for(let i=2;names.has(file.toLowerCase());i++)file=stem+' ('+i+').'+ext
    names.add(file.toLowerCase())
    return {file,bytes}
  })
}
async function save(dir,{file,bytes}){
  const {name,ext}=path.parse(file)
  for(let i=1;i<=1000;i++){
    try{return await fs.writeFile(path.join(dir,i===1?file:name+' ('+i+')'+ext),bytes,{flag:'wx'})}
    catch(e){if(e.code!=='EEXIST')throw e}
  }
  throw Error('同名文件过多，请另选目录')
}
async function download(win,{items,op}){
  const {dialog,nativeImage,clipboard}=require('electron')
  const rows=prepare(items)
  if(op==='copy'){
    const image=nativeImage.createFromBuffer(rows[0].bytes)
    if(image.isEmpty())throw Error('图片无法复制')
    clipboard.writeImage(image)
    return true
  }
  if(op==='directory'){
    const r=await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']})
    if(r.canceled)return false
    await require('./save-file.cjs').selectedDirectory(r.filePaths[0]).run(async(dir,verify)=>{
      for(const row of rows){verify();await save(dir,row)}
    })
    return true
  }
  if(op!=='zip'&&(op!=='save'||rows.length!==1))throw Error('请选择导出方式')
  const result=await dialog.showSaveDialog(win,{defaultPath:op==='zip'?'图片.zip':rows[0].file,properties:['showOverwriteConfirmation']})
  if(result.canceled||!result.filePath)return false
  const write=require('./save-file.cjs').destination(result.filePath,{exclusive:true})
  const bytes=op==='zip'?zipSync(Object.fromEntries(rows.map(r=>[r.file,r.bytes])),{level:0}):rows[0].bytes
  await write(bytes)
  return true
}
module.exports={prepare,save,download}
