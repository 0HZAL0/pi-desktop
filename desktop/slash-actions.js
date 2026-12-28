// Routing is shared by keyboard, pointer, recent items and the help page.
const slashActions=(()=>{
  const prompts={goal:'描述本会话的目标和完成条件…',plan:'说说你想先规划的任务…',btw:'想基于当前对话单独问什么？',
    review:'输入审查重点，或直接审查 Git 变更…',init:'补充开发说明的要求，或直接生成…'}
  const immediate={
    compact:()=>insights.runCompact(),changes:()=>changeUI.show(),queue:()=>navigation.queue(),
    usage:()=>insights.dashboard(),memory:()=>studio.open('memory'),skills:()=>studio.open('skills'),
    export:()=>chatBackup({id:chat.id,mode:chat.mode}),search:searchChats,settings
  }
  const project=()=>chat.folder!==info.root?projectName(chat.folder):'未选择工作区'
  function values(){
    const usage=by('context-ring').ariaLabel?.match(/[\d.]+%/)?.[0]
    return {model:model?.name||model?.id,effort:by('effort').innerText,workspace:project(),
      permission:changeUI.names[info.permission],assistant:assistantUI.current()?.name||'默认助手',
      context:usage?'已用 '+usage:'',goal:chat.goal}
  }
  function available(id){
    const linked=!chat.unlinked,idle=!busy&&linked,code=chat.mode===2&&linked,project=code&&chat.folder!==info.root
    const allowed={
      file:features.enabled('attachments'),folder:features.enabled('attachments'),workspace:canChooseWorkspace(),
      model:!by('model').disabled,effort:!by('effort').disabled,permission:code&&idle,
      compact:!!(idle&&chat.title&&model&&!insights.working),btw:!!model&&linked,goal:linked,plan:idle&&!!model,
      changes:code,rewind:code&&idle&&info.permission!=='read'&&!!chat.title,queue:!by('queue').hidden,
      diff:project&&idle,review:project&&idle&&!!model,init:project&&idle&&!!model&&info.permission!=='read',
      fork:idle&&!!chat.title,export:!!chat.title,assistant:!chat.mode&&!by('assistant').disabled
    }
    return allowed[id]??true
  }
  function commands(){
    const live=values()
    return slashRules.commands.filter(t=>available(t.id)).map(t=>({...t,desc:live[t.id]||t.desc,
      prompt:prompts[t.id],next:!prompts[t.id]&&!immediate[t.id]}))
  }
  function page(id,open,finish,back){
    const owner=chat
    const item=(name,desc,run,checked=false,glyph,next=false)=>({name,desc,run,checked,glyph,next})
    const option=(name,desc,run,checked,glyph)=>item(name,desc,()=>finish(run),checked,glyph)
    const link=t=>item(t.name,t.desc,()=>open(t),false,t.glyph,t.next)
    const links=ids=>ids.map(id=>commands().find(t=>t.id===id)).filter(Boolean).map(link)
    const done=option('完成','返回输入框',null,false,'check')
    const cancel=item('取消','返回上一级',back,false,'arrow-left')
    const live=values()
    switch(id){
      case 'model':return [...uxRules.searchModels(models,'').map(m=>option(m.name||m.id,m.group,
        ()=>chooseModel(m),m.provider===model?.provider&&m.id===model.id,'blocks')),
        option('管理模型','连接或配置模型',()=>by('model').click(),false,'settings')]
      case 'effort':return uxRules.effortLevels(model).map(level=>option(effortLabels()[level],'',()=>{
        const choice=[...by('effort-track').querySelectorAll('button')].find(b=>b.value===level)
        if(choice)choice.click()
      },level===model.thinkingLevel,'brain'))
      case 'assistant':{
        const picker=assistantUI.quick()
        return [...picker.options.map(a=>option(a.name,'',()=>picker.commit(a),picker.selected(a),'user-round')),
          option('管理助手','',()=>assistantUI.show(),false,'settings')]
      }
      case 'permission':return Object.entries(changeUI.names).map(([key,name])=>option(name,
        {read:'只允许读取和搜索',ask:'写入或执行前确认',edit:'运行命令前确认',full:'允许写入和执行命令'}[key],
        ()=>changeUI.choose(key,true),key===info.permission,changeUI.icons[key]))
      case 'workspace':return [...info.library.folders.filter(f=>f!==info.root&&projectShown(f)&&!info.library.projectMeta[f]?.unlinked)
        .map(f=>option(projectName(f),f,()=>f!==chat.folder&&openChat(null,chat.mode,f),f===chat.folder,'folder')),
        option('不使用工作区','',()=>by('workspace-leave').click(),chat.folder===info.root,'folder'),
        option('打开文件夹','',()=>by('workspace-browse').click(),false,'folder-open')]
      case 'file':case 'folder':return [
        option(id==='file'?'选择文件或图片':'选择文件夹',id==='folder'?'选择要引用的文件':'支持多选',()=>attachmentUI.native(id==='folder'),false,id==='file'?'paperclip':'folder-plus'),
        option('更多附件来源','最近使用、项目和知识库',()=>by('add').click(),false,'plus')]
      case 'new':case 'fork':return [option(id==='new'?'确认新建会话':'确认创建分支',id==='new'?'打开新对话':'保留当前对话内容',async()=>{
        if(id==='new')return by('new').click()
        const next=await call('branch',owner.id)
        if(chat===owner)await openChat(next)
      },false,'check'),cancel]
      case 'context':return [...Array.from(by('context-card').querySelectorAll(':scope > :is(.meter-line,.meter-note),.meter-summary > .meter-line'),n=>
        n.matches('.meter-note')?{stat:'说明',desc:n.textContent}:
          {stat:n.firstElementChild.textContent,desc:n.lastElementChild.textContent}),...links(['compact']),done]
      case 'status':return [{stat:'模式',desc:modes[chat.mode][0]},...['workspace','model','effort','permission','assistant','context','goal']
        .filter(k=>live[k]&&!(k==='permission'&&chat.mode!==2)&&!(k==='assistant'&&chat.mode))
        .map(k=>({stat:slashRules.commands.find(c=>c.id===k).name,desc:live[k]})),...links(['context']),done]
      case 'diff':return [['status','工作区状态'],['diff','未暂存'],['staged','已暂存']].map(([op,name])=>
        option(name,'查看 Git 差异',()=>diff(op,name),false,'git-compare')).concat(links(['review']))
      case 'rewind':return call('checkpoints').then(rows=>{
        const usable=rows.filter(t=>t.files.length&&!t.unfinished&&!t.reviewed)
        return [...(usable.length?usable.map(t=>option((t.undo?'恢复':'撤销')+' · '+t.files.length+' 个文件',
          new Date(t.time).toLocaleString('zh-CN'),async()=>{
            const plan=uxRules.undo(t.files,t.undo)
            if(!await ask(plan.kind,plan.detail,plan)||owner!==chat||busy||!ready)return
            await call('changeFile',{action:'undo',id:t.id})
            if(chat===owner){await changeUI.summary();note('文件已恢复，可在修改记录中查看')}
          },false,'undo-2')):[{stat:'没有可恢复的文件检查点'}]),...links(['changes']),cancel]
      })
      case 'help':return [{stat:'+、PgUp、↑ 上一项　−、PgDn、↓ 下一项'},
        {stat:'Tab 可反复填充指令 · Enter 确认 · Esc 返回'},
        {stat:'可用中文、拼音、首字母或英文筛选。输入 /btw 和空格开始旁问。'},
        ...commands().filter(t=>t.id!=='help').map(t=>({...link(t),id:t.id}))]
      default:return []
    }
  }
  async function git(op){
    const result=await call('workbench',{id:chat.id,op})
    if(!result.ok)throw Error(result.output)
    return result.output
  }
  async function diff(op,name){
    const owner=chat,text=await git(op)
    if(owner!==chat)return
    const d=insights.dialog('Git · '+name,'usage-dialog slash-dialog')
    d.append(el('pre','',text==='执行完成'?'没有差异':text))
    d.showModal()
  }
  // The independent worker can only read the snapshots supplied with this request.
  async function side(kind,message,images,attachments,confirm,clear){
    const owner=chat,d=insights.dialog({btw:'旁问',plan:'确认计划',review:'审查 Git 变更'}[kind],'usage-dialog slash-dialog')
    const body=el('section','answer','正在生成…'),footer=el('footer','')
    let running=false
    d.append(el('small','',model.name+' · 使用近期对话文字，不写入主会话'),body,footer)
    d.addEventListener('close',()=>{if(running)call('cancelSide',owner.id)})
    d.showModal()
    try{
      if(kind==='review'){
        for(const [op,name] of [['status','状态'],['diff','未暂存'],['staged','已暂存']]){
          const text=await git(op)
          if(!d.open||owner!==chat)return
          message+='\n\n'+name+'\n'+text
        }
        d.querySelector('small').textContent+=' · 未跟踪文件仅含路径，长差异可能截断'
      }
      running=true
      const text=await call('sideRequest',{id:owner.id,kind,message,images,attachments})
      if(!d.open||owner!==chat)return
      markdown(body,text)
      body.onclick=followAnswerLink
      footer.append(copyButton('复制回复',()=>text))
      if(kind==='plan'){
        const yes=button('check','确认并执行',()=>{d.close();confirm(text)})
        yes.className='primary'
        footer.append(button(null,'返回修改',()=>d.close()),yes)
      }else{
        clear()
        footer.append(button(null,'完成',()=>d.close()))
      }
    }catch(e){
      if(d.open)body.replaceChildren(errorDisclosure(chatError(e,{local:'PI_SIDE_REQUEST_FAILED'})))
    }finally{running=false}
  }
  return {commands,available,immediate,page,side,prompts}
})()
