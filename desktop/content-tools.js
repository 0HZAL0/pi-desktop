const contentTools=(()=>{
  function copy(value){
    return call('copy',value).then(()=>note('已复制')).catch(fail)
  }
  function quote(text){
    const value=text.split('\n').map(x=>'> '+x).join('\n')+'\n\n'
    input.setRangeText(value,input.selectionStart,input.selectionStart,'end')
    personal.keep();input.focus();update()
  }
  function block(pre){
    return {text:pre.textContent.replace(/\n$/,''),language:pre.querySelector('code')?.dataset.language||''}
  }
  function download(items){
    return call('exportContent',items).then(saved=>{if(saved)note('导出完成')}).catch(fail)
  }
  function batch(pre){
    const d=insights.dialog('选择要下载的代码','pref-transfer')
    const nodes=[...(pre.closest('.answer')||article).querySelectorAll('.code-body pre')].map(block)
    const checks=nodes.map(({text,language},i)=>{
      const row=el('label',''),check=el('input','')
      check.type='checkbox';check.checked=true
      row.append(check,el('span','',String(i+1)+' · '+(language||'纯文本')+' · '+text.split('\n').length+' 行　'+text.slice(0,55)))
      d.append(row);return check
    })
    const bar=el('footer','')
    bar.append(button(null,'取消',()=>d.close()),button('download','下载所选',()=>{
      const chosen=nodes.filter((_,i)=>checks[i].checked)
      if(chosen.length){d.close();download(chosen)}
    }))
    d.append(bar);d.showModal()
  }
  function resultPreview(text){
    const value=text.trim()
    const image=src=>typeof src==='string'&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(src)
    if(image(value))return imagePreview.thumbnail('运行结果',value)
    if(!/^[\[{]/.test(value))return
    let data
    try{data=JSON.parse(value)}catch{return}
    if(image(data?.image))return imagePreview.thumbnail('运行结果',data.image)
    if(typeof data?.file==='string'&&typeof data.text==='string'){
      const language=data.file.split('.').pop().toLowerCase()
      const container=el('section','run-file')
      container.append(el('h4','',data.file.slice(0,160)),el('pre','work-log',data.text),
        button('download','保存文本文件',()=>download([{text:data.text,language:['txt','md','csv','json','log','xml'].includes(language)?language:'txt'}])))
      return container
    }
    if(!Array.isArray(data)||!data.length||data.length>1000)return
    if(data.every(Number.isFinite)){
      const graph=el('canvas','run-plot')
      graph.width=840;graph.height=300
      graph.ariaLabel='数值序列折线图'
      const ctx=graph.getContext('2d'),scale=Math.max(...data.map(Math.abs))||1
      ctx.strokeStyle=getComputedStyle(document.body).color
      ctx.lineWidth=3
      for(const [i,v] of data.entries())ctx.lineTo(12+816*i/Math.max(1,data.length-1),150-138*v/scale)
      ctx.stroke()
      return data.length>1?graph:null
    }
    if(!data.every(x=>x&&typeof x==='object'&&!Array.isArray(x)))return
    const keys=[...new Set(data.flatMap(Object.keys))].slice(0,30)
    if(!keys.length)return
    const grid=el('table','run-grid')
    for(const row of [null,...data]){
      const tr=el('tr','')
      for(const k of keys){
        const v=row?Object.hasOwn(row,k)?row[k]:'':k
        tr.append(el(row?'td':'th','',typeof v==='object'?'[…]':String(v)))
      }
      grid.append(tr)
    }
    return grid
  }
  function execute(pre,source,language){
    const owner=chat.id,js=['js','javascript'].includes(language)
    const local=chat.mode===2&&chat.folder!==info.root&&info.permission!=='read'
    const environments=[]
    if(js)environments.push(['isolated','隔离环境 · JavaScript'])
    if(local)environments.push(['project','项目本地 · '+chat.folder])
    if(!environments.length)return note('此模式无法运行这段代码')
    const dialog=insights.dialog('运行代码','large-draft code-dialog')
    const target=formSelect('运行环境',environments,environments[0][0])
    const stdin=el('textarea',''),hint=el('small','work-muted')
    stdin.placeholder='程序输入，可通过 input 或 readline() 读取'
    stdin.ariaLabel='程序输入'
    const interactive=el('label','work-line'),enable=el('input','')
    enable.type='checkbox'
    interactive.append(enable,el('span','','运行时输入 · 标准输入，最多 2 分钟'))
    const preview=el('pre','work-log',source)
    preview.style.maxHeight='32vh'
    target.onchange=()=>{
      stdin.hidden=target.value!=='isolated'
      interactive.hidden=!stdin.hidden
      hint.textContent=stdin.hidden?'将以当前账户在项目中运行，可能修改文件或访问网络。请核对代码。':'离线 QuickJS · 32 MB · 5 秒。无文件、网络或 Node.js 接口。不会切换到本机运行。'
    }
    target.onchange()
    const python=['py','python','python3'].includes(language)
    let interpreter
    const check=async (install,operation)=>{
      run.disabled=true;installButton.hidden=true
      try{
        const result=await call('projectPython',{id:owner,install,operation,packages:packages.value})
        if(!dialog.open)return
        interpreter=result.file
        hint.textContent=interpreter?'本机运行 · '+interpreter+'。请确认解释器可信，项目代码可能修改文件或联网。':'未找到 Python，请检查项目 .venv 或本机安装路径。'
        environment.hidden=!result.canInstall||!interpreter
        if(result.output)hint.textContent=result.output
        run.disabled=!interpreter
        installButton.hidden=!!interpreter||!result.canInstall
      }catch(e){hint.textContent=providerError(e)}
    }
    const environment=el('details',''),packages=el('input','pref-filter')
    packages.placeholder='包名，用空格分隔，例如 requests==2.32.5'
    environment.hidden=true
    environment.append(el('summary','','项目 Python 环境'),button(null,'创建项目环境',()=>check(false,'create')),packages,
      button(null,'安装依赖（不缓存）',()=>check(false,'install')),button(null,'查看缓存',()=>check(false,'cache')),button(null,'清理共享缓存…',()=>check(false,'purge')))
    const installButton=button('download','安装 Python',()=>check(true))
    installButton.hidden=true
    const run=button('play','运行',async()=>{
      if(chat.id!==owner||!pre.isConnected)return dialog.close()
      const token=crypto.randomUUID()
      dialog.close()
      const box=el('section','code-execution'),status=el('small','work-muted','运行中…')
      const stop=button('square','停止运行',()=>call('stopCode',{id:owner,token}).catch(fail))
      const out=el('pre','work-log')
      const controls=el('div','work-line')
      controls.append(status,stop)
      box.append(controls)
      pre.closest('.code-block').after(box)
      const live=enable.checked&&target.value==='project'
      const row=el('div','work-line'),line=el('input','form-input')
      let timer,done=false,sending=false
      if(live){
        line.placeholder='程序输入，Enter 发送一行'
        line.ariaLabel='运行中的程序输入'
        const send=button('arrow-up','发送一行',()=>write(false)),end=button('square','结束输入',()=>write(true))
        const disable=v=>{send.disabled=end.disabled=line.disabled=v}
        async function write(end){
          if(sending||line.disabled)return
          sending=true;disable(true)
          try{
            await call('codeInput',{id:owner,token,line:line.value,end})
            line.value=''
            if(!end&&!done){disable(false);line.focus()}
          }catch(e){note(providerError(e))}
          finally{sending=false}
        }
        line.onkeydown=e=>{
          if(e.key==='Enter'&&!e.isComposing){e.preventDefault();e.stopPropagation();write(false)}
        }
        disable(true)
        row.append(line,send,end)
        box.append(out,row)
        const poll=async()=>{
          if(done||!box.isConnected||chat?.id!==owner)return
          try{
            const state=await call('codeInput',{id:owner,token})
            if(done)return
            if(!sending)disable(!state.ready)
            if(out.textContent!==state.output){out.textContent=state.output;out.scrollTop=out.scrollHeight}
          }catch{return}
          timer=setTimeout(poll,250)
        }
        timer=setTimeout(poll,250)
      }
      try{
        const result=await call('runCode',{id:owner,source,language,token,interpreter,target:target.value,interactive:live,input:stdin.hidden?'':stdin.value})
        if(chat.id!==owner)return
        const text=result.output
        status.textContent=result.ok?'运行完成':'运行失败'
        const long=text.length>1200||text.split('\n').length>12
        const preview=result.ok&&resultPreview(text)
        const show=()=>piWorkspace.previewTab(token,'运行结果','square-terminal',page=>{
          page.node.append(el('h4','',status.textContent))
          if(preview)page.node.append(preview)
          page.node.append(el('pre','work-log',text),button('download','下载输出',()=>download([{text,language:'txt'}])))
        })
        out.textContent=long?text.slice(0,280)+'…':text
        box.append(out)
        controls.append(button('panel-right','在控制台查看',show),button('copy','复制输出',()=>copy(text)))
        if(long||preview)await show()
      }catch(e){status.textContent=providerError(e)}
      finally{done=true;clearTimeout(timer);row.remove();stop.remove();controls.append(button('x','关闭结果',()=>box.remove()))}
    })
    run.classList.add('primary')
    const bar=el('footer','')
    bar.append(installButton,button(null,'取消',()=>dialog.close()),run)
    const help=el('details','')
    help.append(el('summary','','如何预览运行结果'),el('p','','输出单个 JSON 数组，数字显示为折线图，对象显示为表格。输出 PNG、JPEG 或 WebP 的 data URL 可查看图片。输出 {"file":"结果.csv","text":"姓名,分数"} 可预览并保存文本。'))
    dialog.append(target,hint,environment,preview,stdin,interactive,help,bar)
    dialog.showModal()
    if(python)check(false)
  }
  function choices(pre,part=''){
    const {text,language}=block(pre)
    const items={}
    const action=(glyph,title,fn)=>{items[glyph]=[glyph,title,fn]}
    const fence=String.fromCharCode(96).repeat((text.match(/\x60+/g)||[]).reduce((n,s)=>Math.max(n,s.length+1),3))
    if(part)action('copy','复制选区',()=>copy(part))
    action('file-code-2','复制 Markdown',()=>copy([fence+language,text,fence].join('\n')))
    action('scroll-text','套用提示词模板',()=>slashMenu.library(chat.mode,part||text))
    action('quote','引用到输入框',()=>quote(part||text))
    action('messages-square','在侧边聊天中打开',()=>piWorkspace.side(part||text,pre.closest('[data-message-key]')?.sideAnchor))
    const nums=pre.closest('.code-body')
    action('list-ordered','切换此块行号',()=>{
      nums.dataset.numberOverride='true'
      const hidden=nums.matches('.hide-numbers')||!nums.matches('.force-numbers')&&!features.enabled('lineNumbers')
      nums.classList.toggle('force-numbers',hidden);nums.classList.toggle('hide-numbers',!hidden)
    })
    if(chat?.mode!==1){
      const lang=language.toLowerCase()
      if(['js','javascript'].includes(lang)||chat?.mode===2&&chat.folder!==info.root&&info.permission!=='read'&&['ps1','pwsh','powershell','py','python','python3'].includes(lang))
        action('play','运行代码',()=>execute(pre,part||text,lang))
      action('bot','让 Pi 执行',()=>quote('请先核对这段代码和运行环境，再执行并说明结果。\n'+fence+language+'\n'+(part||text)+'\n'+fence))
    }
    action('file-pen','编辑代码副本',()=>singleFile.open(text,language))
    if(chat?.mode===2&&chat.folder!==info.root&&info.permission!=='read')action('folder-down','保存到项目',()=>singleFile.open(text,language,'',true))
    action('download','下载代码',()=>download([{text,language}]))
    return items
  }
  function attach(pre,anchor){
    const items=choices(pre)
    for(const [id,entry] of Object.entries(items))entry[2]=()=>{
      const s=window.getSelection()
      const part=s&&pre.contains(s.anchorNode)&&pre.contains(s.focusNode)?s.toString():''
      choices(pre,part)[id]?.[2]()
    }
    toolPins.attach('code',anchor,items)
  }
  function code(pre){
    const b=button('ellipsis','',()=>{
      const {text,language}=block(pre),lines=text.split('\n'),d=insights.dialog('代码操作','code-options')
      const sel=window.getSelection()
      const part=sel&&pre.contains(sel.anchorNode)&&pre.contains(sel.focusNode)?sel.toString():''
      function action(glyph,title,fn){
        d.append(button(glyph,title,()=>{d.close();fn()}))
      }
      for(const [id,[glyph,title,fn]] of Object.entries(choices(pre,part))){
        const row=el('div','action-row')
        row.append(button(glyph,title,()=>{d.close();fn()}))
        if(id!=='copy')row.append(toolPins.configure('code',id))
        d.append(row)
      }
      if(pre.closest('.answer')?.querySelectorAll('.code-body pre').length>1)action('archive','批量下载 ZIP',()=>batch(pre))
      const range=el('div','code-range')
      const number=(label,value)=>Object.assign(el('input','pref-number'),{type:'number',ariaLabel:label,min:1,max:lines.length,value,required:true})
      const first=number('起始行',1),last=number('结束行',lines.length)
      range.append(first,el('span','','至'),last,button('copy','复制指定行',()=>{
        if(first.reportValidity()&&last.reportValidity()&&first.valueAsNumber<=last.valueAsNumber){
          d.close();copy(lines.slice(first.valueAsNumber-1,last.valueAsNumber).join('\n'))
        }
      }))
      d.append(range);d.showModal()
    })
    b.ariaLabel=b.dataset.tip='更多代码操作'
    b.onmousedown=e=>e.preventDefault()
    return b
  }
  function tables(answer){
    for(const t of answer.querySelectorAll('table')){
      if(t.closest('.answer-table'))continue
      const box=el('div','answer-table'),scroll=el('div','answer-table-scroll'),bar=el('div','media-bar')
      const key=crypto.randomUUID()
      const rows=Array.from(t.rows,r=>Array.from(r.cells,c=>c.innerText||c.textContent))
      if(!rows.length||!rows[0].length)continue
      const columns=rows.reduce((n,r)=>Math.max(n,r.length),0)
      if(rows.length*columns>200000)continue
      for(const row of rows)while(row.length<columns)row.push('')
      const toggle=button('chevron-up','',()=>{
        const collapsed=box.classList.toggle('compact')
        toggle.ariaExpanded=String(!collapsed)
        toggle.ariaLabel=toggle.dataset.tip=collapsed?'展开表格':'收起表格'
      })
      toggle.hidden=rows.length<=7
      toggle.ariaLabel=toggle.dataset.tip='收起表格'
      toggle.ariaExpanded='true'
      if(rows.length>18)toggle.click()
      const view=button('table-2','查看表格',()=>tableViewer.open(key,rows,quote,download))
      bar.append(el('small','work-muted',(rows.length-1)+' 行 · '+columns+' 列'),view,button('copy','复制',()=>copy(rows.map(r=>r.join('\t')).join('\n'))),toggle)
      t.before(box);box.append(bar,scroll);scroll.append(t)
      tableViewer.resizable(t,[])
    }
  }
  return {code,tables,attach}
})()
