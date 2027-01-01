// One layout per mode and message role. Keep original callbacks on the message.
const messageLayout=(()=>{
  const keyFor=(role,mode)=>'pi.actions.'+mode+'.'+role
  const defaults=role=>role==='user'?['quote','edit']:['quote','retry']
  const label=b=>b.ariaLabel.split(' · ')[0]
  const actionIcon=b=>b.firstElementChild?.cloneNode(true)||icon(b.actionGlyph)
  const ids={'引用消息':'quote','编辑消息':'edit','编辑回答':'edit','重新发送':'retry','重新生成':'retry',
    '保存为记忆':'memory','压缩时保留原文':'keep','在侧边聊天中打开':'side','收藏与标签':'bookmark',
    '在新会话中重新生成':'forkRetry','创建分支':'branch','查看分支':'branches','使用其他模型重新生成':'temporary','比较回答版本':'compare','知识库引用':'references'}
  function read(role,mode){
    try{
      const saved=JSON.parse(localStorage.getItem(keyFor(role,mode)))
      if(Array.isArray(saved))return [...new Set(saved.filter(id=>Object.values(ids).includes(id)))]
    }catch{}
    return defaults(role)
  }
  // Read the column once. Measuring it after each button move forces a full
  // style/layout pass per message, including while the split view is moving.
  let column=0
  function refresh(){
    const orders=new Map()
    for(const bar of article.querySelectorAll('.message-actions[data-layout]'))bar.arrange(orders)
  }
  let dragging
  function setup(bar,role,mode){
    const copy=bar.querySelector('.copy-message')
    if(!copy)return
    bar.dataset.layout=role
    copy.dataset.tip=copy.ariaLabel
    const actions=new Map()
    const more=button('ellipsis','',()=>menu(false))
    more.ariaLabel=more.dataset.tip='更多消息操作'
    more.className='message-more'
    bar.append(more)
    const key=keyFor(role,mode)
    const save=list=>{
      if(list)localStorage.setItem(key,JSON.stringify(list))
      else localStorage.removeItem(key)
      refresh()
    }
    function reorder(from,to){
      const order=read(role,mode),a=order.indexOf(from),b=order.indexOf(to)
      if(a<0||b<0||a===b)return
      order.splice(a,1);order.splice(b,0,from);save(order)
    }
    function draggable(b,id){
      b.draggable=true
      b.ondragstart=e=>{dragging={bar,id};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',b.ariaLabel)}
      b.ondragover=e=>{if(dragging?.bar===bar)e.preventDefault()}
      b.ondrop=e=>{
        if(dragging?.bar!==bar)return
        e.preventDefault()
        reorder(dragging.id,id)
        dragging=null
      }
      b.ondragend=()=>{dragging=null}
    }
    for(const btn of bar.querySelectorAll(':scope>button')){
      if(btn===copy||btn===more)continue
      const id=ids[label(btn)]
      if(!id){
        if(btn.actionGlyph&&!btn.firstElementChild)btn.append(actionIcon(btn))
        continue
      }
      btn.dataset.tip=btn.ariaLabel
      btn.dataset.action=id
      actions.set(id,btn)
      draggable(btn,id)
      btn.oncontextmenu=e=>{e.preventDefault();menu(true)}
    }
    const reserved=82+(bar.querySelector('.message-versions')?100:0)+(role==='user'?70:0)
    let previous
    bar.arrange=orders=>{
      const limit=Math.max(0,Math.floor(((column||640)-reserved)/33))
      const order=orders?.get(key)??read(role,mode)
      orders?.set(key,order)
      const visible=order.filter(id=>actions.has(id)).slice(0,limit)
      if(previous&&visible.length===previous.length&&visible.every((id,i)=>id===previous[i]))return
      previous=visible
      for(const [id,b] of actions){
        const hide=!visible.includes(id)
        if(!hide&&!b.firstElementChild&&b.actionGlyph)b.append(actionIcon(b))
        if(b.hidden!==hide)b.hidden=hide
      }
      for(const id of visible)bar.insertBefore(actions.get(id),more)
      for(const b of actions.values())if(b.hidden)bar.insertBefore(b,more)
    }
    bar.arrange()
    function menu(manage){
      if(!bar.isConnected||article.classList.contains('actions-locked'))return
      const d=el('div','action-layout-menu')
      d.popover='auto'
      d.ariaLabel='消息操作'
      document.body.append(d)
      bar.classList.add('menu-open')
      const close=()=>{if(d.matches(':popover-open'))d.hidePopover();bar.classList.remove('menu-open');d.remove()}
      const position=()=>{
        const rect=more.getBoundingClientRect()
        d.style.left=Math.max(8,Math.min(innerWidth-d.offsetWidth-8,rect.right-d.offsetWidth))+'px'
        d.style.top=Math.max(8,Math.min(innerHeight-d.offsetHeight-8,rect.bottom+5+d.offsetHeight<innerHeight?rect.bottom+5:rect.top-d.offsetHeight-5))+'px'
      }
      function draw(){
        const order=read(role,mode)
        d.replaceChildren()
        const tool=(glyph,title,fn)=>{
          const b=button(glyph,'',fn)
          b.ariaLabel=b.dataset.tip=title
          return b
        }
        if(manage){
          d.append(button('arrow-left','已固定的操作',()=>{manage=false;draw()}))
          const present=order.filter(id=>actions.has(id))
          present.forEach((id,i)=>{
            const row=el('div','action-row'),b=actions.get(id)
            row.append(el('span','',b.ariaLabel))
            if(i>0)row.append(tool('arrow-up','上移',()=>{reorder(id,present[i-1]);draw()}))
            if(i<present.length-1)row.append(tool('arrow-down','下移',()=>{reorder(id,present[i+1]);draw()}))
            row.append(tool('pin-off','取消固定',()=>{save(order.filter(t=>t!==id));draw()}))
            d.append(row)
          })
          d.append(button('rotate-ccw','恢复默认',()=>{save(null);close()}))
        }else{
          for(const [id,b] of actions){
            if(!b.hidden)continue
            const row=el('div','action-row')
            const run=button(null,b.ariaLabel,()=>{
              close()
              if(bar.isConnected&&!article.classList.contains('actions-locked'))b.click()
            })
            run.prepend(actionIcon(b))
            row.append(run)
            if(!order.includes(id))row.append(tool('pin','固定到操作栏',()=>{save([...order,id]);draw()}))
            d.append(row)
          }
          if(bar.showResponseStats)d.append(button('chart-no-axes-column','查看回答统计',()=>{close();bar.showResponseStats()}))
          d.append(button('sliders-horizontal','管理已固定的操作',()=>{manage=true;draw()}))
        }
        position()
      }
      const observer=new MutationObserver(()=>{if(!bar.isConnected||article.classList.contains('actions-locked'))close()})
      observer.observe(article,{childList:true,attributes:true,attributeFilter:['class']})
      d.addEventListener('beforetoggle',e=>{
        if(e.newState==='closed'){observer.disconnect();bar.classList.remove('menu-open');d.remove()}
      })
      d.showPopover({source:more})
      draw()
    }
  }
  function init(){
    new ResizeObserver(([entry])=>{
      const w=Math.round(entry.contentRect.width)
      if(w&&w!==column){column=w;refresh()}
    }).observe(article)
    window.addEventListener('storage',e=>{if(e.key?.startsWith('pi.actions.'))refresh()})
  }
  return {setup,init}
})()
