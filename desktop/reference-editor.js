// Blink wraps mixed scripts faster in bounded runs. Keep graphemes intact.
const draftGraphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'})
function appendDraftText(fragment,value){
  let start=0
  if(value.length>1024){
    const segments=draftGraphemes.segment(value)
    while(start<value.length){
      // Shorter runs help Blink rewrap long mixed-script paragraphs.
      // Keep fewer DOM nodes for short lines and single-script text.
      const sample=value.slice(start,start+1024)
      const mixed=!sample.includes('\n')&&/[a-zA-Z0-9]/.test(sample)&&/[^\x00-\x7f]/.test(sample)
      const step=mixed?192:1024
      if(start+step>=value.length)break
      const {index,segment}=segments.containing(start+step-1)
      const end=index+segment.length
      fragment.append(value.slice(start,end))
      start=end
    }
  }
  if(start<value.length)fragment.append(value.slice(start))
}

function createReferenceEditor(remove,isDirty){
  return bindDraftEditor(refInput,remove,isDirty)
}

// Both editors keep their text nodes across resizes. Offsets count UTF-16
// text, while index distinguishes either side of adjacent file references.
function bindDraftEditor(field,remove,isDirty=()=>false){
  let text='',saved={offset:0,index:0},savedEnd=saved,cards=[]
  // Chromium may insert DIVs on a multiline paste, and uses a trailing
  // BR or a lone final newline as a caret stop. Neither is draft content.
  function* parts(parent=field){
    let i=0
    for(const n of parent.childNodes){
      if(n.nodeName==='DIV'&&!n.attachment){
        yield {n,i,value:i?'\n':''}
        yield* parts(n)
      }else{
        let value=''
        if(n.nodeType===Node.TEXT_NODE)value=n.data==='\n'&&!n.nextSibling?'':n.data
        else if(n.nodeName==='BR'&&n.nextSibling)value='\n'
        yield {n,i,value}
      }
      i++
    }
  }
  function position(node,offset){
    // The resize observer normally asks for the caret at the very end.
    // Its offset is already known, even for a draft with hundreds of runs.
    if(node===field.lastChild&&node.nodeType===Node.TEXT_NODE&&offset===node.length)
      return {offset:text.length,index:cards.length}
    let index=0,length=0
    const stop=node.nodeType===Node.TEXT_NODE?node:node.childNodes[offset]
    for(const {n,value} of parts()){
      if(n===stop)return {offset:length+(n===node?Math.min(value.length,offset):0),index}
      if(n.attachment)index++
      else length+=value.length
      if(!stop&&node!==field&&node.lastChild===n)break
    }
    return {offset:length,index}
  }
  function selection(){
    const s=getSelection()
    if(!s.rangeCount||!field.contains(s.anchorNode)||!field.contains(s.focusNode))return [saved,savedEnd]
    const r=s.getRangeAt(0)
    saved=position(r.startContainer,r.startOffset)
    savedEnd=r.collapsed?saved:position(r.endContainer,r.endOffset)
    return [saved,savedEnd]
  }
  function point({offset,index}){
    let length=0,count=0
    for(const {n,i,value} of parts()){
      if(n.attachment){
        if(length>=offset&&count>=index)return [n.parentNode,i]
        count++
      }else{
        const end=length+value.length
        if(n.nodeName==='BR'&&length===offset&&count>=index)return [n.parentNode,i]
        if(n.nodeName==='DIV'&&length===offset&&value)return [n.parentNode,i]
        if(n.nodeType===Node.TEXT_NODE&&(offset<end||offset===end&&count>=index))
          return [n,Math.max(0,offset-length)]
        length=end
      }
    }
    return [field,field.childNodes.length]
  }
  function place(start,end=start){
    saved=start;savedEnd=end
    if(document.activeElement===field)getSelection().setBaseAndExtent(...point(start),...point(end))
  }
  function at(offset){
    offset=Math.min(text.length,Math.max(0,offset))
    return {offset,index:cards.filter(n=>(n.attachment.offset||0)<=offset).length}
  }
  function render(caret){
    cancelSplit()
    const fragment=document.createDocumentFragment()
    let last=0
    for(const card of cards){
      const pos=Math.min(text.length,card.attachment.offset||0)
      if(pos>last)appendDraftText(fragment,text.slice(last,pos))
      fragment.append(card)
      last=pos
    }
    if(last<text.length)appendDraftText(fragment,text.slice(last))
    if(text.endsWith('\n')&&last<text.length)fragment.append(document.createElement('br'))
    field.replaceChildren(fragment)
    field.toggleAttribute('data-has-text',!!text)
    place(caret)
  }
  // Match the subset used by slash commands, pasted text and draft recovery.
  Object.defineProperties(field,{
    value:{get:()=>text,set(value){
      text=value.replace(/\r\n?/g,'\n')
      render(at(text.length))
    }},
    placeholder:{get:()=>field.ariaPlaceholder,set:value=>{field.ariaPlaceholder=value}},
    readOnly:{get:()=>field.ariaReadOnly==='true',set:value=>{
      if(field.ariaReadOnly!==String(value))field.ariaReadOnly=String(value)
    }},
    selectionStart:{get:()=>selection()[0].offset},
    selectionEnd:{get:()=>selection()[1].offset}
  })
  field.setSelectionRange=(start,end)=>place(at(start),at(end))
  field.select=()=>place({offset:0,index:0},at(text.length))
  field.setRangeText=(value,start,end)=>{
    const left=selection()[0]
    for(const [i,card] of cards.entries()){
      const f=card.attachment,pos=f.offset||0
      if(pos>start||pos===start&&i>=left.index)f.offset=Math.max(start,pos-(end-start))+value.length
    }
    text=text.slice(0,start)+value+text.slice(end)
    render(at(start+value.length))
  }
  field.addEventListener('blur',selection)
  field.addEventListener('focus',()=>place(saved,savedEnd))
  // Native paste can create one very large text node. Keep the original
  // node for Chromium's undo log and restore it before the next edit.
  let splitTimer,composing=false
  const runs=[]
  function cancelSplit(){
    clearTimeout(splitTimer)
    runs.length=0
  }
  function split(){
    if(composing||runs.length)return
    const large=Array.from(parts(),p=>p.n).filter(n=>n.nodeType===Node.TEXT_NODE&&n.length>2048)
    if(!large.length)return
    const range=selection()
    for(const node of large){
      const fragment=document.createDocumentFragment()
      appendDraftText(fragment,node.data)
      const [first,...rest]=fragment.childNodes
      if(!rest.length)continue
      runs.push({node,rest,value:node.data})
      node.data=first.data
      first.remove()
      node.after(fragment)
    }
    place(...range)
  }
  function restoreRuns(){
    clearTimeout(splitTimer)
    if(!runs.length)return
    const range=selection()
    for(const {node,rest,value} of runs){
      node.data=value
      for(const part of rest)part.remove()
    }
    runs.length=0
    place(...range)
  }
  field.addEventListener('compositionstart',()=>{composing=true;restoreRuns()})
  field.addEventListener('compositionend',()=>{
    composing=false
    if(text.length>2048)splitTimer=setTimeout(split,100)
  })
  field.addEventListener('beforeinput',e=>{
    if(field.readOnly)return e.preventDefault()
    const selection=window.getSelection()
    if(!selection?.isCollapsed&&cards.some(n=>isDirty(n.attachment)&&selection?.containsNode(n,true))){
      e.preventDefault()
      note('选区包含尚未应用修改的附件，请先应用修改或移除附件')
      return
    }
    restoreRuns()
  })
  field.addEventListener('input',e=>{
    const current=[]
    text=''
    let large=false
    for(const {n,value} of parts()){
      if(n.attachment){
        n.attachment.offset=text.length
        current.push(n)
      }else{
        text+=value
        if(value.length>2048)large=true
      }
    }
    field.toggleAttribute('data-has-text',!!text)
    if(large&&!e.isComposing&&!composing){
      clearTimeout(splitTimer)
      // A bulk insert should already be segmented before a subsequent drag.
      const bulk=e.data?.length>2048||['insertFromPaste','insertFromDrop','historyRedo','historyUndo'].includes(e.inputType)
      splitTimer=setTimeout(split,bulk?0:100)
    }
    // Selection replacement and cut may remove several chips in one edit.
    const missing=cards.filter(n=>!current.includes(n))
    cards=current
    selection()
    if(missing.length){
      for(const n of missing){
        const i=files.indexOf(n.attachment)
        if(i<0)continue
        if(isDirty(n.attachment))note('已保留尚未应用修改的附件')
        else files.splice(i,1)
      }
      attachments()
    }
  })
  if(!remove)return
  const clear=()=>field.querySelector('.selected')?.classList.remove('selected')
  for(const type of ['input','pointerdown','blur','compositionstart'])field.addEventListener(type,clear)
  field.addEventListener('keydown',e=>{
    if(e.target!==field||e.isComposing||e.keyCode===229||field.readOnly)return
    const backward=e.key==='Backspace'
    if((backward||e.key==='Delete')&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
      const [a,b]=selection()
      const card=cards[a.index-(backward?1:0)]
      if(a===b&&card&&a.offset===(card.attachment.offset||0)){
        e.preventDefault()
        if(e.repeat)return
        if(card.classList.contains('selected'))return remove(card.attachment)
        clear()
        card.classList.add('selected')
        return
      }
    }
    clear()
  })
  function cursor(){
    return input===field?selection()[0]:{offset:input.selectionStart,index:0}
  }
  function show(documents,added){
    const here=cursor(),focused=document.activeElement===input
    const old=cards
    if(!documents.length){
      if(input===field){
        input=plainInput
        input.value=text
        input.setSelectionRange(here.offset,here.offset)
        field.hidden=true;input.hidden=false
        if(focused)input.focus({preventScroll:true})
      }
      cancelSplit()
      field.replaceChildren();cards=[];text=''
      return
    }
    if(input!==field){
      text=input.value
      input.hidden=true;input.value='';field.hidden=false;input=field
    }
    cards=documents.sort((a,b)=>(a.attachment.offset||0)-(b.attachment.offset||0))
    // Parsing completes asynchronously. Updating just the button content avoids
    // resetting the caret or interrupting an in-progress IME composition.
    if(cards.length===old.length&&cards.every((n,i)=>n.attachment===old[i].attachment)){
      cards.forEach((n,i)=>{
        old[i].className=n.className
        old[i].replaceChildren(...n.childNodes)
      })
      cards=old
      return
    }
    const last=cards.findLastIndex(n=>added.includes(n.attachment))
    const index=last>=0?last+1:old.slice(0,here.index).filter(n=>files.includes(n.attachment)).length
    const caret=last>=0?{offset:cards[last].attachment.offset||0,index}:
      old.some(n=>files.includes(n.attachment))?{offset:here.offset,index}:at(text.length)
    render(caret)
    if(focused||last>=0&&!document.querySelector('dialog[open]'))field.focus({preventScroll:true})
    place(caret)
    if(last>=0)cards[last].scrollIntoView({block:'nearest',behavior:'instant'})
  }
  function insertion(replacing){
    const i=replacing?cards.findIndex(n=>n.attachment===replacing):-1
    const {offset,index}=i<0?cursor():{offset:replacing.offset||0,index:i+1}
    return {offset,next:cards[index]?.attachment}
  }
  return {show,insertion}
}
