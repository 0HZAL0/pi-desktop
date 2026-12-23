let updateState
function updateSummary(){
  if(!updateState)return '通过 GitHub Releases 检查新版本'
  const {phase,version,latest,progress}=updateState
  if(phase==='downloading')return '正在下载 v'+latest+' · '+progress+'%'
  if(phase==='ready')return 'v'+latest+' 已准备安装'
  if(phase==='available'||phase==='web')return '发现新版本 v'+latest
  return '当前版本 v'+version+' · GitHub Releases'
}
function showUpdateStatus(state){
  updateState=state
  const {phase,version,latest,progress,installed,checkedAt,autoUpdate}=state
  const available=['available','web','ready','downloading'].includes(phase)
  by('profile').classList.toggle('has-update',available)
  if(!by('update-action')){
    const summary=by('update-summary')
    if(summary)summary.textContent=updateSummary()
    return
  }
  const action=by('update-action'),message=by('update-message')
  const time=checkedAt?new Date(checkedAt).toLocaleString('zh-CN',{hour12:false}):''
  const descriptions={
    idle:'通过 GitHub Releases 检查正式版',
    checking:'正在检查 GitHub Releases…',
    current:'已是最新版本 · '+time,
    web:'发现 v'+latest+'，请从发布页下载',
    available:installed?'发现 v'+latest+' · '+(state.size/1048576).toFixed(1)+' MB':'发现 v'+latest+'，请从发布页下载',
    downloading:'正在下载 v'+latest+' · '+progress+'%',
    ready:'v'+latest+' 校验通过'+(autoUpdate?'，退出时自动安装':'，可退出并安装'),
    installing:'正在启动安装程序…'
  }
  by('update-version').textContent='Pi Desktop  v'+version
  message.textContent=state.error||descriptions[phase]
  if(state.retryAt&&phase!=='checking'){
    const retry=new Date(state.retryAt).toLocaleString('zh-CN',{hour12:false})
    const result=phase==='current'?'发布页显示已是最新版本 · '+time:message.textContent
    message.textContent=result+'。GitHub API 已限流，'+retry+' 后可重试'
  }
  const [label,command]=({
    available:installed?['下载更新','downloadUpdate']:['前往下载','updateReleases'],
    web:['前往下载','updateReleases'],
    downloading:['取消下载','cancelUpdate'],
    ready:['退出并安装','installUpdate'],
    checking:['检查中…'],installing:['安装中…']
  })[phase]||['检查更新','checkUpdates']
  action.textContent=label
  action.disabled=!command
  action.onclick=()=>call(command).catch(e=>{message.textContent=e.message.split('Error: ').pop()})
  const meter=by('update-progress')
  meter.hidden=phase!=='downloading'
  meter.value=progress
  for(const key of ['autoCheck','autoUpdate'])by(key).ariaChecked=String(state[key])
  const group=by('update-frequency')
  const slide=motion.selection(group)
  group.closest('.fold-region').inert=!state.autoCheck
  for(const option of group.children){
    option.disabled=!state.autoCheck
    option.setAttribute('aria-pressed',String(Number(option.dataset.days)===state.intervalDays))
  }
  slide(group)
}
function manageUpdates(){
  const resized=motion.measure(modal)
  modal.classList.remove('chat-search','library')
  modal.classList.add('managing')
  by('back').hidden=false
  by('back').onclick=settings
  by('filter').hidden=by('feature-footer').hidden=true
  by('heading').textContent='软件更新'
  const list=by('list')
  list.replaceChildren()
  const card=el('div','update-card')
  card.innerHTML=`<div><strong id="update-version"></strong>
    <div id="update-message" role="status"></div></div>
    <button id="update-action" class="primary"></button>
    <progress id="update-progress" max="100" hidden></progress>`
  list.append(card)
  for(const [key,symbol,label,detail] of [
    ['autoCheck','refresh-cw','自动检查更新','按所选频率检查 GitHub 正式版'],
    ['autoUpdate','download','自动更新','发现新版本时自动下载，退出应用后安装']
  ]){
    const b=button(symbol,label,async()=>{
      try{await call('updateSettings',{key,value:!updateState[key]})}
      catch{by('update-message').textContent='无法保存设置，请重试'}
    })
    b.id=key
    if(info.portable&&key==='autoUpdate')b.hidden=true
    b.setAttribute('role','switch')
    b.ariaLabel=label
    b.lastChild.append(el('em','',detail))
    b.append(el('span','toggle'))
    list.append(b)
    if(key==='autoCheck'){
      const group=el('div','library-options')
      group.id='update-frequency'
      group.setAttribute('role','group')
      group.ariaLabel='自动检查频率'
      for(const [days,text] of [[0,'每次启动'],[1,'每天'],[3,'每三天'],[7,'每周']]){
        const option=button(null,text,async()=>{
          if(updateState.intervalDays===days)return
          try{await call('updateSettings',{key:'intervalDays',value:days})}
          catch{by('update-message').textContent='无法保存检查频率，请重试'}
        })
        option.dataset.days=days
        option.append(el('i','option-marker'))
        group.append(option)
      }
      bindSlider(group)
      const fold=el('div','fold-region'),inner=el('div','')
      inner.append(group)
      fold.append(inner)
      list.append(fold)
    }
  }
  list.append(button('external-link','查看 GitHub 发布页',()=>call('updateReleases')))
  if(!updateState.installed)list.append(el('p','update-hint',info.portable?'请下载 x64 便携 ZIP，退出后备份 Data 和 Workspace，仅替换 App 文件夹。':'当前为非安装版，可检查版本并前往发布页下载。自动安装仅在 Windows 安装版生效。'))
  showUpdateStatus(updateState)
  resized()
  motion.page(1)
  by('back').focus()
  if(!['downloading','ready','installing'].includes(updateState.phase))call('checkUpdates')
}
