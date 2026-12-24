const {ipcRenderer}=require('electron')
ipcRenderer.once('windows',(_,data)=>{
  const by=id=>document.getElementById(id)
  const cancel=()=>ipcRenderer.send('choose-window',-1)
  by('cancel').onclick=cancel
  document.onkeydown=e=>{if(e.key==='Escape')cancel()}
  by('model').textContent=data.model
  by('scope').textContent={read:'仅观察，不允许操作。',ask:'每次操作前询问。',turn:'点击即允许本轮操作，下一轮首次操作再确认。',full:'完全访问，可发送截图、使用前台键鼠和剪贴板、拖放及保存文件，不再逐次询问。'}[data.level]
  const input=by('filter'),list=by('windows')
  const rows=data.windows.map(({app,title,pid,minimized},i)=>{
    const button=document.createElement('button')
    const name=document.createElement('strong'),caption=document.createElement('span')
    name.textContent=(minimized?'已最小化 · ':'')+app+' · PID '+pid
    caption.textContent=title
    button.append(name,caption)
    button.onclick=()=>ipcRenderer.send('choose-window',i)
    return button
  })
  const matches=q=>rows.filter(b=>b.textContent.toLowerCase().includes(q.toLowerCase().trim()))
  if(data.query&&matches(data.query).length)input.value=data.query
  input.oninput=()=>{
    const visible=matches(input.value)
    list.replaceChildren(...visible)
    if(!visible.length)list.textContent='没有匹配窗口，请清空搜索或还原最小化的窗口后重试。'
  }
  input.oninput()
  input.focus()
})
