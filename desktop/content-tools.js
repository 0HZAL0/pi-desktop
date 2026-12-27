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
