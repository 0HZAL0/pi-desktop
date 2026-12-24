// The renderer receives catalog metadata only. It cannot supply URLs, paths or package bytes.
const pluginStore=(()=>{
  const cuNames={read:'仅观察',ask:'逐项确认',turn:'本轮授权',full:'完全访问'}
  const cuHints={read:'只读选定窗口的控件和文字。',ask:'每次点击、填写或滚动前确认。',turn:'同一轮、同一窗口仅确认一次。',full:'可启动软件、持续操作前台键鼠（每次最长 5 秒）、使用系统剪贴板、跨窗口拖放及保存文件。复制会覆盖剪贴板。视觉模型可按窗口截图操作，截图可能随会话保存。'}
  const label={all:'全部',installed:'已安装',updates:'可更新'}
  const size=n=>n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB'
  let current
  function receive(event){
    if(event.type==='plugin-state'){
      const cu=event.state.items.find(item=>item.id==='computer-use')
      by('computer-tool').hidden=!cu?.enabled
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
    summary.append(origin,refresh)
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
      const status=el('span','plugin-status',item.active?'任务中':item.enabled?'已启用':item.installed?'已停用':'未安装')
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
        if(item.id==='computer-use'&&item.enabled){
          const start=button('play','独立测试',()=>openComputerUse(open))
          start.classList.add('primary')
          start.dataset.operation='run'
          controls.append(start)
        }
        if(item.update)add('install','更新至 '+item.available,'arrow-up-circle',!item.enabled,!item.canInstall)
        if(item.version)add(item.enabled?'disable':'enable',item.enabled?'停用':'启用',item.enabled?'pause':'power',
          !item.enabled&&!item.update,item.active||!item.enabled&&!item.compatible)
        if(item.previous)add('rollback','回退至 '+item.previous,'rotate-ccw',false,item.active)
        add('uninstall','卸载','trash-2',false,item.active)
      }
      busy.hidden=true
      const cancel=button('x','取消',()=>run(item.id,'cancel'))
      cancel.dataset.operation='cancel'
      busy.append(bar,percent,cancel)
      box.append(header,el('p','plugin-description',item.description||''),detail)
      if(item.id==='computer-use'){
        box.append(el('p','plugin-description','选定窗口的标题和控件文字会发给当前模型。同一会话自动复用已核验的窗口。'))
        if(item.enabled){
          const level=formSelect('电脑操作权限',Object.entries(cuNames),'ask')
          const hint=el('p','plugin-description')
          const admin=formSelect('管理员应用',[['off','关闭'],['ask','每次选窗时授权'],['turn','本轮复用同一窗口授权']],'off')
          const adminHint=el('p','plugin-description')
          const duration=formSelect('单轮电脑操作上限',[
            ['standard','标准 · 5 分钟 / 40 步 / 8 张截图'],
            ['extended','扩展 · 15 分钟 / 120 步 / 24 张截图'],
            ['long','长任务 · 30 分钟 / 240 步 / 48 张截图']
          ],'standard')
          duration.disabled=true
          const vision=formSelect('视觉模式')
          const transmission=formSelect('连续截图',[['delta','优先发送变化区域'],['full','每次发送完整截图']],'delta')
          const visionHint=el('p','plugin-description')
          vision.disabled=transmission.disabled=true
          admin.disabled=true
          const scope=el('strong','','电脑操作权限')
          const forget=button('unlink','解除当前窗口绑定',async()=>{
            try{render(await call('setComputerLevel','forget'))}catch(e){message.textContent=providerError(e)}
          })
          forget.hidden=true
          level.disabled=true
          box.append(scope,level,hint,el('strong','','管理员应用'),admin,adminHint,
            el('strong','','单轮电脑操作上限'),duration,
            el('p','plugin-description','批量操作逐步计数，等待和暂停计入时长。长任务可能增加模型费用。'),
            el('strong','','视觉模式'),vision,visionHint,el('strong','','连续截图'),transmission,forget)
          const render=s=>{
            forget.hidden=!s.bound
            forget.disabled=item.active
            level.disabled=item.active||s.locked
            level.value=s.level
            duration.value=s.duration||'standard'
            duration.disabled=item.active||s.mode===1
            const settings=s.vision||{mode:'auto'}
            const options=[['auto','自动 · 优先控件'],['controls','仅控件 · 禁止截图'],['vision','优先截图'],['ocr','本机 OCR · 只发送文字和位置']]
            for(const m of s.visionModels||[])options.push(['helper:'+m.key,'视觉辅助 · '+m.label])
            const choice=settings.mode==='helper'?'helper:'+settings.helper:settings.mode
            if(!options.some(([key])=>key===choice))options.push([choice,'辅助模型已不可用，请重新选择'])
            vision.setItems(options,choice)
            vision.disabled=item.active||s.level!=='full'
            transmission.value=settings.incremental===false?'full':'delta'
            transmission.disabled=vision.disabled||!['auto','vision'].includes(settings.mode)
            visionHint.textContent=vision.disabled?'截图及视觉操作需要完全访问。':
              settings.mode==='helper'?'截图发给已授权的辅助模型，主模型只接收观察文字。请求分别计费。':
              settings.mode==='controls'?'本轮不允许截图、OCR 和坐标操作。':
              '主模型不支持图片时使用 Windows OCR。增量截图只用于主模型直接看图。可在提供商设置中添加支持图片的 Chat Completions 模型作为助手。'
            admin.value=s.admin||'off'
            admin.disabled=item.active||s.mode===1||s.level!=='full'||!s.adminAvailable
            adminHint.textContent=s.level!=='full'?'仅完全访问可使用管理员应用。':
              !s.adminAvailable?'当前版本缺少 Windows x64 管理员辅助程序。':
              '检测到管理员窗口时，需手动确认 Windows 提权及目标应用。仅授权所选窗口和同进程所属弹窗。在聊天框点「暂停」，双击Esc 可停止。'
            scope.textContent=['普通聊天','查阅模式','编程模式'][s.mode]+' · 电脑操作权限'
            hint.textContent=(s.locked?'跟随当前会话权限。':'仅对此模式生效。')+cuHints[s.level]
          }
          const loadLevel=()=>call('computerSettings').then(render).catch(e=>{hint.textContent=providerError(e)})
          void loadLevel()
          vision.onchange=transmission.onchange=async()=>{
            const [mode,helper]=vision.value.split(':')
            vision.disabled=transmission.disabled=true
            try{render(await call('setComputerVision',{mode,helper,incremental:transmission.value==='delta'}))}
            catch(e){await loadLevel();message.textContent=providerError(e)}
          }
          duration.onchange=async()=>{
            const value=duration.value
            duration.disabled=true
            try{render(await call('setComputerDuration',value))}
            catch(e){await loadLevel();message.textContent=providerError(e)}
          }
          admin.onchange=async()=>{
            const value=admin.value
            admin.disabled=true
            try{render(await call('setComputerAdmin',value))}
            catch(e){await loadLevel();message.textContent=providerError(e)}
          }
          level.onchange=async()=>{
            const value=level.value
            level.disabled=true
            if(value==='full'&&!await ask('cuFull',scope.textContent))return loadLevel()
            try{render(await call('setComputerLevel',value))}
            catch(e){await loadLevel();message.textContent=providerError(e)}
          }
        }
      }
      if(item.issue||!item.compatible||item.active||item.update&&!item.canInstall){
        box.append(el('small','plugin-warning',item.issue||(item.active?'任务结束后可停用、回退或卸载':
          item.update&&!item.canInstall?'新版不可用，请检查目录有效期和兼容范围':'需要兼容的主程序版本与 Windows 架构')))
      }
      box.append(controls,busy)
      rows.set(item.id,{bar,percent,controls,busy})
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
      refresh.disabled=next.checking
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
