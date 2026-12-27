// Spreadsheet coordinates are one-based. Never rebuild XLSX boundaries from display text.
const attachmentRange=(()=>{
  function delimited(text,sep){
    const rows=[]
    let cells=[],cell='',quoted=false,closed=false
    for(let i=0;i<text.length;i++){
      const ch=text[i]
      if(quoted){
        if(ch!=='"')cell+=ch
        else if(text[i+1]==='"'){cell+='"';i++}
        else{quoted=false;closed=true}
      }else if(ch===sep||ch==='\r'||ch==='\n'){
        cells.push(cell);cell='';closed=false
        if(ch!==sep){
          rows.push({n:rows.length+1,cells});cells=[]
          if(ch==='\r'&&text[i+1]==='\n')i++
        }
      }else if(closed)throw Error('表格引号格式无效，请改用文本选段')
      else if(ch==='"'&&!cell)quoted=true
      else cell+=ch
      if(rows.length>100000||cells.length>16384)throw Error('表格过大，请改用文本选段')
    }
    if(quoted)throw Error('表格引号未闭合，请改用文本选段')
    if(cells.length||cell||closed)rows.push({n:rows.length+1,cells:[...cells,cell]})
    return rows
  }
  function column(n){
    let name=''
    while(n>0){n--;name=String.fromCharCode(65+n%26)+name;n=Math.floor(n/26)}
    return name
  }
  function bounds(rows){
    let h=0,w=0
    for(const r of rows){
      if(!Number.isSafeInteger(r.n)||r.n<=h)throw Error('表格行号异常，请改用文本选段')
      h=r.n;w=Math.max(w,r.cells.length)
    }
    return {h,w}
  }
  function rectangle({w,h},value){
    const points=value.trim().toUpperCase().split(':').map(point=>{
      const match=/^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(point.trim())
      if(!match)throw Error('请输入单元格范围，例如 A1:C8')
      const x=[...match[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0),y=+match[2]
      if(x>w||y>h)throw Error('选区超出表格范围')
      return {x,y}
    })
    if(points.length>2)throw Error('请选择一块连续区域')
    const [a,b=a]=points
    const x1=Math.min(a.x,b.x),x2=Math.max(a.x,b.x),y1=Math.min(a.y,b.y),y2=Math.max(a.y,b.y)
    return {x1,x2,y1,y2}
  }
  function region(rows,value){
    const {x1,x2,y1,y2}=rectangle(bounds(rows),value)
    const quote=s=>/[\t\n\r"]/.test(s)?'"'+s.replaceAll('"','""')+'"':s
    const selected=rows.filter(r=>r.n>=y1&&r.n<=y2)
    const data=selected.map(({n,cells})=>[n,...Array.from(cells.slice(x1-1,x2),v=>quote(v??''))].join('\t'))
    if(!selected.some(r=>r.cells.slice(x1-1,x2).some(v=>v?.trim())))throw Error('所选区域为空')
    return {x1,x2,y1,y2,label:column(x1)+y1+':'+column(x2)+y2,text:data.join('\n')}
  }
  function lines(text,start,end){
    const rows=text.split(/\r\n?|\n/)
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end<start||end>rows.length)throw Error('请检查起始和结束行')
    const value=rows.slice(start-1,end).join('\n')
    if(!value.trim())throw Error('选中内容为空')
    return {label:'行 '+start+'–'+end,text:value}
  }
  return {delimited,column,bounds,region,lines,rectangle}
})()
if(typeof module!=='undefined')module.exports=attachmentRange

function attachmentRangeTools({content,pre,text,sheet,format,apply,error,changed}){
  const {delimited,column,bounds,region,lines}=attachmentRange
  const toolbar=el('div','att-row')
  function submit(get){
    const b=button('scissors','仅引用选区',async()=>{
      b.disabled=true
      try{error.textContent='';await apply(get())}
      catch(e){error.textContent=providerError(e)}
      finally{b.disabled=false}
    })
    return b
  }
  let rows,limits
  try{
    rows=sheet||(['csv','tsv'].includes(format)?delimited(text,format==='csv'?',':'\t'):null)
    if(rows)limits=bounds(rows)
  }catch(e){rows=null;error.textContent=e.message}
  if(rows&&limits.w&&limits.h){
    const range=el('input','att-grow'),table=el('table','att-grid')
    const {w,h}=limits
    range.placeholder='输入范围，如 A1:C8'
    range.ariaLabel='单元格范围'
    range.maxLength=24
    const selected=()=>region(rows,range.value)
    const limit=Math.min(w,60),head=el('tr','')
    head.append(el('th','','行'))
    for(let x=1;x<=limit;x++)head.append(el('th','',column(x)))
    table.append(head)
    const cells=[]
    for(const r of rows.slice(0,Math.min(500,Math.floor(5000/limit)))){
      const tr=el('tr','')
      tr.append(el('th','',String(r.n)))
      for(let x=1;x<=limit;x++){
        const td=el('td','',r.cells[x-1]||'')
        td.dataset.cell=column(x)+r.n
        cells.push({x,y:r.n,td})
        tr.append(td)
      }
      table.append(tr)
    }
    function paint(){
      let rect
      try{rect=attachmentRange.rectangle(limits,range.value)}catch{}
      changed(range.value?selected:null)
      if(!table.isConnected)showText()
      for(const {x,y,td} of cells)td.classList.toggle('picked',!!rect&&x>=rect.x1&&x<=rect.x2&&y>=rect.y1&&y<=rect.y2)
    }
    let anchor,drag
    range.oninput=()=>{anchor=null;paint()}
    table.onpointerdown=e=>{
      const cell=e.target.dataset.cell
      if(!cell||e.button!==0)return
      e.preventDefault()
      if(!e.shiftKey||!anchor)anchor=cell
      drag=e.pointerId;table.setPointerCapture(drag)
      range.value=anchor===cell?anchor:anchor+':'+cell
      paint()
    }
    table.onpointermove=table.onpointerup=e=>{
      if(drag!==e.pointerId)return
      const node=document.elementFromPoint(e.clientX,e.clientY)
      if(node&&table.contains(node)&&node.dataset.cell){
        const value=anchor===node.dataset.cell?anchor:anchor+':'+node.dataset.cell
        if(range.value!==value){range.value=value;paint()}
      }
      if(e.type==='pointerup')drag=null
    }
    table.onlostpointercapture=()=>{drag=null}
    function showText(){
      try{pre.textContent=range.value?selected().text:text}
      catch(e){pre.textContent=e.message}
    }
    const show=button('table-2','查看发送文本',()=>{
      showText()
      if(table.isConnected){table.replaceWith(pre);show.lastChild.textContent='查看表格'}
      else{pre.replaceWith(table);show.lastChild.textContent='查看发送文本'}
    })
    toolbar.append(range,show)
    const partial=w>limit||rows.length>table.rows.length-1
    content.replaceChildren(toolbar,el('small','', '拖动或按住 Shift 点选 · '+(partial?'仅预览部分，支持输入完整范围 · ':'')+'至 '+column(w)+h),table)
    return
  }
  if(!text.trim())return
  const start=el('input',''),end=el('input','')
  const count=text.split(/\r\n?|\n/).length
  for(const [box,title,value] of [[start,'起始行',1],[end,'结束行',count]]){
    box.type='number';box.min=1;box.max=count;box.value=value;box.ariaLabel=title
  }
  const current=()=>lines(text,start.valueAsNumber,end.valueAsNumber)
  start.oninput=end.oninput=()=>changed(start.valueAsNumber===1&&end.valueAsNumber===count?null:current)
  const use=submit(current)
  use.lastChild.textContent='仅引用这些行'
  toolbar.append('第',start,'至',end,'行',use)
  const passage=submit(()=>{
    const s=getSelection()
    if(!s?.rangeCount||!pre.contains(s.anchorNode)||!pre.contains(s.focusNode)||!s.toString().trim())throw Error('请先在正文中选取片段')
    return {label:'选段',text:s.toString()}
  })
  passage.onmousedown=e=>e.preventDefault()
  passage.lastChild.textContent='仅引用选中文字'
  toolbar.append(passage)
  content.prepend(toolbar)
}
