// Plain drafts use the native textarea. With files, the browser lays out real
// non-editable spans among text nodes. Offsets count only UTF-16 text, while
// index distinguishes the caret on either side of adjacent file references.
function createReferenceEditor(remove){
  const field=refInput
  let text='',saved={offset:0,index:0},cards=[]
  const nodes=()=>Array.from(field.childNodes)
  const content=n=>n.nodeType===Node.TEXT_NODE?n.data:n.nodeName==='BR'&&n.nextSibling?'\n':''
  function position(node,offset){
    let index=0,length=0
    for(const [i,n] of nodes().entries()){
      if(node===field&&i===offset)break
      if(n===node){
        if(n.nodeType===Node.TEXT_NODE)length+=offset
        break
      }
      if(n.attachment)index++
      else length+=content(n).length
    }
    return {offset:length,index}
  }
  function selection(){
    const s=getSelection()
    if(!s.rangeCount||!field.contains(s.anchorNode)||!field.contains(s.focusNode))return [saved,saved]
    const r=s.getRangeAt(0)
    saved=position(r.startContainer,r.startOffset)
    return [saved,r.collapsed?saved:position(r.endContainer,r.endOffset)]
  }
  function point({offset,index}){
    let length=0,count=0
    for(const [i,n] of nodes().entries()){
      if(n.attachment){
        if(length>=offset&&count>=index)return [field,i]
        count++
      }else{
        const end=length+content(n).length
        if(n.nodeType===Node.TEXT_NODE&&(offset<end||offset===end&&count>=index))
          return [n,Math.max(0,offset-length)]
        length=end
      }
    }
    return [field,field.childNodes.length]
  }
  function place(start,end=start){
    saved=start
    if(document.activeElement===field)getSelection().setBaseAndExtent(...point(start),...point(end))
  }
  function at(offset){
    offset=Math.min(text.length,Math.max(0,offset))
    return {offset,index:cards.filter(n=>(n.attachment.offset||0)<=offset).length}
  }
  function render(caret){
    const fragment=document.createDocumentFragment()
    let last=0
    for(const card of cards){
      const pos=Math.min(text.length,card.attachment.offset||0)
      if(pos>last)fragment.append(text.slice(last,pos))
      fragment.append(card)
      last=pos
    }
    if(last<text.length)fragment.append(text.slice(last))
    if(text.endsWith('\n')&&last<text.length)fragment.append(document.createElement('br'))
    field.replaceChildren(fragment)
    place(caret)
  }
  // Match the subset used by slash commands, pasted text and draft recovery.
  Object.defineProperties(field,{
    value:{get:()=>text,set(value){
      text=value
      render(at(text.length))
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
  field.addEventListener('focus',()=>place(saved))
  field.addEventListener('beforeinput',e=>{if(field.readOnly)e.preventDefault()})
  field.addEventListener('input',()=>{
    const current=[]
    text=''
    for(const n of nodes()){
      if(n.attachment){
        n.attachment.offset=text.length
        current.push(n)
      }else text+=content(n)
    }
    selection()
    // Selection replacement and cut may remove several chips in one edit.
    const missing=cards.filter(n=>!current.includes(n))
    cards=current
    if(missing.length){
      for(const n of missing){
        const i=files.indexOf(n.attachment)
        if(i>=0)files.splice(i,1)
      }
      attachments()
    }
  })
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
      field.replaceChildren();cards=[];text=''
      return
    }
    if(input!==field){
      text=input.value
      input.hidden=true;field.hidden=false;input=field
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
