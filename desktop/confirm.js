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
    project:['folder-plus','信任并添加此项目？','查阅模式可读取文件，编程模式可读写文件和执行命令，<strong>权限不限于此文件夹</strong>。添加后，切换或恢复编程模式将不再询问。','folder-open','项目文件夹','信任并添加'],
    remove:['trash-2','删除这条会话？','你可以在「设置 → 回收站」中还原这条会话。','message-square','会话标题','移到回收站'],
    removeProject:['folder-minus','删除这个项目？','项目及其当前会话将一起移到应用回收站，可整体还原。<strong>不会删除磁盘上的项目文件。</strong>','folder','项目及会话','移到回收站'],
    purge:['trash-2','永久删除？','所选记录和包含的会话将永久删除，<strong>无法撤销</strong>。项目源文件不受影响。','trash-2','删除内容','永久删除'],
    retention:['clock-3','更改自动删除时间？','按移入回收站的时间计算，已到期的项目和会话将立即永久删除。','clock-3','即将清理','确认更改'],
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
