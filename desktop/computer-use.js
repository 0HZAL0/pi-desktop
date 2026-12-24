function computerStep({target,action}){
  const label={observe:'读取控件',click:'点击并检查',drag:'绘图并检查',fill:'填写并回读',image:'读取测试页图像',ocr:'识别文字'}
  const targetLabel={web:'浏览器',other:'第二个标签页',editor:'编辑器',excel:'Excel'}
  const line=by('cu-status')
  if(line)line.textContent=(targetLabel[target]||'测试窗口')+' · '+(label[action]||'执行操作')
}
async function openComputerUse(back=settings){
  const before=by('list').firstElementChild
  let options
  try{options=await call('cuOptions')}catch(e){return note(providerError(e))}
  if(!modal.open||!before?.isConnected)return
  if(!options)return note('请先在插件市场安装并启用 Computer Use')
  const resize=motion.measure(modal),panel=providerPanel('Computer Use',leave)
  const {scenarios,readOnly}=options
  const choose=formSelect('测试任务',Object.entries(scenarios).map(([k,v])=>[k,v.title]),'release')
  const grant=formSelect('允许的操作',[['observe','仅观察'],...readOnly?[]:[['confirm','每步操作前确认'],['task','允许本次任务操作测试目标']]],'observe')
  const prompt=el('textarea',''),hint=el('p','update-hint'),status=el('p','update-hint')
  prompt.ariaLabel='任务描述'
  prompt.rows=4
  prompt.maxLength=1500
  status.id='cu-status'
  status.setAttribute('role','status')
  const output=el('div','cu-answer')
  const what=el('div','provider-fields cu-lab')
  const address=el('input','')
  address.type='url'
  address.ariaLabel='网页地址'
  address.placeholder='https://example.com/'
  address.maxLength=1500
  const second=address.cloneNode()
  const helper=formSelect('图片接收模型',[['','使用会话模型看图'],...options.helpers.map(id=>[id,'辅助看图 · '+id])],'')
  second.ariaLabel='第二个网页地址'
  second.placeholder='第二个网页地址'
  const start=button('play','开始任务',run),stop=button('square','停止',cancel)
  const stopOther=button('square','停止其他窗口的任务',()=>{
    if(otherJob)call('cuStop',otherJob).catch(e=>note(providerError(e)))
  })
  const profile=el('div','cu-profile')
  const open=button('globe','打开专用浏览器',()=>manage('open'))
  const reset=button('trash-2','清除专用资料',()=>manage('reset'))
  profile.append(open,reset)
  let running=false,otherJob
  status.updateComputerLock=id=>{
    otherJob=id
    if(running)return
    stopOther.hidden=!id
    start.disabled=open.disabled=reset.disabled=!!id
    if(id)status.textContent='其他窗口正在使用 Computer Use'
    else if(status.textContent==='其他窗口正在使用 Computer Use')status.textContent=''
  }
  start.classList.add('primary')
  stop.hidden=true
  function change(){
    const s=scenarios[choose.value]
    address.hidden=!s.custom
    second.hidden=!s.paired
    helper.hidden=s.perception!=='image'
    helper.value=''
    profile.hidden=!s.persistent
    prompt.value=s.prompt
    const input=s.editor||s.notepad||s.excel||s.editable||s.canvas
    grant.value=input&&!readOnly?'confirm':'observe'
    grant.disabled=readOnly||!input
    const webHint=s.persistent?'请先在专用窗口自行登录并关闭窗口，再读取指定地址的前 3200 字符':
      s.paired?'临时浏览器，分别读取两页的前 3200 字符':'临时浏览器，只读当前页的前 3200 字符'
    hint.textContent=[s.custom&&!s.perception&&webHint,s.url,s.frameUrl,s.editor&&'独立写字板',
      s.notepad&&'新建临时文件，保存并核对后清理。已有记事本打开时不会运行',
      s.electron&&'新建独立 VS Code 窗口，只读取其中的测试资料',
      s.excel&&(s.table?'Excel A1:B2，保存临时副本并重开核对，结束后删除':'独立 Excel 工作簿 A1'),
      s.perception==='image'?'发送网页视口或局部截图，最多四次':s.perception==='ocr'?'本机识别，发送文字和边界，最多四次':'仅读取指定范围的文字',
      (s.editor||s.excel&&!s.table)&&'测试文档将在任务结束时关闭，不保存'].filter(Boolean).join(' · ')
    status.textContent=otherJob?'其他窗口正在使用 Computer Use':''
    output.textContent=''
  }
  function cancel(){
    if(!running)return
    status.textContent='正在停止…'
    call('cuStop').catch(e=>note(providerError(e)))
  }
  async function manage(operation){
    if(running)return
    running=open.disabled=reset.disabled=start.disabled=choose.disabled=address.disabled=prompt.disabled=true
    stop.hidden=operation==='reset'
    output.textContent=''
    status.textContent=operation==='open'?'登录完成后请关闭专用窗口，模型未连接。':'等待清除确认…'
    try{
      const done=await call('cuProfile',{operation})
      status.textContent=!done?'已取消':operation==='open'?'专用窗口已关闭':'专用资料已清除'
    }catch(e){status.textContent=providerError(e)}
    finally{
      running=open.disabled=reset.disabled=start.disabled=choose.disabled=address.disabled=prompt.disabled=false
      stop.hidden=true
      status.updateComputerLock(otherJob)
    }
  }
  function leave(){
    cancel()
    modal.removeEventListener('close',cancel)
    back()
  }
  async function run(){
    if(running)return
    running=true
    const disabled=grant.disabled
    start.hidden=choose.disabled=grant.disabled=prompt.disabled=address.disabled=second.disabled=helper.disabled=open.disabled=reset.disabled=true
    stop.hidden=false
    output.textContent=''
    status.textContent='正在准备本次任务…'
    try{
      const result=await call('cuRun',{id:chat.id,name:choose.value,url:address.value,second:second.value,helper:helper.value,mode:grant.value,prompt:prompt.value})
      output.textContent=result.text+(result.readback!=null?'\n\n应用回读\n'+(result.readback||'空白'):'')
      status.textContent=(result.notice||'已结束')+' · 工具调用 '+result.calls+' 次 · 模型请求 '+result.requests+' 次'
    }catch(e){status.textContent=providerError(e)}
    finally{
      running=false
      stop.hidden=true
      start.hidden=choose.disabled=prompt.disabled=address.disabled=second.disabled=helper.disabled=open.disabled=reset.disabled=false
      grant.disabled=disabled
      status.updateComputerLock(otherJob)
    }
  }
  modal.addEventListener('close',cancel,{once:true})
  choose.onchange=change
  change()
  status.updateComputerLock(options.otherJob)
  what.append(el('p','update-hint','直接在普通聊天中描述任务。完全访问时可说“打开计算器，截图查看当前显示”。以下仅供独立测试。'),
    el('strong','','测试范围'),choose,address,second,profile,helper,hint,el('strong','','任务描述'),prompt,grant,
    el('p','update-hint','使用会话模型单独运行，不保存对话。连按两次 Esc 或关闭此页可停止。'),start,stop,stopOther,status,output)
  panel.append(what)
  resize()
  motion.page(1)
}
