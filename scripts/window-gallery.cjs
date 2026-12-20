const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {zipSync,unzipSync}=require('fflate')
const run=process.env.PI_WINDOW_RUN||'interaction'
const root=path.resolve('dist/window-qa',run)
const title='Pi Desktop · 上下文窗口交互验收'
const items=[],files={}
let states
for(const scale of ['1','1.25','1.5','2']){
  const log=fs.readFileSync(path.join(root,'../'+run+'-'+scale+'.log'),'utf8')
  for(const check of ['PASS serialized payload','PASS switch, persist','PASS compressed','PASS isolated comparison','PASS motion mode'])
    assert.ok(log.includes(check),scale+' '+check)
  const rows=JSON.parse(fs.readFileSync(path.join(root,scale,'index.json')))
  const keys=rows.map(row=>row.theme+row.label).sort()
  assert.equal(new Set(keys).size,keys.length)
  if(states)assert.deepEqual(keys,states)
  else states=keys
  for(const {file,label,theme,size} of rows){
    assert.ok(keys.includes((theme==='浅色'?'深色':'浅色')+label))
    const src=scale+'/'+file,buf=fs.readFileSync(path.join(root,src))
    assert.equal(buf.readUInt32BE(16),size.width)
    assert.equal(buf.readUInt32BE(20),size.height)
    const type=/冲突|保存失败/.test(label)?'多窗口与恢复':/高级参数|此模型/.test(label)?'模型参数':/压缩|超限|不足/.test(label)?'压缩与超限':
      /快捷|圆环|用量|小窗调节/.test(label)?'圆环与调节':'全局与模式'
    items.push({src,label,type,theme,scale:(+scale*100)+'%',size:size.width+' × '+size.height})
    files[src]=buf
  }
}
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>
:root{color-scheme:light dark;--bg:light-dark(#faf9f5,#191919);--line:light-dark(#ddd9cf,#444);--soft:light-dark(#696760,#b0b0b0)}
*{box-sizing:border-box}body{margin:0 auto;max-width:1560px;padding:28px 4%;background:var(--bg);font:14px/1.6 "Segoe UI","Microsoft YaHei",sans-serif}
h1{margin:0;font-size:24px}p,small{color:var(--soft)}nav,footer{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
button,select,a,input{font:inherit;color:inherit;border:1px solid var(--line);border-radius:8px;padding:6px 12px;text-decoration:none;background:var(--bg)}
button,a,select{cursor:pointer}button:hover,a:hover{border-color:#d97757}input{width:170px}main{margin-top:24px;display:grid;gap:18px;grid-template-columns:repeat(auto-fill,minmax(min(365px,100%),1fr))}
main button{padding:0;overflow:hidden;text-align:left}main img{width:100%;height:auto;aspect-ratio:1.52;object-fit:contain;display:block;background:light-dark(#eeeae2,#242424)}strong{display:block;padding:10px 12px 0}small{display:block;padding:0 12px 12px}
dialog{background:var(--bg);color:inherit;border:0;border-radius:12px;padding:12px;max-width:98vw;max-height:98vh}dialog::backdrop{background:#000b}
#frame{overflow:auto;max-height:80vh}#full{max-width:90vw;max-height:78vh;display:block;margin:auto;cursor:zoom-in}#full.zoom{max-width:none;max-height:none;cursor:zoom-out}
footer{margin-top:10px}#caption{flex:1;min-width:170px}
</style><h1>${title}</h1><p>本地开发版 · 隔离 Electron 客户端 · 模拟模型和用量数据 · ${items.length} 张 PNG 原图</p>
<nav><input type="search" placeholder="查找界面" aria-label="查找界面"><span id="count"></span></nav><main></main>
<dialog><div id="frame"><img id="full"></div><footer><span id="caption"></span><button id="prev">上一张</button><button id="next">下一张</button><a target="_blank" id="raw">打开原图</a><button id="exit">关闭</button></footer></dialog>
<script>
const all=${JSON.stringify(items)},filters={},q=document.querySelector('input'),grid=document.querySelector('main'),dlg=document.querySelector('dialog')
let shown=[],index=0
for(const [k,label] of Object.entries({type:'全部功能',theme:'全部主题',scale:'全部缩放'})){
 const sel=document.createElement('select');sel.setAttribute('aria-label',label);sel.add(new Option(label,''))
 for(const v of new Set(all.map(r=>r[k])))sel.add(new Option(v,v))
 q.before(sel);filters[k]=sel;sel.onchange=render
}
function render(){
 shown=all.filter(r=>r.label.includes(q.value.trim())&&Object.keys(filters).every(k=>!filters[k].value||filters[k].value===r[k]))
 count.textContent=shown.length+' 张';grid.replaceChildren()
 shown.forEach((r,i)=>{
 const b=document.createElement('button'),im=new Image(),title=document.createElement('strong'),sub=document.createElement('small')
 im.loading='lazy';im.alt=r.label;im.src=r.src;title.textContent=r.label;sub.textContent=[r.type,r.theme,r.scale,r.size].join(' · ')
 b.append(im,title,sub);b.onclick=()=>show(i);grid.append(b)})
}
function show(i){
 index=(i+shown.length)%shown.length;const r=shown[index]
 if(!dlg.open)dlg.showModal()
 full.className='';full.src=raw.href=r.src;full.alt=r.label;caption.textContent=[(index+1)+' / '+shown.length,r.label,r.theme,r.scale,r.size].join(' · ')
}
full.onclick=()=>full.classList.toggle('zoom');prev.onclick=()=>show(index-1);next.onclick=()=>show(index+1);exit.onclick=()=>dlg.close()
dlg.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();show(index+(e.key==='ArrowLeft'?-1:1))}}
q.oninput=render;render()
</script></html>`
new Function(html.split('<script>')[1].split('</script>')[0])
files['index.html']=Buffer.from(html)
fs.writeFileSync(path.join(root,'index.html'),html)
const archive=zipSync(files,{level:0})
const restored=unzipSync(archive)
for(const [name,bytes] of Object.entries(files))assert.ok(bytes.equals(restored[name]))
fs.writeFileSync(path.join(root,'../Pi-Desktop-Context-'+run+'.zip'),archive)
console.log({originals:items.length,states:states.length/2,bytes:archive.length})
