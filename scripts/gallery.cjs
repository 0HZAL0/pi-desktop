const fs=require('node:fs'),path=require('node:path')
const root=path.resolve(process.env.PI_QA?path.join('dist',process.env.PI_QA_DIR||'qa-final'):process.env.PI_REVIEW_FINAL?'dist/preview-review':'dist/review')
const version=process.argv[2]
const versions=version?[version]:fs.readdirSync(root).filter(x=>/^\d+\.\d+$/.test(x)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
const categories={'1.4':'交互与恢复状态','1.6':'基础界面与设置','1.5':'会话与消息定位','1.7':'上下文与使用统计','1.8':'审批与文件变更','1.9':'对话与消息队列','1.10':'联网、MCP 与技能','1.11':'记忆与知识库','1.12':'模型对比与参数','1.13':'项目工作台','2.0':'工作流与同步'}
const output=path.join(root,'Pi-Desktop-'+(version||(process.env.PI_QA?'2.0-QA':'all')))
fs.mkdirSync(output,{recursive:true})
const appVersion=require('../package.json').version
const qa=!!process.env.PI_QA
const title=v=>qa?categories[v]:v+' · '+categories[v]
const fourth=!version&&versions.some(v=>fs.existsSync(path.join(root,v,'2','index.json')))
let cards='',count=0,originals=0
for(const v of versions){
  const scales=version?[]:['1.25','1.5',...(fourth?['2']:[])].map(scale=>{
    const dir=path.join(root,v,scale)
    const target=path.join(output,'v'+v,scale)
    fs.mkdirSync(target,{recursive:true})
    const variants=new Map()
    for(const item of JSON.parse(fs.readFileSync(path.join(dir,'index.json')))){
      const file=item.name+'.png'
      fs.copyFileSync(path.join(dir,file),path.join(target,file))
      variants.set(item.label+item.dark,'v'+v+'/'+scale+'/'+file)
      originals++
    }
    return variants
  })
  const src=path.join(root,v,'1')
  const rows=JSON.parse(fs.readFileSync(path.join(src,'index.json')))
  if(qa){
    const keys=new Set(rows.map(r=>r.label+r.dark))
    if(keys.size!==rows.length||scales.some(s=>s.size!==rows.length)||rows.some(r=>!keys.has(r.label+!r.dark)))throw Error('Incomplete or duplicate views '+v)
  }
  const target=path.join(output,'v'+v)
  fs.mkdirSync(target,{recursive:true})
  for(const item of rows.sort((a,b)=>a.label.localeCompare(b.label,'zh-CN')||Number(a.dark)-Number(b.dark))){
    const name=item.name+'.png'
    if(scales.some(s=>!s.has(item.label+item.dark)))throw Error('Missing scale '+name)
    fs.copyFileSync(path.join(src,name),path.join(target,name))
    const alternatives=scales.map((s,i)=>' data-img'+i+'="'+(s.get(item.label+item.dark)||'')+'"').join('')
    cards+='<button data-theme="'+(item.dark?'深色':'浅色')+'" data-v="'+v+'"><img loading="lazy"'+alternatives+' src="v'+v+'/'+name+'" alt="'+item.label+'"><div>'+item.label+'<small>'+(qa?categories[v]:'v'+v)+' · '+(item.dark?'深色':'浅色')+'</small></div></button>'
    count++;originals++
  }
}
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pi Desktop · 界面验收</title>
<style>*{box-sizing:border-box}body{background:#191919;color:#eee;font:14px/1.6 "Segoe UI","Microsoft YaHei",sans-serif;margin:3vw auto;width:92vw;max-width:1650px}h1{font-weight:600;letter-spacing:-.025em;margin-bottom:4px}h1 b{color:#de805e;margin-right:14px}p,small{color:#b0b0b0;margin:0}nav{display:flex;flex-wrap:wrap;gap:8px;background:#191919;position:sticky;top:0;padding:18px 0}button,select,input{background:#292929;border:1px solid #444;padding:8px 12px;color:inherit;border-radius:8px;font:inherit}button{cursor:pointer}button:hover{border-color:#de805e}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:16px}main button{padding:0;overflow:hidden;background:#242424;text-align:left;border-radius:12px}main div{padding:10px 14px}small{float:right}img{display:block;width:100%;height:auto}dialog{color:inherit;background:#242424;border:1px solid #444;padding:0;border-radius:12px;max-width:96vw}dialog img{width:auto;max-width:95vw;max-height:82vh}dialog::backdrop{background:#000c}footer{padding:10px;display:flex;gap:8px;align-items:center}span{margin-right:auto}input{min-width:0;flex:auto}#matches{align-self:center;font-variant-numeric:tabular-nums;color:#bbb}button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid #de805e;outline-offset:2px}dialog img{cursor:zoom-in}dialog.original{overflow:auto;max-height:96vh}dialog.original img{max-width:none;max-height:none;cursor:zoom-out}dialog.original footer{position:sticky;bottom:0;left:0;background:#242424}footer button{flex:none}dialog img{margin:auto}dialog span{overflow-wrap:anywhere}</style>
<h1><b>Pi Desktop</b>界面验收 · ${count} 个界面与主题组合${version?'':' · 共 '+originals+' 份原图'}</h1><p>实际客户端截图，采用隔离示例数据。${qa?'全部截图来自 '+appVersion+' 本地开发预览版。':process.env.PI_REVIEW_FINAL?'全部截图来自 '+appVersion+' 本地开发预览版，版本号表示功能所属阶段。':''}模型回复、用量、费用、网络结果和异常状态使用本地模拟数据。文件操作在隔离项目中执行。点击放大，再点图片查看原始尺寸。方向键翻页，Esc 关闭。</p>
<nav><select id="release"><option value="">全部功能</option>${versions.map(v=>'<option value="'+v+'">'+title(v)+'</option>').join('')}</select><select id="theme"><option value="">全部主题</option><option>浅色</option><option>深色</option></select>${version?'':'<select id="scale"><option value="">100%</option><option value="img0">125%</option><option value="img1">150%</option>'+(fourth?'<option value="img2">200%</option>':'')+'</select>'}<input placeholder="搜索界面" type="search" aria-label="搜索界面"><output id="matches">共 ${count} 张</output></nav>
<main>${cards}</main><dialog><img><footer><span></span><button>上一张</button><button>下一张</button><button>关闭</button></footer></dialog>
<script>
const all=[...document.querySelectorAll('main button')],d=document.querySelector('dialog'),buttons=d.querySelectorAll('button')
let i=0,items=all
for(const b of all)b.firstChild.dataset.base=b.firstChild.getAttribute('src')
document.querySelector('nav').oninput=()=>{
 const v=document.querySelector('#release').value,t=document.querySelector('#theme').value,q=document.querySelector('input').value
 const scale=document.querySelector("#scale")?.value||"base"
 for(const b of all){
  const img=b.firstChild
  const url=img.dataset[scale]
  if(url&&img.getAttribute("src")!==url)img.src=url
  b.hidden=!!(!url||v&&v!==b.dataset.v||t&&t!==b.dataset.theme||!b.textContent.includes(q))
 }
 items=all.filter(b=>!b.hidden)
 document.querySelector('#matches').value=items.length?'共 '+items.length+' 张':'没有匹配的界面'
}
d.firstChild.onclick=()=>{d.classList.toggle('original');d.scrollTo(0,0)}
function show(n){
 d.classList.remove('original')
 d.scrollTo(0,0)
 i=(n+items.length)%items.length
 d.firstChild.alt=items[i].firstChild.alt
 d.firstChild.src=items[i].firstChild.src
 d.querySelector('span').textContent=(i+1)+' / '+items.length+'　'+items[i].firstChild.alt+' · '+items[i].dataset.theme
 if(!d.open)d.showModal()
}
for(const b of all)b.onclick=()=>show(items.indexOf(b))
buttons[0].onclick=()=>show(i-1)
buttons[1].onclick=()=>show(i+1)
buttons[2].onclick=()=>d.close()
d.onkeydown=e=>{if(e.key==='ArrowLeft')show(i-1);if(e.key==='ArrowRight')show(i+1)}
</script></html>`
fs.writeFileSync(path.join(output,'index.html'),html)
console.log(output,count)
