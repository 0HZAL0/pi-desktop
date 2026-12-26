const freefallUI=(()=>{
  let enabled=false,armed,progress=()=>{}
  function take(owner){
    if(!armed||armed.owner!==owner)return
    const {token}=armed
    armed=null
    sync()
    return token
  }
  async function cancel(){
    if(!armed)return
    armed=null
    sync()
    await call('freefallClose').catch(()=>{})
  }
  function sync(value=enabled,active){
    enabled=value
    const b=by('freefall-tool')
    b.hidden=!enabled||!chat||chat.mode===1||!!chat.unlinked
    if(armed&&armed.owner!==chat?.id)armed=null
    if(armed&&active===false)armed.expired=true
    const chip=by('freefall-choice')
    chip.hidden=!armed
    chip.textContent=!armed?'':armed.expired?'FreeFall 选择已失效 · 移除 ×':
      'FreeFall · 下一条消息由 '+armed.model+' 拟写到 '+armed.kind+' · 取消 ×'
    b.ariaLabel=armed?'取消 FreeFall 选择':'打开 FreeFall'
    b.dataset.tip=armed?'取消 FreeFall 选择':'FreeFall · 操作已有窗口'
    chip.onclick=cancel
    b.onclick=()=>{if(ready&&!modal.open&&!busy)armed?cancel():open()}
  }
  function route(draft){
    if(!/^\s*(?:@|\/)freefall(?:\s|$)/i.test(draft)||armed)return false
    if(!enabled||!chat||chat.mode===1||chat.unlinked)note('请先在插件市场启用 FreeFall，再进入聊天或编程会话。')
    else if(!draft.trim().includes(' ')&&!/\s/.test(draft.trim()))note('在 @FreeFall 后面写下汇总或填写要求。')
    else if(!modal.open)open(null,draft)
    return true
  }
  function open(back,draft){
    const panel=back?providerPanel('FreeFall',leave):el('div','provider-panel')
    panel.classList.add('freefall-panel')
    if(!back)dialog('FreeFall',[list=>list.append(panel)])
    const target=el('select'),field=el('select'),action=el('select'),value=el('input')
    const hint=el('small'),status=el('p','update-hint')
    status.setAttribute('role','status')
    const line=(name,control)=>{
      const label=el('label','',name)
      label.append(control)
      return label
    }
    const fieldRow=line('网页输入框',field),valueRow=line('填写内容',value)
    value.maxLength=180
    value.placeholder='仅输入允许发送给模型的单行文字'
    const buttons=el('div','plugin-buttons')
    const refresh=button('refresh-cw','刷新窗口',load)
    const run=button('play','授权并运行一次',execute)
    run.classList.add('primary')
    const stop=button('square','停止',()=>void close())
    const stage=button('list-plus','添加目标',execute)
    const more=button('plus','添加来源',execute)
    const useChat=button('message-circle',draft?'确认窗口并发送':'交给下一条聊天消息',execute)
    const rows=el('input')
    rows.type='number';rows.min='1';rows.max='10';rows.value='1'
    const append=button('plus','定位追加范围',execute)
    const extra=line('Excel 追加行数 · 选中要追加的列，按这些列的末行定位',rows)
    extra.append(append)
    buttons.append(refresh,more,stage,useChat,run,stop)
    const source=el('textarea'),plan=el('div','freefall-plan')
    source.readOnly=true
    source.rows=4
    const sourceRow=line('来源预览 · 可选中一段原文，仅发送选中部分',source)
    const actionRow=line('本次操作',action)
    let route,count=0,done=0
    const previews=[]
    const excerpts=()=>previews.map(field=>field.value.slice(field.selectionStart,field.selectionEnd)||field.value)
    function attach(text,description){
      const box=previews.length?el('textarea'):source
      if(previews.length){
        box.readOnly=true
        box.rows=3
        sourceRow.append(el('small','',description),box)
      }else sourceRow.firstChild.nodeValue='来源 1 · 可选中一段原文，仅发送选中部分'
      box.value=text
      box.setSelectionRange(0,0)
      previews.push(box)
    }
    async function armChat(n,options){
      const owner=chat.id
      const choice=await call('freefallArm',options)
      if(!alive(n))return
      if(owner!==chat?.id)return void close()
      armed={...choice,owner}
      modal.removeEventListener('close',close)
      modal.close()
      resetRoute()
      sync()
      input.focus()
      if(draft&&input.value===draft&&ready&&!busy)void submit()
    }
    progress=event=>{
      if(!panel.isConnected||!working||!route)return
      done=event.done
      status.textContent='已回读核实 '+done+' / '+event.total+' 个目标。'
    }
    function resetRoute(){
      route=null
      count=done=0
      plan.replaceChildren()
      source.value=''
      previews.length=0
      while(sourceRow.lastChild!==source)sourceRow.lastChild.remove()
      rows.value='1'
      value.maxLength=180
      value.placeholder='仅输入允许发送给模型的单行文字'
    }
    panel.append(el('small','',draft?'任务：'+draft.slice(0,240)+'。先选来源并预览，按需要添加其他来源和目标。也可只汇总。':
      '聊天中输入 @FreeFall 加任务即可选窗。请先选中 Excel 列或区域，或打开单标签记事本、写字板、HTTPS 页面。'),
      plan,sourceRow,line('已打开的窗口',target),hint,actionRow,extra,fieldRow,valueRow,buttons,status)
    let bound,session,working=false,epoch=0
    const alive=n=>n===epoch&&modal.open&&panel.isConnected
    function paint(){
      const fill=action.value==='background'
      sourceRow.hidden=plan.hidden=!route
      actionRow.hidden=!!route
      fieldRow.hidden=!bound?.browser||!route&&['preview','source'].includes(action.value)
      extra.hidden=!session?.multi||bound?.kind!=='excel'||!!bound?.append
      rows.disabled=working
      append.disabled=working||!Number.isInteger(rows.valueAsNumber)||rows.valueAsNumber<1||rows.valueAsNumber>10
      more.hidden=!session?.multi||!route||count>0||previews.length>=3
      more.disabled=working||!bound||!!bound.append
      useChat.hidden=!session?.multi||!session?.chatModel||!route
      useChat.disabled=working||!!target.value
      valueRow.hidden=route?!bound||!!draft:!fill
      valueRow.firstChild.nodeValue=route?'这个目标的填写要求':'填写内容'
      stage.hidden=!route||count>=3
      stage.disabled=working||!bound||bound.kind==='code'||!session?.multi&&!value.value.trim()||!fieldRow.hidden&&!field.value
      run.hidden=!!route&&!!draft
      if(route)run.querySelector('span').textContent='开始跨窗口任务 · '+count
      else if(action.value==='source')run.querySelector('span').textContent='预览并继续选窗'
      else run.querySelector('span').textContent=action.value==='chat'?'用于下一条消息':'授权并运行一次'
      for(const control of [target,action,field,value,refresh])control.disabled=working
      if(route&&count>=3)target.disabled=true
      for(const box of previews)box.disabled=working
      run.disabled=working||(route?!count||!!target.value:!bound||!fieldRow.hidden&&!field.value||fill&&!value.value.trim())
      stop.disabled=!working&&!session
    }
    async function close(){
      const interrupted=working
      epoch++
      const partial=route&&count?'已核实 '+done+' / '+count+'。':''
      resetRoute()
      session=bound=null
      value.value=''
      target.replaceChildren()
      action.replaceChildren()
      field.replaceChildren()
      hint.textContent=''
      working=false
      paint()
      status.textContent=interrupted?partial+'任务已停止。如已开始填写，请检查原窗口。':'窗口授权已关闭。'
      await call('freefallClose').catch(()=>{})
    }
    function leave(){
      modal.removeEventListener('close',close)
      void close()
      back()
    }
    modal.addEventListener('close',close,{once:true})
    async function load(){
      const n=++epoch
      working=true
      resetRoute()
      bound=null
      value.value=''
      target.replaceChildren(new Option('请选择窗口',''))
      action.replaceChildren()
      hint.textContent=''
      status.textContent='正在读取本机窗口…'
      paint()
      try{
        await call('freefallClose')
        if(!alive(n))return
        const result=await call('freefallOpen')
        if(!alive(n))return
        session=result
        for(const item of result.list)target.add(new Option(item.label,item.id))
        status.textContent=draft&&!result.multi?'请更新至 FreeFall 0.3.0 或更高版本，并确保有写入权限。':
          result.list.length?'仅观察和预览在本机完成。':'未找到支持的窗口，请打开目标后刷新。'
      }catch(e){if(alive(n))status.textContent=providerError(e)}
      finally{if(alive(n)){working=false;paint()}}
    }
    target.onchange=async()=>{
      const n=++epoch
      bound=null
      field.replaceChildren(new Option('选择输入框',''))
      value.value=''
      action.replaceChildren(new Option('检查空白状态','inspect'))
      hint.textContent=''
      if(!target.value)return paint()
      working=true
      paint()
      status.textContent='正在核对目标…'
      try{
        const info=await call('freefallBind',target.value)
        if(!alive(n))return
        bound=info
        if(info.kind!=='wordpad')action.add(new Option('在本机预览文字','preview'))
        if(!route&&session.transfer&&info.kind!=='wordpad')action.add(new Option('跨窗口 · 以此窗口为来源','source'))
        if(info.kind==='code')action.remove(0)
        if(session.writable&&info.kind!=='code')action.add(new Option('后台填写空白目标 · '+session.model,'background'))
        if(session.writable&&session.chatModel&&info.kind!=='code')action.add(new Option('由聊天模型拟写 · '+session.chatModel,'chat'))
        info.fields?.forEach((s,i)=>field.add(new Option(s,String(i))))
        if(info.browser&&!info.fields.length)action.value='preview'
        if(draft&&!route&&session.multi&&info.kind!=='wordpad')action.value='source'
        hint.textContent=info.label+(info.browser?' · 网站可能即时处理输入，禁止填写凭据。':
          info.kind==='excel'?' · '+info.rows+' 行 × '+info.cols+' 列。用 | 分列，用英文分号分行。':'')
        status.textContent=route?(info.browser&&!info.fields.length?'此网页没有可用输入框，请换一个窗口。':'填写要求后点「添加目标」。清空当前选择可跳过。'):session.writable?'已有内容仅在本机查看。':'当前仅允许本机查看。'
      }catch(e){if(alive(n))status.textContent=providerError(e)}
      finally{if(alive(n)){working=false;paint()}}
    }
    async function execute(event){
      if(working)return
      const button=event.currentTarget
      const staging=button===append||button===more||button===stage||!route&&action.value==='source'
      const chosen=excerpts()
      const n=++epoch
      working=true
      paint()
      status.textContent='等待确认并核对结果…'
      try{
        if(button===append){
          const info=await call('freefallAppend',{id:target.value,rows:rows.valueAsNumber})
          if(!alive(n))return
          bound=info
          hint.textContent=info.label+' · '+info.rows+' 行 × '+info.cols+' 列'
          if(!route){
            action.replaceChildren(new Option('追加数据 · '+session.model,'background'))
            if(session.chatModel)action.add(new Option('聊天追加 · '+session.chatModel,'chat'))
            if(draft)action.value='chat'
          }
          status.textContent='请核对追加地址。执行前将复核末行和空白状态。'
          return
        }
        if(button===useChat)return await armChat(n,{excerpts:chosen})
        if(staging){
          const id=target.value
          const instruction=value.value.trim()?value.value:'按本轮任务要求填写'
          const item=await call('freefallStage',{id,index:Number(field.value),instruction,role:button===more?'source':undefined})
          if(!alive(n))return
          if(!item){status.textContent='已取消预览。';return}
          if(!route||button===more){
            route=item
            const description='来源 '+(previews.length+1)+' · '+target.selectedOptions[0].text+' · '+bound.label+(item.truncated?' · 仅前 2000 字':'')
            attach(item.text,description)
            plan.append(el('b','',description))
            value.maxLength=240
            value.placeholder='聊天时可留空。面板运行请写明目标要求。'
          }else{
            count=item.count
            plan.append(el('div','','目标 '+count+' · '+item.label+' · '+instruction))
          }
          const used=new Set([...target.options].map(o=>o.value))
          target.replaceChildren(new Option(count>=3?'已添加三个目标':'请选择另一个目标窗口',''))
          for(const row of session.list)if(row.id!==id&&row.kind!=='wordpad'&&used.has(row.id))target.add(new Option(row.label,row.id))
          bound=null
          hint.textContent=''
          field.replaceChildren()
          value.value=''
          status.textContent=count?'按顺序逐步确认。已完成的写入不会回滚。':
            '还可添加来源或目标，或仅在聊天汇总。每份预览可分别选中片段，未选中时发送该预览全文。'
          return
        }
        if(route){
          const excerpt=chosen
          const result=await call('freefallTransfer',excerpt)
          if(alive(n))status.textContent=result
          return
        }
        if(action.value==='chat')return await armChat(n,{id:target.value,index:Number(field.value)})
        const result=await call('freefallRun',{id:target.value,index:Number(field.value),action:action.value,text:valueRow.hidden?'':value.value})
        if(alive(n))status.textContent=result
      }catch(e){if(alive(n))status.textContent=providerError(e)}
      finally{if(alive(n)){
        working=false
        if(staging){paint();return}
        if(route)void call('freefallClose').catch(()=>{})
        resetRoute()
        session=bound=null
        target.replaceChildren(new Option('刷新后重新选择',''))
        value.value=''
        action.replaceChildren()
        field.replaceChildren()
        hint.textContent=''
        paint()
      }}
    }
    action.onchange=()=>{
      status.textContent=action.value==='source'?'先在本机预览文字，再依次添加目标。发送给模型和写入前均需确认。':action.value==='chat'?'下一条手动消息仅使用 FreeFall。聊天模型只收到目标类型及选区大小，写入前仍需核对全文。':'已有内容仅在本机查看。'
      paint()
    }
    rows.oninput=field.onchange=value.oninput=paint
    void load()
  }
  return {open,sync,take,route,progress:event=>progress(event)}
})()
