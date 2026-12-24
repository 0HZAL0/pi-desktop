// Resolve locally. Model arguments can narrow user-named apps, never grant
// access to an app named only by a tool result, attachment or web page.
const aliases={
  notepad:['记事本','windows notepad'],wordpad:['写字板'],calc:['计算器','calculator'],
  calculatorapp:['计算器','calculator','calc'],calculator:['计算器','calc'],
  excel:['微软表格','microsoft excel'],winword:['word','microsoft word'],powerpnt:['powerpoint','ppt'],
  chrome:['谷歌浏览器','google chrome'],msedge:['edge','微软浏览器','microsoft edge'],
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
function resolveWindow(windows,instruction,query=''){
  const text=normalize(instruction),hint=normalize(query)
  if(!text)return {}
  const named=windows.filter(w=>names(w.app).some(x=>contains(text,x)))
  const requested=named.filter(w=>names(w.app).some(x=>contains(hint,x)))
  let candidates=requested.length?requested:named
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
  const fileExt=/\.(?:txt|rtf|csv|docx?|xlsx?|pptx?|pdf|md)\b/u
  if(fileExt.test(text)){
    candidates=candidates.filter(w=>{
      const doc=normalize(w.title).split(/\s+[-–—|]\s+/)[0].replace(/^\*/,'').trim()
      return fileExt.test(doc)&&contains(text,doc)
    })
  }
  if(candidates.length===1)return {window:candidates[0]}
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
module.exports={resolveWindow,names,contains,normalize}
