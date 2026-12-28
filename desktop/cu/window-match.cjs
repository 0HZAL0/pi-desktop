// Resolve locally. Model arguments can narrow user-named apps, never grant
// access to an app named only by a tool result, attachment or web page.
const aliases={
  notepad:['记事本','windows notepad'],wordpad:['写字板'],calc:['计算器','calculator'],
  calculatorapp:['计算器','calculator','calc'],calculator:['计算器','calc'],
  excel:['微软表格','microsoft excel'],winword:['word','microsoft word'],powerpnt:['powerpoint','ppt'],
  chrome:['谷歌浏览器','google chrome'],msedge:['edge','微软浏览器','microsoft edge'],
  brave:['brave browser'],vivaldi:['vivaldi browser'],opera:['opera browser'],chromium:['chromium browser'],
  firefox:['火狐','火狐浏览器'],code:['vscode','vs code','visual studio code'],
  weixin:['微信','wechat'],wechat:['微信','weixin'],dingtalk:['钉钉'],
  feishu:['飞书','lark'],explorer:['文件资源管理器','资源管理器','file explorer'],
  mspaint:['画图','paint'],systemsettings:['系统设置','windows 设置'],
  'notepad++':['notepad++'],photoshop:['adobe photoshop'],wps:['wps文字'],et:['wps表格']
}
const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
const stem=s=>normalize(s).split(/[\\/]/).at(-1).replace(/\.exe$/,'')
function contains(text,name){
  if(!name||name.length<2)return false
  if(!text.includes(name))return false
  const escaped=name.replace(/[.*+?^$()|[\]\\{}]/g,'\\$&')
  return new RegExp('(?<![a-z0-9_+])'+escaped+'(?![a-z0-9_+])','u').test(text)
}
function names(app){
  const key=stem(app)
  // Avoid common short process names matching ordinary prose.
  const direct=['code','et','applicationframehost','electron'].includes(key)?[key+'.exe']:[key]
  return direct.concat(Object.hasOwn(aliases,key)?aliases[key]:[])
}
const fileExt=/\.(?:txt|rtf|csv|docx?|xlsx?|pptx?|pdf|md)\b/iu
function documentNames(text,labels){
  // A dash, dot or plus is part of the basename. Quoted names and paths
  // can contain spaces. Keep ambiguous prefixes instead of guessing a suffix.
  const docs=new Set()
  let start=0
  for(const ext of text.matchAll(new RegExp(fileExt.source,'giu'))){
    const end=ext.index+ext[0].length
    if(!/^(?:$|[\s,，。;；!！?？"”’'」》、]|\.(?:\s|$)|\p{Script=Han})/u.test(text.slice(end)))continue
    const before=text.slice(start,ext.index)
    const part=before.split(/[\\/"“‘「《,，;；:：!！?？。、\n]/u).at(-1)
    let base=part.trim()
    if(part!==before&&/^[，,。；;]$/u.test(before.at(-part.length-1)))base=base.replace(/^(?:读取当前|查看当前|打开文件)\s+/u,'')
    if(part===before){
      // Strip application context only once, never words inside the name.
      const app=labels.find(label=>contains(base,label))
      if(app){
        const index=base.indexOf(app)
        const rest=base.slice(index+app.length)
        const separator=/^(?:里的|中的|的|\s*(?:刚才|打开|当前|选中)?的\s+|\s+)/u.exec(rest)
        if(separator&&(!index||/[\s\p{Script=Han}]/u.test(base[index-1])))
          base=rest.slice(separator[0].length).trim()
      }else base=base.replace(/^(?:\p{Script=Han}+|\b(?:in|file|open|edit))\s+/iu,'')
    }
    if(base)docs.add(base+ext[0])
    start=end
  }
  return docs
}
// A document after an explicit switch belongs to the destination application.
// Keep the full instruction for unknown targets and ambiguous transitions.
function documentScope(text,query){
  const hint=normalize(query)
  if(!hint||!fileExt.test(text))return text
  const parts=text.split(/(?:。|；|;|\n)\s*(?:然后|再)?切(?:换)?到\s*/u)
  if(parts.length!==2||fileExt.test(parts[0])||!fileExt.test(parts[1]))return text
  const [first,second]=parts.map(normalize)
  if(!contains(first,hint)||contains(second,hint))return text
  const dest=second.replace(/^(?:已经|已)?打开的\s*/u,'')
  const target=Object.keys(aliases).find(app=>names(app).some(label=>dest.startsWith(label)&&contains(dest,label)))
  if(!target||names(target).some(label=>contains(first,label)))return text
  return parts[0]
}
function withoutSource(text,file){
  if(!file)return text
  const escaped=file.replace(/[.*+?^$()|[\]\\{}]/g,'\\$&')
  // Remove a single source name, never a suffix of a different document.
  const match=new RegExp('(?<![a-z0-9_.+-])'+escaped+'(?![a-z0-9_.+-])','iu').exec(text)
  if(!match)return text
  const before=text.slice(0,match.index)
  // If the only occurrence is on the destination side, keep the constraint.
  const targetFirst=/(?:向|往|在|到).+(?:中|里|内)\s*拖(?:入|放|进)\s*$/u.test(before)
  if(!targetFirst&&/拖(?:动|拽|放)?(?:到|至|进|入|给|往)|\b(?:drag|drop)\b.*\b(?:to|into|onto)\b/iu.test(before))return text
  return before+' '+text.slice(match.index+match[0].length)
}
function resolveWindow(windows,instruction,query='',{dragSourceWindow=false}={}){
  const text=normalize(instruction),hint=normalize(query)
  if(!text)return {}
  const named=windows.filter(w=>names(w.app).some(x=>contains(text,x)))
  if(!named.length&&['浏览器','browser',''].includes(hint)&&/(?:浏览器|\bbrowser\b)/i.test(text)&&
     !Object.keys(aliases).some(app=>names(app).some(x=>contains(text,x)))){
    const browsers=windows.filter(w=>require('./web.cjs').browser(w.app))
    if(browsers.length===1&&!fileExt.test(text))return {window:browsers[0]}
    return {choose:true}
  }
  const requested=named.filter(w=>names(w.app).some(x=>contains(hint,x)))
  let candidates=requested.length?requested:named
  const titleOnly=!candidates.length
  if(!candidates.length){
    // A browser page titled "记事本" must not stand in for a missing app.
    if(Object.keys(aliases).some(app=>names(app).some(x=>contains(text,x))))return {choose:true}
    candidates=windows.filter(w=>{
      const title=normalize(w.title)
      return title.length>=4&&text.includes(title)&&hint===title
    })
    if(!candidates.length)return {}
  }
  if(hint&&!requested.length&&(!text.includes(hint)||!candidates.some(w=>normalize(w.title).includes(hint))))return {choose:true}
  // An explicit file name must not silently fall back to a different document.
  if(fileExt.test(text)){
    const labels=[...new Set(candidates.flatMap(w=>names(w.app)))].sort((a,b)=>b.length-a.length)
    const docs=documentNames(instruction.toLowerCase(),labels)
    candidates=candidates.filter(w=>{
      // In Explorer the source is a list item, not the window caption.
      if(dragSourceWindow&&stem(w.app)==='explorer')return true
      const doc=String(w.title||'').toLowerCase().split(/\s+[-–—|]\s+/)[0].replace(/^\*/,'').trim()
      return docs.has(doc)
    })
    return candidates.length===1?{window:candidates[0]}:{choose:true}
  }
  if(candidates.length===1)return titleOnly?{window:candidates[0],titleOnly:true}:{window:candidates[0]}
  // Application aliases are shared by every instance, so never use one
  // as a title fragment when breaking a tie.
  const exact=candidates.filter(w=>{
    const title=normalize(w.title)
    const doc=title.split(/\s+[-–—|]\s+/)[0].replace(/^\*/,'').trim()
    return title.length>=4&&text.includes(title)||doc.length>=3&&contains(text,doc)||
      !requested.length&&hint.length>=3&&text.includes(hint)&&title.includes(hint)
  })
  return exact.length===1?{window:exact[0]}:{choose:true}
}
module.exports={documentScope,resolveWindow,names,contains,normalize,fileExt,withoutSource}
