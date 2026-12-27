const {zipSync,strToU8}=require('fflate')
const {writeFile}=require('node:fs/promises')
const extensions={javascript:'js',typescript:'ts',python:'py',csharp:'cs',markdown:'md',ruby:'rb',shell:'sh',bash:'sh',powershell:'ps1',rust:'rs',plaintext:'txt',text:'txt',yaml:'yml'}
function prepare(blocks){
  if(!Array.isArray(blocks)||!blocks.length||blocks.length>500)throw Error('请选择 1–500 项')
  let size=0
  const entries=Object.create(null)
  for(const [i,b] of blocks.entries()){
    if(typeof b?.text!=='string'||(size+=Buffer.byteLength(b.text))>32*1024*1024)throw Error('单次导出最多 32 MB')
    const tag=String(b.language||'').toLowerCase()
    const extension=Object.hasOwn(extensions,tag)?extensions[tag]:/^[a-z0-9]{1,12}$/.test(tag)?tag:'txt'
    entries['snippet-'+(i+1)+'.'+extension]=strToU8(b.text)
  }
  const [name]=Object.keys(entries)
  return blocks.length===1?{name,bytes:entries[name]}:{name:'snippets.zip',bytes:zipSync(entries,{level:1})}
}
async function download(win,blocks){
  const {name,bytes}=prepare(blocks)
  const result=await require('electron').dialog.showSaveDialog(win,{title:'导出所选内容',defaultPath:name,properties:['showOverwriteConfirmation']})
  if(result.canceled||!result.filePath)return false
  await writeFile(result.filePath,bytes)
  return true
}
module.exports={prepare,download}
