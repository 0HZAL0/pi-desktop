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
  function code(pre){
    const b=button('ellipsis','',()=>{
      const {text,language}=block(pre),lines=text.split('\n'),d=insights.dialog('代码操作','code-options')
      const sel=window.getSelection()
      const part=sel&&pre.contains(sel.anchorNode)&&pre.contains(sel.focusNode)?sel.toString():''
      function action(glyph,title,fn){
        d.append(button(glyph,title,()=>{d.close();fn()}))
      }
      const fence=String.fromCharCode(96).repeat(Math.max(3,...(text.match(/\x60+/g)||[]).map(s=>s.length+1)))
      if(part)action('copy','复制选区',()=>copy(part))
      action('file-code-2','复制 Markdown',()=>copy([fence+language,text,fence].join('\n')))
      action('scroll-text','套用提示词模板',()=>slashMenu.library(chat.mode,part||text))
      action('quote','引用到输入框',()=>quote(part||text))
      action('messages-square','在侧边聊天中打开',()=>piWorkspace.side(part||text))
      const nums=pre.closest('.code-body')
      action('list-ordered','切换此块行号',()=>{
        nums.dataset.numberOverride='true'
        const hidden=nums.matches('.hide-numbers')||!nums.matches('.force-numbers')&&!features.enabled('lineNumbers')
        nums.classList.toggle('force-numbers',hidden);nums.classList.toggle('hide-numbers',!hidden)
      })
      action('download','下载代码',()=>download([{text,language}]))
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
  function table(t){
    const rows=Array.from(t.rows,r=>Array.from(r.cells,c=>c.innerText||c.textContent))
    if(!rows.length)return
    const d=insights.dialog('表格副本','table-view'),q=el('input','pref-filter'),area=el('div','table-scroll')
    const bar=el('footer',''),summary=el('small',''),history=[]
    q.placeholder='搜索表格'
    let sort=-1,asc=true
    const filtered=()=>rows.slice(1).filter(r=>r.some(s=>s.toLowerCase().includes(q.value.toLowerCase())))
    function draw(){
      const table=el('table',''),headers=table.createTHead().insertRow(),body=table.createTBody()
      rows[0].forEach((text,i)=>{
        const cell=el('th','')
        cell.append(button(sort===i?(asc?'arrow-up':'arrow-down'):'arrow-up-down',text,()=>{
          asc=sort!==i||!asc;sort=i;draw()
        }))
        headers.append(cell)
      })
      const list=filtered()
      if(sort>=0)list.sort((a,b)=>(asc?1:-1)*String(a[sort]).localeCompare(String(b[sort]),'zh-CN',{numeric:true}))
      for(const r of list){
        const tr=body.insertRow()
        r.forEach((text,i)=>{
          const c=tr.insertCell();c.textContent=text;c.contentEditable='plaintext-only'
          c.onblur=()=>{if(c.textContent!==r[i]){history.push([r,i,r[i]]);r[i]=c.textContent}}
        })
      }
      summary.textContent=list.length+' 行 · '+rows[0].length+' 列'
      area.replaceChildren(table)
    }
    const values=()=>Array.from(area.querySelector('table').rows,(r,i)=>i?Array.from(r.cells,c=>c.textContent):rows[0])
    const md=()=>values().flatMap((r,i)=>['| '+r.map(s=>s.replaceAll('|','\\|')).join(' | ')+' |',...(!i?['|'+r.map(()=>'---|').join('')]:[])]).join('\n')
    function output(language){
      const csvCell=s=>'"'+(/^[=+@\-\t\r]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
      const text=language==='csv'?'\ufeff'+values().map(r=>r.map(csvCell).join(',')).join('\r\n'):language==='md'?md():JSON.stringify(values(),null,2)
      download([{language,text}])
    }
    q.oninput=draw;draw()
    bar.append(summary,button('undo-2','撤销',()=>{if(history.length){const [r,i,old]=history.pop();r[i]=old;draw()}}),
      button('quote','引用',()=>{d.close();quote(md())}),...['csv','md','json'].map(k=>button('download',k.toUpperCase(),()=>output(k))))
    d.append(q,area,bar);d.showModal()
  }
  function tables(answer){
    for(const t of answer.querySelectorAll('table')){
      if(t.caption)continue
      const tools=t.createCaption()
      tools.append(button('table-2','查看表格',()=>table(t)))
    }
  }
  return {code,tables}
})()
