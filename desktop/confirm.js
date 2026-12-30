let confirmation=document.createElement('dialog')

function ask(kind,detail,plan={}){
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
    removeAssistant:['trash-2','移入助手回收站？','默认保留历史会话。转交只影响后续回复，恢复助手不会撤回转交。资料库和工具授权不会转移。','message-square','关联会话与分支','继续','danger'],
    recycleAssistantChats:['trash-2','同时移入会话回收站？','关联会话和分支会按回收站保留期限清理。清理前可一并恢复。','message-square','即将移入','确认移入','danger'],
    copyAssistant:['copy','复制助手？','复制当前配置。共享库会同步内容变化，独立副本只复制已有文档。模式级资料仍按原设置生效。','copy','原助手','创建副本'],
    discardTool:['pencil','放弃未保存的编辑？','返回可继续编辑当前内容。','file','当前页面','放弃修改','danger'],
    discardFile:['file-pen','放弃未保存的修改？','文件会保留磁盘上的版本。','file','文件','放弃修改','danger'],
    manualWrite:['file-pen','保存项目文件？','将先创建检查点。若文件已有外部更改，将中止保存。','file','文件','确认保存'],
    runWorkflow:['workflow','执行这项工作流？','各步使用独立会话，上一阶段输出将发送给下一步模型。项目资料可能随输出传递，已确认完全访问的步骤可跨目录读写和运行命令，其余写入和命令需要审批，模型请求可能产生费用。','play','工作流','执行一次'],
    schedule:['clock','启用自动运行？','仅在客户端运行时按本机时间发送，错过不补跑。每一步可能产生费用。','clock','任务和时间','启用'],
    deleteWorkflow:['trash-2','移除这项工作流？','停止后续计划，保留运行记录和已有聊天。','workflow','工作流','移除','danger'],
    syncPrefs:['folder-sync','同步设备设置？','覆盖前会保存原配置副本。同步目录由你选择的服务传输。','folder','核对差异','确认同步'],
    continueBranch:['refresh-cw','从这次中断处继续？','将在当前会话中继续，之后的消息保留在原版本。文件和外部操作不会回滚。','messages-square','当前会话','继续'],
    discussionOnly:['messages-square','切换为仅讨论？','目标模型不支持调用工具。暂停的操作会保留，切回支持工具的模型后可继续。','messages-square','当前会话','仅讨论'],
    retryTools:['refresh-cw','确认重新执行这轮任务？','上次已请求修改文件、运行命令或操作应用。旧回答会保留，已执行的操作不会撤销。请先核对结果，避免重复执行。','messages-square','当前会话','已核对，继续'],
    clearMessages:['trash-2','清空待发消息？','将清除当前会话的追加指令、排队消息和待恢复副本。当前回复会继续生成。','messages-square','会话','清空','danger'],
    manualShell:['square-terminal','在此项目执行命令？','命令可操作项目以外的文件和系统。检查点只能覆盖部分项目文本，无法撤销命令的其他影响。','folder','目录和命令','执行一次'],
    compare:['columns-2','发送给多个模型？','每个模型会创建独立聊天并产生用量。仅发送本次输入，不包含已有历史。','messages-square','所选模型','开始对比'],
    modelDependency:['unlink','移除被引用的模型？','关联工作流和助手需要重新选择模型。保存提供商后更改生效。','box','受影响的配置','继续移除','danger'],
    clearPip:['trash-2','清理便携版 pip 缓存？','将删除公共及独立环境的下载缓存和构建缓存，不影响已安装的依赖。','hard-drive','清理范围','清理缓存','danger'],
    reclaimNote:['folder-input','重新关联这条资料？','将转到当前项目或助手，默认不参与检索。','file','资料','确认关联'],
    restoreDocs:['undo-2','恢复原版索引格式？','所有正文将重新放回应用索引。外部目录最后一份副本仍会保留。','file','存储位置','恢复','danger'],
    migrateDocs:['hard-drive','更改全部知识库存储？','新目录必须始终可用。请先备份，旧版软件无法读取去重索引。切换目录后，原目录保留最后一份副本，需自行保管。','file','目标','继续','danger'],
    cleanDocuments:['trash-2','永久清理选中的历史版本？','不能撤销。当前版本、手动保留及已引用版本不会清理，源文件不受影响。','file','知识库','永久清理','danger'],
    retainDocuments:['history','启用自动清理？','应用运行时每小时检查一次，永久清理超出规则的旧版本。保留当前版本、手动保留和消息引用。','file','保留策略','启用','danger'],
    sendOriginalPdf:['file','将完整 PDF 加入待发送附件？','发送时会把所有页面、嵌入内容和元数据交给当前模型服务。仅本轮使用，不自动切换备用模型。请确认文件中没有需要排除的内容。','paperclip','原文件','使用完整 PDF','danger'],
    removeEditedAttachment:['file','移除附件并放弃修改？','将从草稿中移除此附件，未应用的选区和编辑会丢失。','paperclip','附件','移除附件','danger'],
    discardSingleFile:['file','放弃未保存的文件修改？','关闭后会丢失编辑器中的修改。项目内已保存的内容不受影响。','file','文件','放弃修改','danger'],
    discardTablePreview:['file','关闭表格副本？','副本中的编辑会丢失，原回答不受影响。需要保留时请先导出。','table-2','表格','放弃修改','danger'],
    discardMediaPreview:['file','放弃未保存的源码修改？','已保存的作品版本和独立副本不受影响。','file-code-2','作品','放弃修改','danger'],
    discardTempWorkspace:['panel-right','离开新会话并放弃工作面板中的修改？','这个会话还没有发送消息。切换后将关闭临时标签页，无法恢复其中未保存的内容。','file','将放弃','放弃并切换','danger'],
    discardAttachmentPreview:['file','放弃未应用的附件修改？','关闭预览后保留原草稿附件，未应用的选区和编辑会丢失。','paperclip','附件','放弃修改','danger'],
    restoreDocument:['history','恢复此文档版本？','将以所选正文创建新版本，原文件和已有版本均保持不变。','file','文档','恢复'],
    replaceDocument:['file-text','选择新文件替换文档？','将重新提取正文，保留原作用域与检索开关。旧正文将保留在版本历史中。','file','当前资料','选择文件'],
    trashChats:['trash-2','将选中会话移入回收站？','只处理已选会话，保留其他分支。','message-square','已选会话','移入回收站','danger'],
    dissolveChatGroup:['folder-minus','解散会话分组？','所有会话和标签都会保留。','folder','分组','解散','danger'],
    trashMemory:['trash-2','移入记忆回收站？','停止后续调用，保留版本历史，可稍后恢复。','file','记忆','移入回收站','danger'],
    eraseBase:['trash-2','删除整个知识库？','该库的全部文档和关联都将移除。已引用的消息与独立副本保留。','file','知识库','删除','danger'],
    eraseNote:['trash-2','删除这条资料？','本地资料将永久删除，已发送的引用保留在原会话中。','file','资料','删除','danger'],
    restoreService:['undo-2','还原上次服务配置？','仅还原本地保存的服务地址和名称。服务将停用，清空工具授权，地址改变时清除认证。不会连接或更改远程服务。','globe','目标地址','还原配置'],
    remote:['globe','允许本次外部请求？','将向以下地址发送所列请求。请先核对服务、内容和操作。','send','请求','允许本次'],
    fullAccess:['shield-alert','授予完全访问权限？','当前会话和此项目的新会话都将允许 Pi 在系统账户权限范围内跨目录读写文件、运行命令和联网，无需逐次确认。项目外及未建立检查点的操作无法通过 Pi 撤销。管理员、浏览器和电脑操作权限仍需单独设置。','folder','工作目录','授予完全访问'],
    cuReset:['rotate-ccw','恢复电脑操作默认设置？','将关闭新对话默认启用和管理员操作，恢复询问授权，清除当前模式的应用规则和授权记录。已开启的会话保持原状态。','monitor','生效范围','恢复默认设置'],
    cuClear:['trash-2','清空授权记录？','不会更改应用访问规则。','monitor','生效范围','清空'],
    cuAllow:['shield-check','始终允许此应用？','仅对核实路径的应用免除普通控件操作确认，不会扩大当前模式权限。','monitor','应用路径','允许'],
    browserFull:['shield-alert','允许浏览器完全访问？','模型可自动操作网页、下载文件、导出资源和运行开发诊断。站点规则仍生效，上传、外部标签和敏感步骤保留独立保护。','globe','生效范围','允许完全访问'],
    cuFull:['shield-alert','允许自动定位并操作软件？','模型可启动软件、连续观察窗口、持续操作前台键鼠（每次最长 5 秒）、覆盖剪贴板、跨应用粘贴、拖放及保存文件。应用名、标题、控件文字和截图可能随会话保存并发给模型。普通点击自动授权。识别到提交、删除、支付等敏感桌面控件时会单独询问。坐标点击和快捷键可能无法识别风险。请避开敏感窗口，操作时请勿共用键鼠。','monitor','生效范围','允许完全访问'],
    mixedUndo:['undo-2','确认撤销本轮文件修改？','操作前会检查冲突并保留反向检查点，命令的外部影响无法撤销。','files','本次操作','确认撤销'],
    mixedRestore:['redo-2','确认恢复本轮文件修改？','操作前会检查冲突并保留反向检查点，命令的外部影响无法撤销。','files','本次操作','确认恢复'],
    closeDrafts:['file-warning','关闭窗口？','关闭后，以下内容将丢失。可返回编辑继续处理。','files','当前窗口','放弃并关闭','danger'],
    undoDelete:['trash-2','确认删除本轮新增的文件？','以下文件将从磁盘删除。操作前会检查冲突并保留反向检查点，命令的外部影响无法撤销。','file-diff','本次操作','确认删除','danger'],
    undoRecreate:['file-plus','重建已删除的文件？','操作前会检查冲突并保留反向检查点，命令的外部影响无法撤销。','file-diff','本次操作','确认重建'],
    revertFiles:['undo-2','恢复修改前的内容？','恢复前会校验当前文件，并保留反向检查点。不会撤销命令的网络请求、进程或其他系统副作用。','file-diff','本次操作','确认恢复'],
    clearUsage:['chart-column','清空使用统计？','所有请求统计将被永久删除，清空前的历史不会重新导入。聊天记录和项目文件会保留。','database','删除范围','清空统计','danger'],
    project:['folder-plus','信任并添加此项目？','查阅模式可读取文件，编程模式可读写文件和执行命令，<strong>权限不限于此文件夹</strong>。添加后，切换或恢复编程模式将不再询问。','folder-open','项目文件夹','信任并添加'],
    detachProject:['folder-minus','移除项目并保留会话？','保留当前模式的全部历史和分支，重新关联后可继续。磁盘上的文件不受影响。','folder','项目及会话','移除项目','normal'],
    removeProject:['folder-minus','删除这个项目？','仅将当前模式下的项目和会话移到回收站，包含已归档的会话。<strong>不会删除磁盘上的项目文件。</strong>','folder','项目及会话','移到回收站','danger'],
    purge:['trash-2','永久删除？','所选记录、会话、收藏、队列及关联检查点将永久删除，<strong>无法撤销</strong>。项目源文件不受影响。','trash-2','删除内容','永久删除','danger'],
    retention:['clock-3','更改自动删除时间？','按移入回收站的时间计算，已到期的内容将立即永久删除，包括符合规则的会话、项目、助手和记忆。','clock-3','即将清理','确认更改','danger'],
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
  if(plan.field)dialog.querySelector('footer').before(plan.field)
  if(plan.summary)dialog.querySelector('#confirm-warning').prepend(plan.summary+'。',document.createElement('br'))
  if(plan.danger)dialog.dataset.tone='danger'
  if(kind==='closeDrafts')dialog.querySelector('#confirm-cancel').textContent='返回编辑'
  lucide.createIcons({root:dialog})
  dialog.returnValue='cancel'
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='enter'),{once:true})
    dialog.showModal()
  })
}
