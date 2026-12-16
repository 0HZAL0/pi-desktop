// Keep IDs stable across releases. New entries automatically get a settings switch.
const features = (() => {
  const catalog = [
    {id:'motion', icon:'waves', name:'界面动效', detail:'平滑切换页面和侧栏，跟随系统减少动态效果设置。', defaultOn:true},
    {id:'tips', icon:'sparkles', name:'首页快捷提示', detail:'在输入框下方显示写作、学习等快捷入口。', defaultOn:true},
    {id:'recent', icon:'history', name:'侧栏置顶、项目与最近会话', detail:'隐藏后，仍可通过搜索和会话管理查看历史。', defaultOn:true},
    {id:'attachments', icon:'paperclip', name:'文件与图片附件', detail:'允许选择、拖入文件或粘贴图片。', defaultOn:true},
    {id:'enter', icon:'corner-down-left', name:'回车发送', detail:'关闭后，Enter 换行，Ctrl + Enter 发送。', defaultOn:true},
    {id:'copy', icon:'copy', name:'复制回答', detail:'在每条回答下方显示一键复制按钮。', defaultOn:true}
  ]
  const key='pi.desktop.features.v1'
  let values={}
  try {
    const saved=JSON.parse(localStorage.getItem(key))
    if(saved && typeof saved==='object' && !Array.isArray(saved))values=saved
  } catch { /* Fall back to defaults for unreadable preferences. */ }
  function enabled(id){
    const entry=catalog.find(item=>item.id===id)
    return !!entry && (typeof values[id]==='boolean'?values[id]:entry.defaultOn)
  }
  function save(next){
    localStorage.setItem(key,JSON.stringify(next))
    values=next
  }
  return {
    catalog,enabled,
    replace:save,
    set(id,on){
      if(!catalog.some(item=>item.id===id)||typeof on!=='boolean')throw Error('无效的功能开关')
      save({...values,[id]:on})
    },
    reset:()=>save({})
  }
})()
