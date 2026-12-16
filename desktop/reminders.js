const remindersUI=(()=>{
  const tones={soft:'轻柔提示',bell:'清脆铃声',drop:'水滴',duo:'双音提示',system:'系统默认',custom:'自定义'}
  const contents={title:'项目与会话',preview:'附回复预览',minimal:'仅提示状态'}
  const foreground={quiet:'仅后台提醒',sound:'前台也播放提示音'}
  const duringGame={mute:'全部静音',sound:'仅提示音',summary:'结束后汇总'}
  const rows=[
    ['desktop','bell','桌面通知'],
    ['sound','volume-2','提示音'],
    ['game','gamepad-2','游戏模式']
  ]
  let prefs,context,source,request=0
  // The toast is always silent. Use one audio path for preview and delivery.
  async function play({tone,volume}){
    const token=++request
    source?.stop()
    source=null
    if(!volume)return
    context??=new AudioContext()
    await context.resume()
    const gain=context.createGain()
    gain.gain.value=volume/100
    gain.connect(context.destination)
    let buffer
    if(tone==='custom'||tone==='system'){
      const bytes=await call('reminderAudio',tone)
      buffer=await context.decodeAudioData(new Uint8Array(bytes).buffer)
    }else{
      const notes={
        soft:[[0,660,.30,.18],[.10,880,.42,.13]],
        bell:[[0,1046,.68,.20],[0,2096,.32,.06],[0,3136,.16,.035]],
        drop:[[0,490,.36,.25,520]],
        duo:[[0,523,.23,.22],[.17,784,.35,.20]]
      }[tone]
      const rate=context.sampleRate
      buffer=context.createBuffer(1,Math.ceil(rate*.7),rate)
      const samples=buffer.getChannelData(0)
      for(const [start,hz,length,amp,rise=0] of notes){
        for(let i=0;i<length*rate;i++){
          const t=i/rate
          const envelope=Math.min(1,t/.009)*Math.exp(-6*t/length)*Math.min(1,(length-t)/.02)
          samples[Math.round(start*rate)+i]+=amp*envelope*Math.sin(2*Math.PI*(hz*t+rise*t*t/(2*length)))
        }
      }
    }
    if(token!==request)return
    source=context.createBufferSource()
    source.buffer=buffer
    source.connect(gain)
    source.start(0,0,Math.min(8,buffer.duration))
  }
  function error(e){
    const status=by('reminder-error')
    const text=e.message.split('Error: ').pop()
    if(status&&modal.open)status.textContent=text
    else note(text)
  }
  async function set(key,value){
    by('reminder-error').textContent=''
    try{
      const result=await call('setReminder',{key,value})
      sync(result)
    }catch(e){sync(prefs);error(e)}
  }
  function sync(value){
    prefs=value
    if(!by('reminder-desktop'))return
    const summaries={
      desktop:'Windows 通知 · '+contents[prefs.content],
      sound:tones[prefs.tone]+' · '+prefs.volume+'% · '+foreground[prefs.foreground],
      game:'全屏游戏期间 · '+duringGame[prefs.duringGame]
    }
    for(const [key] of rows){
      by('reminder-'+key).ariaChecked=String(prefs[key])
      by('summary-'+key).textContent=summaries[key]
    }
    for(const group of document.querySelectorAll('[data-reminder]')){
      const choice=prefs[group.dataset.reminder]
      for(const [i,b] of [...group.children].entries()){
        b.ariaPressed=String(b.value===choice)
        if(b.value===choice)group.style.setProperty('--index',i)
      }
    }
    by('reminder-file').textContent=prefs.file||'选择本地音频'
    by('reminder-volume').value=prefs.volume
    by('reminder-percent').textContent=prefs.volume+'%'
  }
  function choices(key,items){
    const control=segments(items,prefs[key],value=>set(key,value))
    control.dataset.reminder=key
    return control
  }
  function buildSound(panel){
    const grid=el('div','tone-options')
    grid.dataset.reminder='tone'
    async function chooseFile(){
      try{
        const result=await call('chooseReminderTone')
        if(result){
          sync(result)
          await play(result)
        }
      }catch(e){error(e)}
    }
    for(const [key,name] of Object.entries(tones)){
      const b=button(null,name,()=>key==='custom'&&!prefs.file?chooseFile():set('tone',key))
      b.value=key
      grid.append(b)
    }
    const file=button('folder-open','选择本地音频',chooseFile)
    file.lastChild.id='reminder-file'
    file.className='tone-file'
    const volume=el('div','tone-volume')
    const slider=el('input','')
    Object.assign(slider,{type:'range',min:0,max:100,id:'reminder-volume',ariaLabel:'提示音音量'})
    const percent=el('output','')
    percent.id='reminder-percent'
    slider.oninput=()=>{percent.textContent=slider.value+'%'}
    slider.onchange=()=>set('volume',slider.valueAsNumber)
    const preview=button('play','试听',()=>{
      by('reminder-error').textContent=''
      play({...prefs,volume:slider.valueAsNumber}).catch(error)
    })
    preview.id='reminder-play'
    volume.append(el('span','','音量'),slider,percent,preview)
    panel.append(grid,file,volume,el('small','','查看当前会话时'),choices('foreground',foreground))
  }
  function render(){
    const section=el('section','reminder-settings')
    section.ariaLabel='对话完成提醒'
    for(const [key,glyph,label] of rows){
      const row=el('div','row')
      const fold=el('div','fold-region'),inner=el('div',''),panel=el('div','reminder-panel')
      fold.id='options-'+key
      fold.inert=true
      const expand=button(glyph,label,()=>{
        fold.inert=!fold.inert
        expand.ariaExpanded=String(!fold.inert)
      })
      expand.ariaExpanded='false'
      expand.setAttribute('aria-controls',fold.id)
      const summary=el('em','')
      summary.id='summary-'+key
      expand.lastChild.append(summary)
      expand.append(icon('chevron-down'))
      const toggle=button(null,'',()=>set(key,!prefs[key]))
      toggle.setAttribute('role','switch')
      toggle.ariaLabel=label
      toggle.id='reminder-'+key
      toggle.append(el('span','toggle'))
      row.append(expand,toggle)
      if(key==='desktop')panel.append(choices('content',contents),el('small','','整轮回复完成或失败时通知，主动停止时不提醒。点击通知打开对应会话。'))
      if(key==='sound')buildSound(panel)
      if(key==='game')panel.append(choices('duringGame',duringGame),el('small','','自动识别全屏游戏。退出全屏后恢复提醒，汇总模式只补发一次。'))
      inner.append(panel)
      fold.append(inner)
      section.append(row,fold)
    }
    const status=el('small','provider-status')
    status.id='reminder-error'
    status.setAttribute('role','status')
    section.append(status)
    by('attachment-summary').closest('.row').after(section)
    sync(prefs)
  }
  return {render,sync,play}
})()
