// Keep paused follow-ups out of Pi's live RPC queue. Never replay a failed dispatch automatically.
window.inlineQueue=(()=>{
  const panel=el('section','inline-queue')
  panel.ariaLabel='待发送消息';panel.hidden=true;by('box').before(panel)
  const blank=()=>({followUp:[],steering:[]})
  const held=new Map()
  let locked=false,drag
  const storeKey=id=>'pi.paused.queue.'+id
  function paused(id){
    if(!held.has(id)){
      try{const a=JSON.parse(localStorage.getItem(storeKey(id)))
        if(Array.isArray(a)&&a.every(x=>typeof x==='string'))held.set(id,a)
      }catch{}
    }
    return held.get(id)
  }
  window.addEventListener('storage',event=>{
    if(!event.key?.startsWith('pi.paused.queue.'))return
    const id=event.key.slice('pi.paused.queue.'.length)
    held.delete(id)
    if(chat?.id===id)render()
  })
  function hold(id,values){
    if(values){
      try{localStorage.setItem(storeKey(id),JSON.stringify(values))}
      catch{throw Error('本地存储空间不足，未更新暂存消息，请检查待恢复队列')}
      held.set(id,values)
    }else{held.delete(id);localStorage.removeItem(storeKey(id))}
  }
  function updatePaused(id,before,values){
    return navigator.locks.request(storeKey(id),()=>{
      if(localStorage.getItem(storeKey(id))!==(before?JSON.stringify(before):null)){
        held.delete(id)
        throw Error('其他窗口已更新队列，请重新操作')
      }
      hold(id,values)
    })
  }
  async function run(fn){
    if(locked)return
    locked=true;panel.inert=true
    try{return await fn()}catch(e){fail(e)}
    finally{locked=false;panel.inert=false;render()}
  }
  function send(text,kind){
    const owner=chat,choice=attachmentUI.searchChoice(owner.id)
    const message=uxRules.queueText(text,choice.key)
    if(!text.trim()||!uxRules.queueChoice(message).text.trim()||message.length>50000)return note('排队与追加支持 1–50000 个字符')
    return run(async()=>{
      const list=paused(owner.id)
      if(list&&kind==='followUp')await updatePaused(owner.id,list,[...list,message])
      else await call('queue',{id:owner.id,kind,action:'add',text:message})
      attachmentUI.consumeSearch(owner.id,choice)
      if(chat===owner&&input.value===text){input.value='';personal.keep();update()}
    })
  }
  function opButton(ic,label,fn,text=false){
    const b=button(ic,text?label:'',fn);b.ariaLabel=b.dataset.tip=label;return b
  }
  async function resume(id,single){
    const list=paused(id)
    if(!list||chat.id!==id)return
    await navigator.locks.request(storeKey(id),async()=>{
      let rest=list.slice()
      const check=()=>{
        if(chat.id!==id||localStorage.getItem(storeKey(id))!==JSON.stringify(rest)){
          held.delete(id)
          throw Error('队列已更新，请重新操作')
        }
      }
      async function claim(items,next){
        check()
        const token=await call('queue',{id,action:'claimPause',items})
        check()
        hold(id,next)
        rest=next
        return token
      }
      check()
      if(!busy&&rest.length){
        const i=single??0,message=rest[i]
        if(!ready||submitting||!model)throw Error('请先等待会话就绪并选择模型')
        const choice=uxRules.queueChoice(message)
        const token=await claim([message],rest.filter((_,j)=>j!==i))
        if(busy||chat.id!==id||!await submit({message,images:[],attachmentBytes:0,searchChoice:choice.key?choice:undefined}))
          throw Error('未确认发送，请核对待恢复队列')
        await call('queue',{id,action:'ackPause',token})
        if(single!=null||chat.id!==id)return
      }
      if(single!=null){
        const message=rest[single],token=await claim([message],rest.filter((_,j)=>j!==single))
        await call('queue',{id,action:'add',kind:'steering',text:message,token})
      }else if(rest.length){
        const items=rest,token=await claim(items,null)
        await call('queue',{id,action:'resume',kind:'followUp',items,token})
      }else{check();hold(id,null)}
    })
  }
  function edit(text,fn){
    const d=insights.dialog('编辑排队消息','large-draft'),field=el('textarea','')
    field.value=text
    d.append(field,button('check','保存',()=>{if(field.value.trim()&&field.value.length<=50000){d.close();fn(field.value.trim())}}))
    d.showModal();field.focus()
  }
  function menu(anchor,items){
    const pop=el('div','queue-actions');pop.popover='auto'
    for(const [ic,name,fn] of items)pop.append(button(ic,name,()=>{pop.hidePopover();fn()}))
    document.body.append(pop);pop.ontoggle=e=>{if(e.newState==='closed')pop.remove()}
    pop.showPopover({source:anchor})
    const r=anchor.getBoundingClientRect()
    pop.style.left=Math.max(6,r.right-pop.offsetWidth)+'px'
    pop.style.top=Math.max(6,Math.min(innerHeight-pop.offsetHeight-8,r.top-pop.offsetHeight))+'px'
  }
  function render(){
    if(!chat)return
    const id=chat.id,list=paused(id),live=busy?navigation.pending:blank()
    panel.replaceChildren()
    if(list)panel.append(opButton('play','恢复排队',()=>run(()=>resume(id)),true))
    for(const kind of ['steering','followUp']){
      const stored=kind==='followUp'&&list,rows=stored||live[kind]
      rows.forEach((text,index)=>{
        const row=el('div','queued-message'),label=el('span','',text),handle=el('span','queue-handle')
        const change=(action,to,value)=>run(async()=>{
          if(id!==chat.id)return
          if(!stored)return call('queue',{id,action,index,kind,expected:text,to,text:value})
          if(paused(id)!==list)throw Error('队列已更新，请重新操作')
          if(action==='guide')return resume(id,index)
          const next=list.slice()
          if(action==='move')next.splice(to,0,next.splice(index,1)[0])
          else if(action==='delete')next.splice(index,1)
          else next[index]=value
          await updatePaused(id,list,next)
        })
        label.title=text;handle.append(icon('grip-vertical'));handle.draggable=true
        handle.ondragstart=e=>{drag={kind,index,text,id};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-pi-queue','move')}
        handle.ondragend=()=>drag=null
        row.ondragover=e=>{if(drag?.kind===kind&&drag.id===id)e.preventDefault()}
        row.ondrop=e=>{
          if(drag?.kind!==kind||drag.id!==id||rows[drag.index]!==drag.text||stored&&paused(id)!==list)return
          e.preventDefault()
          if(stored){const next=rows.slice();next.splice(index,0,next.splice(drag.index,1)[0]);run(()=>updatePaused(id,list,next))}
          else run(()=>call('queue',{id,action:'move',kind,index:drag.index,to:index,expected:drag.text}))
        }
        const more=opButton('ellipsis','更多',()=>menu(more,[
          ['pencil','编辑消息',()=>{
            const choice=uxRules.queueChoice(text)
            edit(choice.text,v=>change('edit',null,uxRules.queueText(v,choice.key)))
          }],
          ['message-square-plus','在侧边聊天中打开',()=>window.piWorkspace.side(text)],
          ...(index?[['arrow-up','上移',()=>change('move',index-1)]]:[]),
          ...(index<rows.length-1?[['arrow-down','下移',()=>change('move',index+1)]]:[]),
          ...(kind==='followUp'&&!stored?[['list-end','关闭排队',()=>run(async()=>{
            const stopped=await call('queue',{id,action:'pause',kind})
            await updatePaused(id,null,stopped.held)
            await call('queue',{id,action:'ackPause',token:stopped.token})
          })]]:[])
        ]))
        row.append(handle,icon(kind==='steering'?'corner-down-right':'list-end'),label)
        if(kind==='followUp')row.append(opButton('corner-down-right','引导',()=>change('guide'),true))
        row.append(opButton('trash-2','删除',()=>change('delete')),more)
        panel.append(row)
      })
    }
    panel.hidden=!panel.childElementCount
  }
  return {send,render}
})()
