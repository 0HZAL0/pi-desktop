const computerUI=(()=>{
  let shownId,installed=false,on=false,saving=false,revision=0,activityState
  const rules={inherit:'跟随全局',allow:'始终允许',ask:'每次询问',read:'仅观察',deny:'禁止访问'}
  const events={...rules,once:'允许一次',turn:'本轮允许',selected:'已选窗口',admin:'管理员授权',cancel:'已拒绝',full:'完全访问'}
  const states={observe:'正在观察',foreground:'正在操控',background:'正在后台操作',thinking:'正在思考',waiting:'正在等待',paused:'已暂停',assist:'需要你协助'}
  function draw(){
    const b=by('computer-tool')
    b.hidden=!installed||!chat||chat.mode===1||!!chat.unlinked
    by('cu-settings').hidden=b.hidden
    b.ariaPressed=String(on)
    b.ariaLabel=on?'关闭电脑操作':'启用电脑操作'
    b.dataset.state=on?activityState||'':''
    b.dataset.tip=(on?(states[activityState]||'电脑操作已启用')+' · 点击关闭':'启用电脑操作')+' · 右键设置'
  }
  async function sync(){
    const token=++revision
    if(shownId!==chat?.id){
      shownId=chat?.id
      activityState=null
      on=false
      draw()
    }
    if(!installed||!chat||chat.mode===1){on=false;draw();return}
    try{
      const s=await call('computerSettings')
      if(token===revision&&s.id===chat?.id){on=s.enabled;draw()}
    }catch(e){if(token===revision){on=false;draw();note(providerError(e))}}
  }
  function init(){
    const b=by('computer-tool')
    b.onclick=async()=>{
      if(!ready||saving||b.hidden)return
      const id=chat.id
      saving=true
      ++revision
      try{
        const s=await call('setComputerEnabled',{id,on:!on})
        if(id===chat?.id){on=s.enabled;activityState=null;draw()}
      }catch(e){note(providerError(e))}
      finally{saving=false;void sync()}
    }
    by('cu-settings').onclick=()=>{if(ready&&!modal.open)void settings()}
    b.oncontextmenu=e=>{e.preventDefault();if(ready&&!modal.open)void settings()}
  }
  async function settings(back){
    const owner=chat,previous=by('list').firstElementChild
    let s
    try{s=await call('computerSettings')}catch(e){return note(providerError(e))}
    if(chat!==owner||!installed||(back?!modal.open||!previous?.isConnected:modal.open))return
    if(s.id!==owner?.id)return
    if(s.locked)return note('请在聊天或编程模式下设置电脑操作')
    const scope=s.mode===2?'编程模式':'普通聊天'
    let page='',pending=false,panel
    const alive=()=>chat===owner&&panel?.isConnected&&modal.open
    const set=(key,value)=>call('computerPreference',{id:s.id,key,value})
    async function save(fn,apply){
      if(pending||!alive())return
      pending=true
      const old=panel
      panel.inert=true
      try{
        const next=await fn()
        if(!alive()||panel!==old)return
        if(next&&next.id===owner.id)s=next
        if(apply)apply()
        else show(page,0)
      }catch(e){
        if(alive()&&panel===old){note(providerError(e));show(page,0)}
      }finally{old.inert=false;pending=false}
    }
    function show(next,direction){
      const resize=motion.measure(modal),direct=!modal.open
      page=next
      const title=next||'电脑操作（Computer Use）'
      const leave=next?()=>show('',-1):back
      panel=direct?el('div','provider-panel'):providerPanel(title,leave)
      if(!leave)by('back').hidden=true
      panel.classList.add('cu-settings')
      const add=(...nodes)=>panel.append(...nodes)
      const hint=text=>el('small','',text)
      const heading=text=>add(el('h3','',text))
      function row(label,control){
        const line=el('label','cu-line')
        line.append(el('span','',label),control)
        return line
      }
      function toggle(key,label,admin=false){
        const value=()=>admin?s.admin!=='off':s.prefs[key]
        const b=providerSwitch(label,value(),v=>save(()=>admin?call('setComputerAdmin',v?'turn':'off'):set(key,v),
          ()=>{b.ariaChecked=String(value())}))
        b.disabled=s.active||admin&&(s.level!=='full'||!s.adminAvailable)
        add(b)
        return b
      }
      function link(name,glyph){
        const b=button(glyph,name,()=>show(name,1))
        b.classList.add('cu-line')
        b.append(icon('chevron-right'))
        add(b)
      }
      const p=s.prefs
      if(s.active)add(hint('任务运行中，结束后重新打开即可修改设置。'))
      if(next==='应用访问管理'){
        add(hint('仅对当前模式生效。始终允许仅免除已核实应用的普通控件确认。限制规则也适用于同名程序。选择「跟随全局」移除规则。'))
        const b=button('plus','添加应用',()=>save(()=>set('add')))
        b.disabled=s.active
        add(b)
        for(const app of p.apps){
          const name=app.exe.split('\\').pop()
          const select=formSelect(name,Object.entries(rules),app.rule)
          select.disabled=s.active
          select.onchange=()=>save(async()=>{
            const rule=select.value
            if(rule==='allow'&&!await ask('cuAllow',app.exe))return
            return set('rule',{exe:app.exe,rule})
          })
          add(row(name,select),hint(app.exe))
        }
      }else if(next==='授权记录'){
        add(hint('仅保留当前模式最近 100 条记录，不保存窗口内容。'))
        for(const event of p.history){
          const line=el('div','cu-log')
          line.append(el('span','',event.app+' · '+(events[event.rule]||event.rule)),hint(new Date(event.at).toLocaleString()))
          add(line)
        }
        if(!p.history.length)add(hint('暂无授权记录'))
        else{
          const clear=button('trash-2','清空记录',()=>save(async()=>await ask('cuClear',scope)?set('clear'):null))
          clear.disabled=s.active
          add(clear)
        }
      }else{
        heading(scope+' · 桌面应用')
        add(hint('当前对话可从输入框开关电脑操作。以下默认值仅影响新对话，网页权限在设置的「内置浏览器」中管理。'))
        toggle('defaultOn','新对话默认启用')
        heading('操作权限')
        const levels=segments({read:'仅观察',ask:'询问授权',full:'完全访问'},s.level==='turn'?'ask':s.level,
          value=>save(async()=>{
            if(value==='full'&&s.level!=='full'&&!await ask('cuFull',scope))return
            return call('setComputerLevel',value)
          },update))
        levels.inert=s.active
        const description=hint('')
        add(levels,description)
        const admin=toggle('admin','允许操作管理员应用',true)
        const adminHint=hint(s.adminAvailable?'需要时由你确认 Windows 提权和目标窗口。':'未安装可用的管理员辅助程序。')
        add(adminHint)
        link('应用访问管理','app-window')
        heading('视觉识别')
        const mode=formSelect('视觉模式',[['auto','自动'],['ocr','仅本机识别'],['controls','禁止截图']])
        const helper=formSelect('视觉辅助模型')
        const helperRow=row('视觉辅助模型',helper),privacy=hint('')
        const fold=el('div','fold-region'),clip=el('div','')
        clip.append(helperRow)
        fold.append(clip)
        const visionGroup=el('div','cu-vision')
        visionGroup.append(row('视觉模式',mode),fold)
        add(visionGroup,privacy)
        function update(){
          const full=s.level==='full'
          levels.setValue(s.level==='turn'?'ask':s.level)
          description.textContent={read:'仅查看所选窗口的控件和文字。',ask:'操作前询问，可选择仅本次、本轮或始终允许。',turn:'沿用原有本轮授权。重新选择询问授权可逐次确认。',full:'可启动应用、控制键鼠和跨软件传递内容。普通点击自动授权，识别到敏感桌面控件时单独询问。应用限制仍生效，内置浏览器权限独立设置。'}[s.level]
          admin.disabled=s.active||!full||!s.adminAvailable
          adminHint.hidden=!full
          const v=s.vision
          mode.value=v.mode==='helper'?'auto':v.mode
          mode.disabled=s.active||!full
          const choices=[['','跟随当前模型'],...s.visionModels.map(m=>[m.key,m.label])]
          if(v.helper&&!choices.some(([key])=>key===v.helper))choices.push([v.helper,'模型已不可用'])
          helper.setItems(choices,v.helper)
          helper.disabled=s.active||!full
          fold.inert=mode.value!=='auto'||!full
          privacy.textContent=!full?'截图和坐标操作仅在完全访问下可用。':{
            helper:'截图只发送给已授权的辅助模型，主模型接收文字结果。',auto:'优先使用控件，必要时发送截图。模型不支持图片时使用本机识别。',
            controls:'不截图，不使用 OCR 或坐标操作。',ocr:'仅发送本机识别的文字和位置，不发送截图。'
          }[v.mode]
        }
        mode.onchange=()=>save(()=>call('setComputerVision',{mode:mode.value,incremental:true}),update)
        helper.onchange=()=>save(()=>call('setComputerVision',{mode:helper.value?'helper':'auto',helper:helper.value,incremental:true}),update)
        update()
        heading('外观与提示')
        toggle('border','显示屏幕边框')
        toggle('pointer','显示虚拟光标')
        toggle('sound','接管提示音')
        heading('安全与隐私')
        link('授权记录','history')
        const reset=button('rotate-ccw','恢复默认设置',()=>save(async()=>await ask('cuReset',scope)?set('reset'):null))
        reset.disabled=s.active
        add(reset,hint('双击 Esc 停止电脑操作'))
      }
      if(direct){
        delete modal.dataset.fromComposer
        dialog(title,[list=>list.append(panel)])
      }else{
        resize()
        if(direction)motion.page(direction)
        if(!leave)by('close').focus()
      }
    }
    show('',1)
  }
  return {init,sync,settings,plugin(value){installed=value;draw();void sync()},activity(progress){activityState=progress?.activity;draw()}}
})()
