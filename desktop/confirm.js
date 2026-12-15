let confirmation=document.createElement('dialog')

function ask(kind,detail){
  if(confirmation.open)return Promise.resolve(false)
  // A close event can still be queued when a second prompt opens.
  confirmation.remove()
  const dialog=confirmation=document.createElement('dialog')
  dialog.id='confirmation'
  dialog.setAttribute('closedby','any')
  dialog.setAttribute('aria-labelledby','confirm-heading')
  dialog.setAttribute('aria-describedby','confirm-warning confirm-path')
  document.body.append(dialog)
  const [symbol,title,warning,detailIcon,label,action]={
    code:['square-terminal','进入编程模式？','Pi 可以直接读写文件、执行命令，<strong>权限不限于当前工作目录</strong>。请仅在信任项目和模型时继续。','folder-open','工作目录','进入编程模式'],
    remove:['trash-2','删除这条对话？','这条对话将从历史记录中移除，本地会话文件会移到回收站。','message-square','对话标题','移到回收站'],
    link:['external-link','打开外部链接？','此链接将在默认浏览器中打开。请确认你信任目标网站。','link','目标网址','打开链接']
  }[kind]
  // Only static UI strings enter the template. Treat titles, paths and URLs as text.
  confirmation.innerHTML=`<form method="dialog">
    <header>
      <span class="confirm-icon"><i data-lucide="${symbol}"></i></span>
      <strong id="confirm-heading">${title}</strong>
      <button value="cancel" aria-label="关闭"><i data-lucide="x"></i></button>
    </header>
    <p id="confirm-warning">${warning}</p>
    <div class="confirm-directory">
      <i data-lucide="${detailIcon}"></i>
      <div>${label}<bdi id="confirm-path"></bdi></div>
    </div>
    <footer>
      <button id="confirm-cancel" value="cancel" autofocus>取消</button>
      <button id="confirm-enter" class="primary" value="enter">${action}</button>
    </footer>
  </form>`
  confirmation.querySelector('#confirm-path').textContent=detail
  lucide.createIcons({root:confirmation})
  confirmation.returnValue='cancel'
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='enter'),{once:true})
    confirmation.showModal()
  })
}
