const defaults=[
  {enabled:false,text:''},
  {enabled:true,text:'你是一名只读的项目分析助手。根据用户的问题，使用只读工具查找和阅读相关文件，结合实际内容回答。引用文件时注明相对路径和相关行号，区分已确认的事实与推测。不要修改文件或执行命令。信息不足时说明缺少的依据。'},
  {enabled:true,native:true,text:''}
]

function validate(entries){
  if(!Array.isArray(entries)||entries.length!==3)throw Error('系统提示词配置无效')
  return defaults.map((_,mode)=>{
    const item=entries[mode]
    if(typeof item?.enabled!=='boolean'||typeof item.text!=='string'||(mode===2&&typeof item.native!=='boolean'))
      throw Error('系统提示词配置无效')
    const {enabled,text}=item,native=mode===2&&item.native
    if(enabled&&!native&&!text.trim())throw Error('请填写提示词或关闭该模式的系统提示词')
    const value=mode===2?{enabled,native,text}:{enabled,text}
    if(mode&&item.extra!==undefined){
      if(typeof item.extra!=='string'||item.extra.length>100000)throw Error('追加要求无效或超过 10 万字符')
      if(item.extra.trim())value.extra=item.extra
    }
    return value
  })
}

// null delegates to Pi. An empty string explicitly replaces the entire prompt.
function resolve(entries,mode){
  const item=(entries??defaults)[mode]
  if(!item?.enabled)return ''
  return mode===2&&item.native?null:[item.text,item.extra].filter(Boolean).join('\n\n')
}
module.exports={defaults,validate,resolve}
