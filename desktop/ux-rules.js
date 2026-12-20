// Shared pure rules for the composer, transcript and model menus.
const uxRules=(()=>{
  function searchModels(items,value){
    const query=value.trim().toLowerCase()
    if(!query)return items
    const words=query.split(/\s+/),first=[],rest=[]
    for(const item of items){
      const {id,name,provider,group,publisher,suggestion}=item
      if(id.toLowerCase()===query){first.push(item);continue}
      const haystack=[id,name,provider,group,publisher,suggestion].join(' ').toLowerCase()
      if(words.every(word=>haystack.includes(word)))rest.push(item)
    }
    return first.concat(rest)
  }
  function undo(files,restore=false){
    const groups=[['新增','删除','将删除本轮新增的','undoDelete'],['修改','还原','将还原修改前的内容','revertFiles'],['删除','重建','将重建本轮删除的','undoRecreate']]
      .map(([status,verb,label,kind])=>({verb,label,kind,names:files.filter(t=>t.status===status).map(t=>t.name)}))
      .filter(g=>g.names.length)
    if(groups.length===1){
      const {kind,label,names}=groups[0]
      return {kind,detail:names.map(name=>label+' '+name).join('\n')}
    }
    return {kind:restore?'mixedRestore':'mixedUndo',danger:groups.some(g=>g.kind==='undoDelete'),
      summary:'将'+groups.map(g=>g.verb+' '+g.names.length+' 个文件').join('、'),
      detail:groups.map(g=>g.verb+'　'+g.names.join('\n　　　')).join('\n')}
  }
  function canTurnOff(model){
    return model?.thinkingControl!=='fixed'&&model?.review?.mode!=='fixed'&&model?.thinkingLevelMap?.off!==null&&
      [model?.supportedLevels,model?.levels].every(list=>!Array.isArray(list)||list.includes('off'))
  }
  function effortLevels(model,levels=model?.levels){
    if(!model||model.reasoning===false||!Array.isArray(levels))return []
    return levels.filter(l=>l==='off'?canTurnOff(model):
      ['low','medium','high','xhigh','max'].includes(l)&&model.thinkingLevelMap?.[l]!==null)
  }
  function layout(question,parts){
    return {v:1,question:question.length,files:parts.filter(t=>!t.image).map(t=>({name:t.name,length:t.body.length})),
      images:parts.filter(t=>t.image).map(t=>t.name)}
  }
  // Offsets are UTF-16 code units. Never infer a boundary from user-authored text.
  function split(text,map){
    const full={question:text,items:[]}
    if(map?.v!==1||!Number.isSafeInteger(map.question)||map.question<0||map.question>text.length||
      !Array.isArray(map.files)||!Array.isArray(map.images)||map.files.length+map.images.length>32)return full
    const valid=name=>typeof name==='string'&&name.length>0&&name.length<=32768
    if(!map.images.every(valid))return full
    let pos=map.question
    const items=[]
    for(const t of map.files){
      if(!valid(t?.name)||!Number.isSafeInteger(t.length)||t.length<0)return full
      const header='\n\n附件 '+t.name+'\n'
      if(!text.startsWith(header,pos))return full
      pos+=header.length
      if(t.length>text.length-pos)return full
      items.push({name:t.name,body:text.slice(pos,pos+t.length)})
      pos+=t.length
    }
    return pos===text.length?{question:text.slice(0,map.question),items}:full
  }
  function join(question,items){
    return question+items.map(t=>'\n\n附件 '+t.name+'\n'+t.body).join('')
  }
  const sameContext=(a,b)=>a&&b&&a.mode===b.mode&&a.folder===b.folder&&(a.assistantId||'')===(b.assistantId||'')
  function loss(drafts,saved){
    let text=0,attachments=0
    for(const [id,draft] of drafts){
      if(draft.text&&saved(id)!==draft.text)text++
      attachments+=draft.files.filter(f=>!f.duplicate).length
    }
    return [text&&text+' 份未保存的文字草稿',attachments&&attachments+' 个待发附件'].filter(Boolean).join('、')
  }
  return {searchModels,undo,split,join,layout,canTurnOff,effortLevels,sameContext,loss}
})()
if(typeof module!=='undefined')module.exports=uxRules
