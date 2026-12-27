// The renderer receives catalog metadata only. It cannot supply URLs, paths or package bytes.
const pluginStore=(()=>{
  const label={all:'全部',installed:'已安装',updates:'可更新'}
  const size=n=>n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB'
  let current
  function receive(event){
    if(event.type==='plugin-state'){
      const cu=event.state.items.find(item=>item.id==='computer-use')
      computerUI.plugin(!!cu?.enabled)
      const ff=event.state.items.find(item=>item.id==='freefall')
      freefallUI.sync(!!ff?.enabled,!!ff?.active)
      if(current?.panel.isConnected)current.paint(event.state)
    }else if(current?.panel.isConnected)current.progress(event)
  }
  function open(){
    const resize=motion.measure(modal)
    const panel=providerPanel('插件市场',settings)
    panel.classList.add('plugin-store')
    let filter='all',state,owner
    const tabs=segments(label,filter,key=>{filter=key;if(state)paint(state)})
    const summary=el('div','plugin-source')
    const origin=el('small','','正在读取目录…')
    const refresh=button('refresh-cw','检查更新',()=>load(true))
    const message=el('p','update-hint'),list=el('div','plugin-list')
    message.setAttribute('role','status')
    let updating=false
    const batch=button('download','批量更新',async()=>{
      if(updating)return
      const selected=state.items.filter(p=>p.update&&p.canInstall&&!p.locked&&!p.active&&!p.progress)
      updating=true;batch.disabled=true
      let done=0
      try{
        for(const item of selected){
          if(!panel.isConnected)break
          await run(item.id,'install')
          if(state.items.some(t=>t.id===item.id&&t.version===item.available))done++
        }
      }finally{
        updating=false
        if(panel.isConnected){
          paint(state)
          message.textContent='已更新 '+done+' / '+selected.length+' 个插件。未完成的插件保留原版本。'
        }
      }
    })
    batch.hidden=true
    summary.append(origin,batch,refresh)
    panel.append(tabs,summary,message,list)
    const rows=new Map()
    async function load(force){
      refresh.disabled=true
      try{const result=await call('pluginList',force);if(panel.isConnected)paint(result)}
      catch(e){message.textContent=providerError(e)}
      finally{refresh.disabled=false}
    }
    async function run(id,op){
      try{const result=await call('pluginAction',{id,op});if(panel.isConnected)paint(result)}
      catch(e){if(panel.isConnected)message.textContent=providerError(e)}
    }
    function progress({id,progress}){
      const row=rows.get(id)
      if(!row)return
      const move=row.controls.contains(document.activeElement)
      row.busy.hidden=false
      for(const b of row.detail.querySelectorAll('button'))b.disabled=true
      row.controls.hidden=true
      if(move)row.busy.querySelector('button').focus({preventScroll:true})
      row.bar.value=progress.percent
      row.percent.textContent=progress.phase+' · '+progress.percent+'%'
    }
    function card(item){
      const box=el('section','plugin-card')
      box.dataset.plugin=item.id
      const header=el('div','plugin-header'),badge=el('div','plugin-symbol')
      badge.append(icon(item.id==='computer-use'?'monitor':'blocks'))
      const meta=el('div','plugin-meta')
      const title=el('strong','',item.name)
      meta.append(title,el('small','',[item.publisher,item.arch,item.version?'v'+item.version:item.available&&'v'+item.available,
        item.size&&size(item.size)].filter(Boolean).join(' · ')))
      const status=el('span','plugin-status',item.active?'任务中':item.locked?'版本已锁定':item.enabled?'已启用':item.installed?'已停用':'未安装')
      status.classList.toggle('online',item.enabled)
      header.append(badge,meta,status)
      const detail=el('details','plugin-detail'),summary=el('summary','','权限与版本信息')
      detail.open=owner===item.id
      detail.ontoggle=()=>{if(detail.isConnected)owner=detail.open?item.id:owner===item.id?null:owner}
      detail.append(summary,el('p','',item.permissions.join(' · ')),
        el('small','',[item.available&&'目录版本 '+item.available,item.changes].filter(Boolean).join(' · ')))
      const controls=el('div','plugin-buttons'),busy=el('div','plugin-download')
      const bar=el('progress',''),percent=el('small','')
      bar.max=100
      bar.ariaLabel='安装进度'
      const add=(op,text,glyph,primary=false,disabled=false)=>{
        const b=button(glyph,text,()=>run(item.id,op))
        b.dataset.operation=op
        b.disabled=disabled
        if(primary)b.classList.add('primary')
        controls.append(b)
      }
      if(!item.installed)add('install','安装','download',true,!item.canInstall)
      else{
        if(item.id==='freefall'&&item.enabled){
          const start=button(item.active?'square':'panels-top-left',item.active?'停止':'打开',async()=>{
            if(!item.active)return freefallUI.open(open)
            try{await call('freefallStop')}catch(e){message.textContent=providerError(e)}
          })
          start.dataset.operation=item.active?'stop':'open'
          controls.append(start)
        }
        if(item.id==='computer-use'&&item.enabled){
          const start=button('settings','设置',()=>computerUI.settings(open))
          start.dataset.operation='settings'
          controls.append(start)
        }
        if(item.version){
          const lock=button(item.locked?'unlock':'lock',item.locked?'解除版本锁定':'锁定当前版本',()=>run(item.id,item.locked?'unlock':'lock'))
          lock.disabled=item.active
          detail.append(lock)
          if(item.canAuto&&!item.locked){
            const auto=button('refresh-cw',item.auto?'关闭自动更新':'开启自动更新',()=>run(item.id,item.auto?'manual':'auto'))
            auto.disabled=item.active
            detail.append(auto)
          }
          if(item.needsReview)detail.append(el('small','','新版的来源、权限或安装要求发生变化，需要手动确认。'))
        }
        if(item.update&&!item.locked)add('install','更新至 '+item.available,'arrow-up-circle',!item.enabled,!item.canInstall)
        if(item.version)add(item.enabled?'disable':'enable',item.enabled?'停用':'启用',item.enabled?'pause':'power',
          !item.enabled&&!item.update,item.active||!item.enabled&&!item.compatible)
        if(item.previous&&!item.locked)add('rollback','回退至 '+item.previous,'rotate-ccw',false,item.active)
        add('uninstall','卸载','trash-2',false,item.active)
      }
      busy.hidden=true
      const cancel=button('x','取消',()=>run(item.id,'cancel'))
      cancel.dataset.operation='cancel'
      busy.append(bar,percent,cancel)
      box.append(header,el('p','plugin-description',item.description||''),detail)
      if(item.issue||!item.compatible||item.active||item.update&&!item.canInstall){
        box.append(el('small','plugin-warning',item.issue||(item.active?'任务结束后可停用、回退或卸载':
          item.update&&!item.canInstall?'新版不可用，请检查目录有效期和兼容范围':'需要兼容的主程序版本与 Windows 架构')))
      }
      box.append(controls,busy)
      rows.set(item.id,{bar,percent,controls,busy,detail})
      if(item.progress)progress({id:item.id,progress:item.progress})
      return box
    }
    function paint(next){
      if(!panel.isConnected)return
      state=next
      const position=by('list').scrollTop
      const active=list.contains(document.activeElement)?document.activeElement:null
      const key=active?.closest('.plugin-card')?.dataset.plugin
      const op=active?.dataset.operation
      const items=next.items.filter(p=>filter==='all'||(filter==='installed'?p.installed:p.update))
      batch.hidden=!next.items.some(p=>p.update&&p.canInstall&&!p.locked&&!p.active&&!p.progress)
      batch.disabled=updating||next.checking
      refresh.disabled=next.checking||updating
      origin.textContent=[next.source,next.published&&new Date(next.published).toLocaleString('zh-CN',{dateStyle:'short',timeStyle:'short'})].filter(Boolean).join(' · ')
      message.textContent=next.checking?'正在检查更新…':next.error||(
        next.expired?'目录已过期，请检查更新。':'首次安装后需手动启用。每次任务单独授权。')
      rows.clear()
      list.replaceChildren(...items.map(card))
      if(!items.length)list.append(el('p','plugin-empty',filter==='updates'?'没有可用更新':filter==='installed'?'还没有安装插件':'暂无可用插件'))
      if(active){
        const row=rows.get(key)
        const controls=row?.busy.hidden?row.controls:row?.busy
        const selected=Array.from(controls?.children||[]).find(b=>!b.disabled&&b.dataset.operation===op)
        ;(selected||controls?.querySelector('button:enabled')||refresh).focus({preventScroll:true})
      }
      by('list').scrollTop=position
    }
    current={panel,paint,progress,refresh:()=>{if(state)paint(state)}}
    resize()
    motion.page(1)
    void load()
  }
  return {open,receive,refreshSettings:()=>{if(current?.panel.isConnected)current.refresh()}}
})()
