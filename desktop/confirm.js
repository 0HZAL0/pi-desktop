let confirmation=document.createElement('dialog')

function ask(kind,detail){
  if(confirmation.open)return Promise.resolve(false)
  const dialog=confirmation=document.createElement('dialog')
  dialog.id='confirmation'
  dialog.className='confirmation'
  motion.disposeDialog(dialog)
  dialog.setAttribute('closedby','any')
  dialog.setAttribute('aria-labelledby','confirm-heading')
  dialog.setAttribute('aria-describedby','confirm-warning confirm-path')
  document.body.append(dialog)
  const [symbol,title,warning,detailIcon,label,action,tone]={
    discardFile:['file-pen','放弃未保存的修改？','文件会保留磁盘上的版本。','file','文件','放弃修改','danger'],
    manualWrite:['file-pen','保存项目文件？','将先创建检查点。若文件已有外部更改，将中止保存。','file','文件','确认保存'],
    runWorkflow:['workflow','执行这项工作流？','将按顺序在新聊天中发送各步指令和上一步的响应，可能产生费用。','play','工作流','执行一次'],
    schedule:['clock','启用每天自动运行？','仅在客户端运行时按本机时间发送，错过不补跑。每一步可能产生费用。','clock','任务和时间','启用'],
    deleteWorkflow:['trash-2','移除这项工作流？','停止后续计划，保留运行记录和已有聊天。','workflow','工作流','移除','danger'],
    syncPrefs:['folder-sync','同步设备设置？','建议先备份。仅同步界面偏好、上下文策略、附件上限和并发数。','folder','选择目录后执行','选择目录'],
    clearMessages:['trash-2','清空待发消息？','将清除当前会话的追加指令、排队消息和待恢复副本。当前回复会继续生成。','messages-square','会话','清空','danger'],
    manualShell:['square-terminal','在此项目执行命令？','命令可操作项目以外的文件和系统。检查点只能覆盖部分项目文本，无法撤销命令的其他影响。','folder','目录和命令','执行一次'],
    compare:['columns-2','发送给多个模型？','每个模型会创建独立聊天并产生用量。仅发送本次输入，不包含已有历史。','messages-square','所选模型','开始对比'],
    eraseNote:['trash-2','删除这条资料？','本地资料将永久删除，已发送的引用保留在原会话中。','file','资料','删除','danger'],
    remote:['globe','允许本次外部请求？','将向以下地址发送所列请求。请先核对服务、内容和操作。','send','请求','允许本次'],
    fullAccess:['shield-alert','授予完全访问权限？','Pi 可以直接修改文件和执行命令。命令可能影响项目外的文件及系统，无法保证撤销。仅在信任项目和模型时开启。','folder','工作目录','授予完全访问'],
    revertFiles:['undo-2','恢复修改前的内容？','恢复前会校验当前文件，并保留反向检查点。不会撤销命令的网络请求、进程或其他系统副作用。','file-diff','将恢复','确认恢复'],
    clearUsage:['chart-column','清空使用统计？','所有请求统计将被永久删除，清空前的历史不会重新导入。聊天记录和项目文件会保留。','database','删除范围','清空统计','danger'],
    project:['folder-plus','信任并添加此项目？','查阅模式可读取文件，编程模式可读写文件和执行命令，<strong>权限不限于此文件夹</strong>。添加后，切换或恢复编程模式将不再询问。','folder-open','项目文件夹','信任并添加'],
    removeProject:['folder-minus','删除这个项目？','仅将当前模式下的项目和会话移到回收站，包含已归档的会话。<strong>不会删除磁盘上的项目文件。</strong>','folder','项目及会话','移到回收站','danger'],
    purge:['trash-2','永久删除？','所选记录和包含的会话将永久删除，<strong>无法撤销</strong>。项目源文件不受影响。','trash-2','删除内容','永久删除','danger'],
    retention:['clock-3','更改自动删除时间？','按移入回收站的时间计算，已到期的项目和会话将立即永久删除。','clock-3','即将清理','确认更改','danger'],
    link:['external-link','打开外部链接？','此链接将在默认浏览器中打开。请确认你信任目标网站。','link','目标网址','打开链接']
  }[kind]
  // Only static UI strings enter the template. Treat titles, paths and URLs as text.
  if(tone)dialog.dataset.tone=tone
  dialog.innerHTML=`<form method="dialog">
    <header>
      <span class="confirm-icon"><i data-lucide="${symbol}"></i></span>
      <strong id="confirm-heading">${title}</strong>
      <button value="cancel" aria-label="关闭"><i data-lucide="x"></i></button>
    </header>
    <p id="confirm-warning" class="confirm-warning">${warning}</p>
    <div class="confirm-directory">
      <i data-lucide="${detailIcon}"></i>
      <div>${label}<bdi id="confirm-path" class="confirm-path"></bdi></div>
    </div>
    <footer>
      <button id="confirm-cancel" value="cancel" autofocus>取消</button>
      <button id="confirm-enter" class="primary" value="enter">${action}</button>
    </footer>
  </form>`
  dialog.querySelector('#confirm-path').textContent=detail
  lucide.createIcons({root:dialog})
  dialog.returnValue='cancel'
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='enter'),{once:true})
    dialog.showModal()
  })
}
