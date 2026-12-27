const tableViewer=(()=>{
  function resizable(table,widths){
    for(const [i,c] of Array.from(table.rows[0]?.cells||[]).entries()){
      const handle=el('span','table-grip')
      handle.tabIndex=0;handle.setAttribute('role','separator')
      handle.ariaLabel='调整第 '+(i+1)+' 列宽度'
      handle.setAttribute('aria-orientation','vertical')
      function size(width){
        widths[i]=Math.min(1000,Math.max(70,width))
        c.style.width=c.style.minWidth=widths[i]+'px'
      }
      if(widths[i])size(widths[i])
      let origin
      handle.onpointerdown=e=>{e.preventDefault();origin=c.offsetWidth-e.clientX;handle.setPointerCapture(e.pointerId)}
      handle.onpointermove=e=>{if(handle.hasPointerCapture(e.pointerId))size(origin+e.clientX)}
      handle.onkeydown=e=>{
        if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();size(c.offsetWidth+(e.key==='ArrowRight'?16:-16))}
      }
      handle.ondblclick=()=>{widths[i]=0;c.style.width=c.style.minWidth=''}
      c.append(handle)
    }
  }
  function open(key,original,quote,download){
    if(original.length*original[0].length>200000)return note('表格超过 20 万格，请缩小范围')
    const owner=chat.id
    return piWorkspace.previewTab(key,'表格副本','table-2',entry=>{
      const {node}=entry
      node.classList.add('sheet-view')
      const rows=original.map(row=>row.slice()),widths=[],history=[]
      const top=el('div','media-bar'),bottom=el('div','media-bar'),summary=el('small','work-muted')
      const q=el('input','pref-filter'),filter=el('select',''),area=el('div','sheet-scroll'),format=el('select','')
      q.placeholder=q.ariaLabel='搜索或筛选'
      filter.ariaLabel='筛选列';filter.add(new Option('全部列','-1'))
      rows[0].forEach((s,i)=>filter.add(new Option(s||'第 '+(i+1)+' 列',i)))
      format.ariaLabel='导出格式'
      for(const [k,v] of Object.entries({xlsx:'Excel',csv:'CSV',md:'Markdown',json:'JSON'}))format.add(new Option(v,k))
      let sort=-1,asc=true,list,anchor,end,drag=false,grid
      entry.media=true;entry.sheet=true
      let editing
      entry.dirty=()=>truncated||history.length>0||!!editing?.()
      let truncated=false
      const undo=button('undo-2','撤销',()=>{
        const changes=history.pop()
        if(!changes)return
        for(const [row,col,old] of changes)row[col]=old
        draw()
      })
      function commit(changes){
        if(!changes.length)return
        history.push(changes.map(([r,j])=>[r,j,r[j]]))
        if(history.length>80){history.shift();truncated=true}
        for(const [r,j,value] of changes)r[j]=value
        undo.disabled=false
      }
      function bounds(){
        if(!anchor)return [0,0,list.length-1,rows[0].length-1]
        return [Math.min(anchor[0],end[0]),Math.min(anchor[1],end[1]),Math.max(anchor[0],end[0]),Math.max(anchor[1],end[1])]
      }
      function values(header=true){
        const [a,b,c,d]=bounds()
        const selected=list.slice(a,c+1).map(r=>r.slice(b,d+1))
        if(header)selected.unshift(rows[0].slice(b,d+1))
        return selected
      }
      function stats(){
        const [a,b,c,d]=bounds()
        for(const cell of grid.querySelectorAll('td.chosen'))cell.classList.remove('chosen')
        if(anchor)for(let i=a;i<=c;i++)for(let j=b;j<=d;j++)grid.rows[i+1].cells[j].classList.add('chosen')
        const numbers=values(false).flat().filter(s=>s.trim()&&Number.isFinite(Number(s))).map(Number)
        const total=numbers.reduce((a,b)=>a+b,0)
        summary.textContent=(anchor?'选中 ':'当前 ')+(c-a+1)+' 行 × '+(d-b+1)+' 列'+(numbers.length?' · 数值 '+numbers.length+' · 合计 '+Number(total.toPrecision(12))+' · 平均 '+Number((total/numbers.length).toPrecision(10)):'')
      }
      function draw(){
        anchor=end=null;drag=false
        undo.disabled=!history.length
        const needle=q.value.trim().toLowerCase(),col=Number(filter.value)
        list=rows.slice(1).filter(r=>r.some((s,i)=>(col<0||i===col)&&s.toLowerCase().includes(needle)))
        if(sort>=0)list.sort((a,b)=>(asc?1:-1)*a[sort].localeCompare(b[sort],'zh-CN',{numeric:true}))
        grid=el('table','')
        const head=grid.createTHead().insertRow(),body=grid.createTBody()
        rows[0].forEach((s,i)=>{
          const th=el('th','')
          const btn=button(i===sort?asc?'arrow-up':'arrow-down':'arrow-up-down',s||'第 '+(i+1)+' 列',()=>{
            asc=sort!==i||!asc;sort=i;draw()
          })
          th.append(btn);head.append(th)
        })
        for(const [i,row] of list.entries()){
          const tr=body.insertRow()
          row.forEach((s,j)=>{
            const td=tr.insertCell()
            td.textContent=s;td.tabIndex=0
            td.onpointerdown=e=>{
              if(td.isContentEditable||e.button!==0)return
              if(!anchor||!e.shiftKey)anchor=[i,j]
              end=[i,j];drag=true;stats()
            }
            td.onpointerenter=e=>{
              if(!e.buttons)drag=false
              if(drag&&e.buttons===1){end=[i,j];stats()}
            }
            td.onfocus=()=>{if(!drag&&!td.classList.contains('chosen')){anchor=end=[i,j];stats()}}
            td.ondblclick=()=>{td.contentEditable='plaintext-only';td.focus();editing=()=>td.textContent!==row[j]}
            td.onkeydown=e=>{
              if(e.isComposing)return
              if(e.key==='Escape'&&td.isContentEditable){td.textContent=row[j];td.blur()}
              if(e.key==='Enter'){
                e.preventDefault()
                if(td.isContentEditable)td.blur()
                else td.ondblclick()
              }
            }
            td.onblur=()=>{
              if(!td.isContentEditable)return
              editing=null;td.contentEditable='false'
              if(row[j]!==td.textContent){commit([[row,j,td.textContent]]);stats()}
            }
            td.onpaste=e=>{
              if(!e.clipboardData?.types.includes('text/plain'))return e.preventDefault()
              if(td.isContentEditable)return
              e.preventDefault()
              const text=e.clipboardData.getData('text/plain')
              const data=text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map(r=>r.split('\t'))
              if(i+data.length>list.length||data.some(r=>j+r.length>row.length))return note('粘贴范围超出表格，未修改')
              commit(data.flatMap((r,k)=>r.map((v,n)=>[list[i+k],j+n,v])))
              draw()
            }
          })
        }
        resizable(grid,widths);area.replaceChildren(grid);stats()
      }
      area.onpointerup=area.onpointercancel=()=>{drag=false}
      area.oncopy=e=>{
        if(!anchor||e.target.isContentEditable)return
        e.preventDefault();e.clipboardData.setData('text/plain',values(false).map(r=>r.join('\t')).join('\n'))
      }
      const md=()=>values().flatMap((r,i)=>['| '+r.map(s=>s.replaceAll('\\','\\\\').replaceAll('|','\\|').replace(/\r?\n/g,'<br>')).join(' | ')+' |',...(!i?['|'+r.map(()=>'---|').join('')]:[])]).join('\n')
      q.oninput=filter.onchange=draw
      top.append(q,filter,button(null,'重置视图',()=>{sort=-1;q.value='';filter.value='-1';draw()}),undo)
      bottom.append(button('quote','引用',()=>{if(chat.id===owner)quote(md())}),format,
        button('download','导出',async()=>{
          try{
            if(format.value==='md')await download([{language:'md',text:md()}])
            else if(await call('exportTable',{rows:values(),format:format.value}))note('已导出表格')
          }catch(e){fail(e)}
        }))
      node.append(top,area,summary,el('small','work-muted','双击编辑副本，拖选区域后可复制或导出。'),bottom)
      draw()
    },false,'table')
  }
  return {open,resizable}
})()
