const fs=require('node:fs')
const path=require('node:path').win32
const {shortcut,parse}=require('./shortcuts.cjs')
const clipboard=['copy','cut','paste','paste_plain']
const actions=['hotkey','type_text','open_file','save_file','save_as',...clipboard]
const supported=/\.(?:txt|md|csv|tsv|log|json|rtf|docx|xlsx|pptx|pdf|png|bmp|jpe?g|webp|odt|ods|odp)$/i
function fileName(file){
  if(typeof file!=='string'||file.length>250||!/^[a-z]:\\[^:*?"<>|\x00-\x1f]+$/i.test(file)||path.normalize(file)!==file||
    !supported.test(file)||file.split('\\').some(part=>/[ .]$/.test(part)||/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part))||
    /\\(?:windows|system32|startup|start menu|program files(?: \(x86\))?|\.ssh|\.git|\.vscode)\\/i.test(file))
    throw Error('需要本地文档或图片的完整路径，不接受命令、网络路径、程序或系统目录')
  return file
}
function authorized(file,instruction){
  const value=instruction.replaceAll('/','\\').toLowerCase(),target=file.toLowerCase()
  const index=value.indexOf(target)
  return index>=0&&!/[a-z0-9_\\:]/i.test(value[index-1]||'')&&!/[.a-z0-9_\\-]/i.test(value[index+target.length]||'')
}
function saveRequested(instruction){
  const text=instruction.normalize('NFKC').replace(/[’‘]/g,"'")
  // Apply the same veto before both the picker and the Ctrl+S shortcut.
  const save=/(?:另存|保存|\bsave\b|ctrl\s*\+\s*(?:shift\s*\+\s*)?s\b)/i
  if(!save.test(text))return false
  const denied=/(?:不(?:要|许|用|必|得|能|可以|允许|希望|需要|应该|想)|勿|(?<![识分区类特])别|禁止|无需|无须|避免|严禁|取消|没让|\b(?:not|never|don't|dont|without|avoid)\b)/i
  return !text.split(/[,。;!?、\n]|\.(?=\s|$)/u).some(clause=>{
    const negation=denied.exec(clause)
    if(negation&&save.test(clause.slice(negation.index+negation[0].length)))return true
    return /不\s*(?:(?:再|自动|直接|原地|立即|按下?|使用)\s*)*(?:另存|保存|ctrl\s*\+\s*(?:shift\s*\+\s*)?s\b)/i.test(clause)
  })
}
function inPlaceRequested(instruction){
  // Only explicit current-document saves may map to Ctrl+S. A missing path
  // (including a model dropping the destination) otherwise opens the picker.
  const text=instruction.normalize('NFKC')
  // A later, explicit open command owns its path. Keep all other paths
  // (including a destination in the next clause) as a veto on Ctrl+S.
  const saveText=text.replace(/(?:(?:然后|再|随后)打开|\bthen\s+open)\s*["“']?[a-z]:[\\/]/gi,'')
  if(/(?:保存|\bsave\b|ctrl\s*\+\s*s\b)[\s\S]*(?:[a-z]:[\\/]|一份|新路径|新名称)/i.test(saveText))return false
  if(/另存|副本|备份|新文件|保留原|不(?:要)?覆盖|保存\s*(?:到|为|至)|ctrl\s*\+\s*shift\s*\+\s*s\b|\bsave\s+(?:as|to|into)\b|\b(?:copy|backup)\b|(?:don't|do not|never) overwrite/i.test(text))return false
  return /(?:原地保存|保存(?:当前|这个|原)(?:文件|文档|工作簿|表格)|\bsave (?:in place|(?:the )?(?:current|original) (?:document|file|workbook))\b|ctrl\s*\+\s*s\b)(?=\s*(?:$|[，,。.;；！!]|然后|并|后))/i.test(text)
}
async function prepare({action,text,keys,path:requested},instruction,choose){
  if(action==='hotkey')return shortcut(keys||text)
  if(clipboard.includes(action)){
    if(action==='cut'&&(!/剪切|剪下|\bcut\b|ctrl\s*\+\s*x\b/i.test(instruction)||
      /(?:不要|禁止|不许|别)(?:再|自动)?剪|(?:don't|do not|never) cut/i.test(instruction)))
      throw Error('剪切需要明确指令，请使用复制')
    if(keys){
      const mapped=parse(keys)
      if(mapped.action===action)return mapped.codes
    }
    return {copy:'17+67',cut:'17+88',paste:'17+86',paste_plain:'17+16+86'}[action]
  }
  if(action==='type_text'){
    if(typeof text!=='string'||!text.length||text.length>1500||/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(text))
      throw Error('输入需为不超过 1500 字的单行普通文字')
    return text
  }
  const save=action==='save_file'||action==='save_as'
  if(save&&!saveRequested(instruction))
    throw Error('请用户明确要求保存当前文档')
  if(action==='save_file'&&!requested&&inPlaceRequested(instruction))return ''
  let file=requested?fileName(requested.replaceAll('/','\\')):''
  if(!file||!authorized(file,instruction)){
    file=await choose(save)
    if(!file)throw Error('用户取消文件选择')
    fileName(file)
  }
  const info=fs.lstatSync(file,{throwIfNoEntry:false})
  if(save&&info)throw Error('目标已存在，请另选新文件名，避免覆盖')
  if(!save&&!info?.isFile())throw Error('找不到本地普通文件')
  if(!fs.statSync(path.dirname(file),{throwIfNoEntry:false})?.isDirectory())throw Error('目录不存在')
  return file
}
module.exports={actions,clipboard,prepare,shortcut,parse,fileName,authorized}
