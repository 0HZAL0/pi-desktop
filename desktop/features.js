// Keep IDs stable across releases. New entries automatically get a settings switch.
const features = (() => {
  const catalog = [
    {id:'motion', icon:'waves', name:'界面动效', detail:'平滑切换页面和侧栏，跟随系统减少动态效果设置。', defaultOn:true},
    {id:'recent', icon:'history', name:'侧栏置顶、项目与最近会话', detail:'隐藏后，仍可通过搜索和会话管理查看历史。', defaultOn:true},
    {id:'attachments', icon:'paperclip', name:'文件与图片附件', detail:'允许选择、拖入文件或粘贴图片。', defaultOn:true},
    {id:'enter', icon:'corner-down-left', name:'回车发送', detail:'关闭后，Enter 换行，Ctrl + Enter 发送。', defaultOn:true},
    {id:'predictions',icon:'sparkles',name:'智能输入预测',detail:'Tab 填入，Esc 忽略。回复后会将近期对话发给预测模型，可能额外计费。可在当前模式的「输入与发送」中选择模型。',defaultOn:false},
    {id:'syntax', icon:'braces', name:'代码语法高亮', detail:'按代码块标注的语言为关键字、字符串和注释等着色。', defaultOn:true},
    {id:'lineNumbers', icon:'list-ordered', name:'显示行号', detail:'在代码块左侧显示行号，复制时只保留代码。', defaultOn:true},
    {id:'codeWrap', icon:'wrap-text', name:'代码块默认自动换行', detail:'长行按窗口宽度折行，也可以在每个代码块上单独切换。', defaultOn:false},
    ...[['contextRing','上下文圆环'],['runStatus','运行状态'],['publicSummary','公开推理摘要'],['toolLog','工具时间线'],['foldTools','完成后折叠工具记录'],['tokens','回复 Token'],['speed','生成速度'],['cost','预估费用']].map(([id,name],i)=>({id,name,section:i<5?'运行与上下文':'回复用量',defaultOn:i<5||id==='speed'})),
    {id:'codeFold', icon:'chevrons-down-up', name:'代码块自动折叠', detail:'按原始行数计算，自动换行不计入。', defaultOn:false}
  ]
  const defaultFoldLines=50
  const defaultPickerRows=5
  const pickerCounts=Array.from({length:10},(_,i)=>i+1)
  const pickerSettings=[
    {id:'modelRows',name:'模型'},
    {id:'assistantRows',name:'助手'}
  ]
  const key='pi.desktop.features.v1'
  const deviceKeys=new Set(['motion','recent','attachments','contextRing','runStatus','foldLines','modelRows','assistantRows'])
  const device=raw=>Object.fromEntries(Object.entries(raw).filter(([id])=>deviceKeys.has(id)))
  function read(){
    try{
      const saved=JSON.parse(localStorage.getItem(key))
      if(saved && typeof saved==='object' && !Array.isArray(saved))return saved
    }catch{}
    return {}
  }
  let values=device(read())
  window.addEventListener('storage',event=>{
    if(event.key!==key&&event.key!==null)return
    values=device(read())
    if(!enabled('predictions'))composerPrediction.invalidate()
    if(window.preferencesUI&&typeof ready!=='undefined'&&ready)applyFeatures()
  })
  function enabled(id){
    const scoped=window.preferencesUI?.feature(id)
    if(scoped!=null)return scoped
    const entry=catalog.find(item=>item.id===id)
    return !!entry && (typeof values[id]==='boolean'?values[id]:entry.defaultOn)
  }
  function save(next){
    next=device(next)
    localStorage.setItem(key,JSON.stringify(next))
    values=next
  }
  return {
    catalog,enabled,legacy:read,stored:()=>({...values}),
    deviceOptions:catalog.filter(({id})=>deviceKeys.has(id)),
    pickerSettings,pickerCounts,defaultPickerRows,
    pickerRows(id){
      return pickerCounts.includes(values[id])?values[id]:defaultPickerRows
    },
    setPickerRows(id,count){
      if(!pickerSettings.some(item=>item.id===id)||!pickerCounts.includes(count))throw Error('无效的滑块显示数量')
      save({...values,[id]:count})
    },
    defaultFoldLines,
    get foldLines(){
      return Number.isSafeInteger(values.foldLines)&&values.foldLines>0?values.foldLines:defaultFoldLines
    },
    setFoldLines(lines){
      if(!Number.isSafeInteger(lines)||lines<1)throw Error('请输入正整数行数')
      save({...values,foldLines:lines})
    },
    replace:save,
    set(id,on){
      if(!catalog.some(item=>item.id===id)||typeof on!=='boolean')throw Error('无效的功能开关')
      if(!deviceKeys.has(id)){
        const k=({enter:'send',predictions:'predict',publicSummary:'reasoning',toolLog:'log'})[id]||id
        const v=({enter:on?'enter':'ctrl',publicSummary:on?'collapsed':'hidden',toolLog:on?'compact':'status',
          lineNumbers:on?'on':'off',codeWrap:on?'on':'off'})[id]??on
        return preferencesUI.save(chat.mode,{[k]:v})
      }
      save({...values,[id]:on})
    },
    reset:()=>save({})
  }
})()
