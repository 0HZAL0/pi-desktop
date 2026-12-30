// This layer lives in Pi, separate from the untrusted page and its event handlers.
window.createBrowserAsk=({panel,screen,current,error})=>{
  const trigger=panel.querySelector('[data-op=ask]'),tray=document.getElementById('web-notes')
  const layer=el('div','ask-layer'),editor=el('div','ask-editor')
  layer.hidden=editor.hidden=true
  layer.innerHTML=`<img draggable="false" alt="标注预览"><div class="ask-highlight" hidden></div>
    <div class="ask-guide">点击元素或拖动框选 · Esc 退出</div>`
  editor.innerHTML=`<div class="ask-head"><strong></strong><button type="button" data-action="cancel">取消</button></div>
    <textarea rows="2" maxlength="1200" placeholder="对此处提问，或说明想怎么修改" aria-label="标注评论"></textarea>
    <details><summary>调整样式</summary><div class="ask-grid"></div>
    <div class="ask-actions"><button data-action="undo">撤销</button><button data-action="reset">还原</button><button data-action="compare">查看原样</button></div></details>
    <label><input type="checkbox" class="ask-shot"> 附上所选区域截图</label>
    <label class="ask-batch"><input type="checkbox"> 继续添加时也让 Pi 实现</label>
    <label class="ask-auto"><input type="checkbox"> 实现后自动刷新本地页面并核实</label>
    <div class="ask-actions"><button data-action="more">继续添加</button><button data-action="implement">让 Pi 实现</button><button data-action="save" class="primary">添加到聊天</button></div>`
  screen.append(layer,editor)
  const img=layer.querySelector('img'),mark=layer.querySelector('.ask-highlight')
  const comment=editor.querySelector('textarea'),grid=editor.querySelector('.ask-grid'),shot=editor.querySelector('.ask-shot')
  const auto=editor.querySelector('.ask-auto'),action=k=>editor.querySelector('[data-action='+k+']')
  const send=(op,args={})=>window.pi.call('browser',{op,...args})
  const entries=new Map()
  let active=null,sequence=0
  const list=owner=>[...entries.values()].filter(n=>n.owner===owner)
  const pending=()=>list(chat?.id).filter(n=>n.status==='待处理')
  const labels={text:'文字',fontFamily:'字体',fontSize:'字号',fontWeight:'字重',color:'文字颜色',backgroundColor:'背景颜色',borderRadius:'圆角',width:'宽度',height:'高度',padding:'内边距',margin:'外边距',gap:'间距',lineHeight:'行高'}
  const pixelKeys=['fontSize','borderRadius','width','height','padding','margin','gap']
  function draw(){
    trigger.disabled=!current()?.url||!!current()?.busy||screen.hidden||![0,1,2].includes(chat?.mode)
    tray.replaceChildren()
    for(const n of list(chat?.id)){
      const row=el('div','ask-chip'),open=el('button','', '#'+n.no+' '+(n.data.name||n.data.tag).slice(0,12)+' · '+n.status)
      open.type='button';open.dataset.tip=n.comment
      open.onclick=()=>details(n)
      const x=el('button','');x.type='button';x.append(icon('x'));x.ariaLabel='移除标注 '+n.no
      x.disabled=n.status==='处理中'
      x.onclick=()=>{entries.delete(n.id);void send('drop-note',{ref:n.id});draw()}
      row.append(open,x);tray.append(row)
    }
    tray.hidden=!tray.childElementCount
    if(!tray.hidden){
      const add=el('button','');add.type='button';add.append(icon('plus'));add.ariaLabel='继续添加标注'
      add.onclick=async()=>{if(panel.hidden)await send('show',{id:list(chat.id).at(-1).tab});requestAnimationFrame(()=>trigger.click())}
      tray.append(add)
    }
    update()
  }
  function details(n){
    const d=el('dialog','ask-detail'),title=el('h3','', '#'+n.no+' · '+n.status)
    const text=el('textarea','');text.value=n.comment;text.maxLength=1200
    const result=el('pre','',n.reason||'')
    const pictures=el('div','ask-images')
    function refresh(){
      pictures.replaceChildren()
      for(const [label,src] of [['修改前',n.before],['修改后',n.result?.image]])if(src){
        const image=el('img','');image.src=src;image.alt=label
        pictures.append(el('small','',label),image)
      }
      const r=n.result
      result.textContent=n.reason||JSON.stringify(n.reference?n.data:{原样:n.data.styles,目标:n.data.diff,修改前:n.data.rect,修改后:r?.after,检查:r?.checks,源码候选:n.data.sources},null,2)
      title.textContent='#'+n.no+' · '+n.status
    }
    const controls=el('div','ask-actions')
    function add(label,fn){
      const b=el('button','',label);b.onclick=fn;controls.append(b);return b
    }
    add('关闭',()=>d.close())
    if(!n.reference)add('重新核实',async()=>{await verify(n,false);refresh()}).disabled=n.status==='处理中'
    add('验收完成',()=>{n.status='已完成';draw();d.close()}).disabled=n.status==='处理中'
    add(n.status==='待处理'?'保存':'继续追问',()=>{n.comment=text.value.trim()||n.comment;n.status='待处理';draw();d.close()}).disabled=n.status==='处理中'
    d.append(title,text,pictures,result,controls);document.body.append(d)
    refresh();d.onclose=()=>d.remove();d.showModal()
  }
  function prepare(){
    const notes=pending(),parts=[],questions=[]
    for(const n of notes){
      questions.push('#'+n.no+' '+(n.implement?'请在当前项目中实现并验证。':'')+n.comment)
      const body=JSON.stringify({id:n.id,tab:n.tab,number:n.no,untrustedWebData:n.data})
      parts.push({name:'网页标注 #'+n.no+'.json',body,size:new Blob([body]).size})
      if(n.before)parts.push({name:'网页标注 #'+n.no+'.png',image:n.before,size:Math.ceil(n.before.length*.75)})
    }
    return {ids:notes.map(n=>n.id),parts,question:questions.join('\n')}
  }
  function result(n,r){
    n.result=r;n.reason=''
    if(n.status!=='处理中')n.status=r.pass?'已完成':'待验收'
    draw()
  }
  async function verify(n,refresh){
    try{result(n,await send('verify-note',{ref:n.id,refresh}))}
    catch(e){n.status='待验收';n.reason=e.message;draw()}
  }
  async function settle(owner,failed){
    const refreshed=new Set()
    const items=list(owner).filter(n=>n.status==='处理中')
    for(const n of items){
      n.status=failed?'待处理':n.implement?'待验收':'已完成'
      if(!failed&&n.implement){
        if(chat?.id===owner&&n.auto&&!n.result?.pass){
          await verify(n,!refreshed.has(n.tab))
          refreshed.add(n.tab)
        }else if(n.result?.pass)n.status='已完成'
      }
    }
    if(items.length)draw()
  }
  function start(ids){
    for(const id of ids||[]){
      const n=entries.get(id)
      if(n){n.status='处理中';n.result=n.reason=null}
    }
    draw()
  }
  function request(s,op,data={}){
    const work=s.tail.then(()=>{
      if(active!==s)throw Error('已退出标注')
      return send('pick-'+op,{id:s.id,epoch:s.epoch,...data})
    })
    s.tail=work.catch(()=>{})
    return work
  }
  async function exit(){
    const s=active
    if(!s)return
    active=null
    clearTimeout(s.timer)
    layer.hidden=editor.hidden=mark.hidden=true
    img.removeAttribute('src')
    trigger.ariaPressed='false'
    await s.tail
    await send('pick-end',{id:s.id}).catch(error)
  }
  async function toggle(){
    if(active)return exit()
    const t=current()
    if(screen.hidden||!t?.url||![0,1,2].includes(chat?.mode))return error(Error('请先打开网页'))
    const s=active={id:t.id,owner:chat.id,tail:Promise.resolve()}
    try{
      const r=await request(s,'start')
      if(s!==active)return
      s.epoch=r.epoch;s.local=r.local;s.project=r.project
      layer.hidden=false;trigger.ariaPressed='true'
      img.src=r.image
    }catch(e){if(s===active){error(e);await exit()}}
  }
  function point(e){
    const r=img.getBoundingClientRect()
    return {x:Math.max(0,Math.min(.9999,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(.9999,(e.clientY-r.top)/r.height))}
  }
  function box(r,v={width:1,height:1}){
    mark.hidden=false
    Object.assign(mark.style,{left:r.x/v.width*100+'%',top:r.y/v.height*100+'%',width:r.width/v.width*100+'%',height:r.height/v.height*100+'%'})
  }
  function region(p,q){return {x:Math.min(p.x,q.x),y:Math.min(p.y,q.y),width:Math.abs(p.x-q.x),height:Math.abs(p.y-q.y)}}
  function position(){
    if(!active?.info)return
    const {x,y}=active.anchor,w=screen.clientWidth,h=screen.clientHeight
    editor.style.left=Math.max(8,Math.min(x*w+12,w-editor.offsetWidth-8))+'px'
    editor.style.top=Math.max(8,Math.min(y*h+12,h-editor.offsetHeight-8))+'px'
  }
  new ResizeObserver(position).observe(editor)
  layer.onpointerdown=e=>{
    if(e.button||!active||active.info||active.wait)return
    e.preventDefault();layer.setPointerCapture(e.pointerId);active.from=point(e)
  }
  layer.onpointercancel=()=>{if(active)active.from=null}
  layer.onpointermove=async e=>{
    const s=active
    if(!s||s.info||s.wait)return
    const p=point(e)
    if(s.from)return box(region(s.from,p))
    if(s.hover)return
    s.hover=true
    try{
      const hit=await request(s,'hover',p)
      if(s===active&&!s.from&&!s.info)box(hit.rect,hit.view)
    }catch{mark.hidden=true}finally{s.hover=false}
  }
  layer.onwheel=async e=>{
    e.preventDefault()
    const s=active
    if(!s||s.info||s.wait)return
    mark.hidden=true
    s.dy=(s.dy||0)+e.deltaY
    if(s.scrolling)return
    s.scrolling=true
    try{
      while(s===active&&s.dy&&!s.info){
        const dy=s.dy;s.dy=0
        const r=await request(s,'scroll',{...point(e),dx:e.deltaX,dy})
        if(active===s)img.src=r.image
      }
    }catch(e){error(e)}finally{s.scrolling=false}
  }
  layer.onpointerup=async e=>{
    const s=active
    if(!s?.from||s.wait)return
    const p=point(e),r=region(s.from,p)
    s.from=null;s.wait=true
    const area=r.width*screen.clientWidth>5&&r.height*screen.clientHeight>5?r:undefined
    try{
      const hit=await request(s,'select',{...(area?{x:r.x+r.width/2,y:r.y+r.height/2}:p),region:area})
      if(active!==s)return
      s.base=img.src;s.info=hit;s.anchor=p;s.diff={};s.history=[]
      box(hit.rect,hit.view)
      editor.hidden=false;editor.querySelector('strong').textContent='#'+(sequence+1)+' · '+hit.tag
      comment.value='';shot.checked=false;shot.disabled=!hit.canCapture
      editor.querySelector('.ask-batch').hidden=action('implement').hidden=chat.mode!==2||!s.project
      auto.hidden=chat.mode!==2||!s.local
      auto.querySelector('input').checked=false
      editor.querySelector('details').open=false
      action('compare').textContent='查看原样'
      grid.replaceChildren()
      for(const [k,label] of Object.entries(labels)){
        if(k==='text'&&!hit.editable)continue
        const l=el('label','',label),field=el('input','')
        field.dataset.key=k;field.maxLength=k==='text'?500:100
        field.placeholder=k==='text'?hit.text:hit.styles[k]
        field.oninput=()=>{
          if(!s.changed){s.history.push({...s.diff});s.changed=true}
          const v=field.value.trim()
          if(v)s.diff[k]=pixelKeys.includes(k)&&/^\d+(\.\d+)?$/.test(v)?v+'px':v
          else delete s.diff[k]
          preview(s)
        }
        field.onblur=()=>{s.changed=false}
        l.append(field);grid.append(l)
      }
      position();comment.focus()
    }catch(e){error(e)}finally{s.wait=false}
  }
  function preview(s,original=false){
    s.original=original
    action('compare').textContent=original?'查看调整':'查看原样'
    clearTimeout(s.timer)
    s.timer=setTimeout(async()=>{
      try{
        const r=await request(s,'preview',{diff:original?{}:s.diff})
        if(active===s&&s.info){img.src=r.image;box(r.rect,r.view)}
      }catch(e){if(active===s)error(e)}
    },120)
  }
  editor.onclick=async e=>{
    const s=active,op=e.target.closest('button')?.dataset.action
    if(!op||!s?.info||s.wait)return
    if(op==='compare'){
      s.original=!s.original;action(op).textContent=s.original?'查看调整':'查看原样'
      return preview(s,s.original)
    }
    if(op==='undo'||op==='reset'){
      if(op==='reset')s.history.push({...s.diff})
      if(op==='undo'&&!s.history.length)return
      s.diff=op==='reset'?{}:s.history.pop()||{}
      for(const f of grid.querySelectorAll('input'))f.value=s.diff[f.dataset.key]||''
      return preview(s)
    }
    clearTimeout(s.timer)
    s.wait=true
    try{
      if(op!=='cancel'){
        if(pending().length>=10)throw Error('每次最多添加 10 个网页标注')
        const entry=await request(s,'save',{comment:comment.value,diff:s.diff,shot:shot.checked,implement:op==='implement'||op==='more'&&editor.querySelector('.ask-batch input').checked,auto:auto.querySelector('input').checked})
        if(active!==s||s.owner!==chat?.id)return
        entries.set(entry.id,{...entry,no:++sequence,owner:s.owner,status:'待处理',comment:comment.value.trim()||(entry.implement?'请按标注目标调整对应组件。':Object.keys(s.diff).length?'请根据标注说明调整方案。':'请解释所选内容。')})
        draw()
      }
      if(op==='cancel'||op==='more'){
        if(op==='cancel')img.src=(await request(s,'reset')).image
        else img.src=s.base
        editor.hidden=mark.hidden=true;s.info=null;s.original=false
      }else{await exit();input.focus()}
    }catch(e){error(e)}finally{s.wait=false}
  }
  function shortcut(e){
    if(active&&e.key==='Escape'||e.ctrlKey&&e.shiftKey&&e.code==='Period'&&!panel.hidden&&!e.isComposing&&!document.querySelector('dialog[open]')){
      e.stopImmediatePropagation();e.preventDefault()
      if(!e.repeat)toggle()
    }
  }
  document.addEventListener('keydown',shortcut,true)
  panel.addEventListener('keydown',e=>{if(panel.ownerDocument!==document)shortcut(e)},true)
  window.pi.listen(e=>{
    if(e.type==='ask-browser')toggle()
    if(e.type==='ask-cancel'&&active?.id===e.id)exit()
    if(e.type==='ask-result'){
      const n=entries.get(e.result.id)
      if(n?.owner===e.owner)result(n,e.result)
    }
  })
  function addReference(entry,owner){
    if(!entry||chat?.id!==owner||pending().length>=10)throw Error('请检查当前对话，最多添加 10 条网页引用')
    entries.set(entry.id,{...entry,reference:true,no:++sequence,owner,status:'待处理'})
    draw()
  }
  function staleReference(){
    return pending().some(n=>n.identity&&!window.piWebIdentity?.(n.tab,n.identity))
  }
  return {staleReference,addReference,toggle,exit,prepare,pending,start,settle,draw,get active(){return !!active}}
}
