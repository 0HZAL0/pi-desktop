// Shared pure rules for the composer, transcript and model menus.
const uxRules=(()=>{
  const modelNames=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
  function orderedModels(items,manual=false){
    if(manual)return items.slice()
    return items.slice().sort((a,b)=>modelNames.compare(a.name||a.id,b.name||b.id)||modelNames.compare(a.id,b.id))
  }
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
  // Keep only the local source pointer. Do not place titles or ids in the prompt.
  function quoteRef(value){
    if(!value||typeof value.id!=='string'||!/^[0-9a-f-]{36}$/i.test(value.id)||
      ![0,1,2].includes(value.mode)||typeof value.key!=='string'||value.key.length>512||
      !/^(user|assistant):[0-9]+(?::[^|\s]+|#\d+)?(?:\|v:\d+-\d+)?$/.test(value.key))return
    return {id:value.id,mode:value.mode,key:value.key}
  }
  function layout(question,parts,draft=question){
    const trimmed=draft.trim()
    const shift=trimmed?Math.max(0,question.indexOf(trimmed))-draft.indexOf(trimmed):0
    const files=parts.filter(t=>!t.image).map(t=>{
      const entry={name:t.name,length:t.body.length}
      if(t.originalTarget||t.pdfOriginal)entry.pdfOriginal=true
      if(t.citations?.length)entry.citations=t.citations
      const ref=quoteRef(t.quote?{...t.quote.source,key:t.quote.key}:t.quoteRef)
      if(ref)entry.quoteRef=ref
      if(Number.isSafeInteger(t.size)&&t.size>=0)entry.size=t.size
      if(Number.isSafeInteger(t.offset))entry.offset=Math.max(0,Math.min(question.length,t.offset+shift))
      return entry
    })
    const images=parts.filter(t=>t.image).map(t=>t.name)
    const map={v:1,question:question.length,files,images}
    if(parts.some(t=>t.file))map.reuse=parts.map(t=>!!(t.file&&(!t.private||t.allowReuse)&&!t.sessionOnly&&!t.pathOnly&&!t.media&&!t.originalTarget&&!t.citations?.length))
    // File text and image blocks travel separately. Only local history needs their visual order.
    if(files.length&&images.length)map.order=parts.map(t=>t.image?'i':'f').join('')
    return map
  }
  function orderedParts(items,pictures,order){
    if(typeof order!=='string'||order.length!==items.length+pictures.length||
      !/^[fi]+$/.test(order)||order.split('i').length!==pictures.length+1)return [...items,...pictures]
    let file=0,image=0
    return Array.from(order,c=>c==='i'?pictures[image++]:items[file++])
  }
  function mention(path){
    if(typeof path!=='string'||!path||path.length>32768||/["\u0000-\u001f\u007f-\u009f]/u.test(path))
      throw Error('文件路径包含不支持的字符')
    return /\s/u.test(path)?'@"'+path+'"':'@'+path
  }
  function inline(question,files){
    let pos=0,text=''
    for(const f of files.filter(t=>t.path).sort((a,b)=>a.offset-b.offset)){
      const at=f.offset??0
      text+=question.slice(pos,at)
      if(text&&!/\s$/u.test(text))text+=' '
      text+=mention(f.path)
      if(at<question.length&&!/\s/u.test(question[at]))text+=' '
      pos=at
    }
    return text+question.slice(pos)
  }
  // Only the path-bearing question goes into the user message. Selected text
  // lives in the verified local custom entry, outside provider history.
  function compose(question,parts,draft=question){
    const map=layout(question,parts,draft),extra=[]
    let i=0
    for(const t of parts){
      if(t.image)continue
      const entry=map.files[i++]
      if(t.path)Object.assign(entry,{path:t.path,body:t.body,offset:entry.offset??0})
      else extra.push(t)
      if(t.pathOnly)entry.pathOnly=true
    }
    const projected=inline(question,map.files)
    if(projected!==question){
      map.plain=question
      map.question=projected.length
    }
    return {message:join(projected,extra),attachmentLayout:map}
  }
  // The SDK appends conversion/resize notes after all user and attachment text.
  function imageHints(s,count){
    if(!count||!s.startsWith('\n\n')||s.length>count*512)return false
    const lines=s.slice(2).split('\n')
    return lines.length<=2*count&&lines.every(line=>
      /^\[Image: original \d+x\d+, displayed at \d+x\d+\. Multiply coordinates by \d+\.\d{2} to map to original image\.\]$/.test(line)||
      /^\[Image converted from image\/[\w.+-]+ to image\/[\w.+-]+\.\]$/.test(line))
  }
  // Offsets are UTF-16 code units. Never infer a boundary from user-authored text.
  function split(text,map){
    const full={question:text,items:[]}
    if(map?.v!==1||!Number.isSafeInteger(map.question)||map.question<0||map.question>text.length||
      !Array.isArray(map.files)||!Array.isArray(map.images)||map.files.length+map.images.length>32)return full
    const valid=name=>typeof name==='string'&&name.length>0&&name.length<=32768
    if(!map.images.every(valid))return full
    let pos=map.question
    const question=map.plain??text.slice(0,pos)
    if(typeof question!=='string'||question.length>pos)return full
    const items=[]
    for(const t of map.files){
      if(!valid(t?.name)||!Number.isSafeInteger(t.length)||t.length<0)return full
      if(t.pathOnly&&(!valid(t.path)||t.body!==''||t.path.startsWith('pi-attachment:/')))return full
      if(t.path!==undefined){
        if(typeof map.plain!=='string'||typeof t.body!=='string'||t.body.length!==t.length||
          !Number.isSafeInteger(t.offset)||t.offset<0||t.offset>question.length)return full
        try{mention(t.path)}catch{return full}
        const item={name:t.name,path:t.path,body:t.body,offset:t.offset}
        if(t.pdfOriginal)item.pdfOriginal=true
        if(t.pathOnly)item.pathOnly=true
        if(Number.isSafeInteger(t.size)&&t.size>=0)item.size=t.size
        if(Array.isArray(t.citations))item.citations=t.citations
        if(t.quoteRef)item.quoteRef=quoteRef(t.quoteRef)
        items.push(item)
        continue
      }
      const header='\n\n附件 '+t.name+'\n'
      if(!text.startsWith(header,pos))return full
      pos+=header.length
      if(t.length>text.length-pos)return full
      const item={name:t.name,body:text.slice(pos,pos+t.length)}
      if(Array.isArray(t.citations))item.citations=t.citations
      if(t.quoteRef)item.quoteRef=quoteRef(t.quoteRef)
      if(Number.isSafeInteger(t.size)&&t.size>=0)item.size=t.size
      if(Number.isSafeInteger(t.offset)&&t.offset>=0&&t.offset<=map.question)item.offset=t.offset
      items.push(item)
      pos+=t.length
    }
    if(pos!==text.length&&!imageHints(text.slice(pos),map.images.length))return full
    if(inline(question,items)!==text.slice(0,map.question))return full
    return {question,items}
  }
  function join(question,items){
    return question+items.map(t=>'\n\n附件 '+t.name+'\n'+t.body).join('')
  }
  const sameContext=(a,b)=>a&&b&&a.mode===b.mode&&a.folder===b.folder&&(a.assistantId||'')===(b.assistantId||'')
  function loss(drafts,recoverable){
    let attachments=0,texts=0
    for(const [id,draft] of drafts){
      if(draft.text&&!recoverable(id,draft.text))texts++
      attachments+=draft.files.filter(f=>!f.duplicate).length
    }
    return [texts?texts+' 份未保存的文字草稿':'',attachments?attachments+' 个待发附件':''].filter(Boolean).join('、')
  }
  // The SDK and the recovery journal both store plain text. Keep the choice
  // visible on each message through pause, reorder, edits and recovery.
  const searchLabels={search:'本次搜索',skip:'本次不搜索',compare:'本次多源核对'}
  function queueText(text,key){
    return Object.hasOwn(searchLabels,key)?'【'+searchLabels[key]+'】\n'+text.trim():text.trim()
  }
  function queueChoice(text){
    for(const [key,label] of Object.entries(searchLabels)){
      const prefix='【'+label+'】\n'
      if(text.startsWith(prefix))return {key,text:text.slice(prefix.length)}
    }
    return {text}
  }
  return {queueText,queueChoice,orderedModels,searchModels,undo,split,join,layout,compose,mention,imageHints,orderedParts,canTurnOff,effortLevels,sameContext,loss}
})()
if(typeof module!=='undefined')module.exports=uxRules
