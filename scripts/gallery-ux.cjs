const {app,nativeImage,BrowserWindow}=require('electron')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {zipSync,unzipSync}=require('fflate')
const followUp=process.argv.includes('--follow-up')
const root=path.resolve('dist',followUp?'follow-up-qa':'ux-qa')
const labels={'project-b':'新项目空白草稿','full-text':'全文发送说明',delete:'删除确认',recreate:'反向重建',handoff:'查阅转编程',
  sent:'长附件折叠',edit:'编辑问题与附件','empty-model':'无模型入口',connect:'模型配置',close:'关闭保护',
  approval:'等待授权',task:'运行中心',models:'模型搜索',search:'会话搜索',located:'附件命中行'}
for(const [w,h] of [[760,550],[960,640],[1240,820],[1440,900],[1920,1080]])labels['workspace-'+w]='项目上下文 · '+w+' × '+h
if(followUp){
  Object.assign(labels,{off:'可重新开启思考',levels:'思考档位',literal:'正文与代码块',structured:'两份文字和一张图片',
    embedded:'附件正文中的同名标记','structured-edit':'单独编辑与移除',mixed:'混合整轮撤销',inverse:'反向整轮恢复',
    conflict:'冲突保护','content-only':'还原修改前内容'})
  for(const w of [760,960,1240,1440,1920])labels['hidden-'+w]='无思考控件 · '+w
}
const cases=followUp?14:11,perTheme=Object.keys(labels).length
const entries=[]
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-gallery-')))
app.whenReady().then(async()=>{
  for(const scale of [1,1.25,1.5,2]){
    const log=fs.readFileSync(path.join(root,'ux-'+scale+'.log'),'utf8')
    assert.deepEqual([...log.matchAll(/^PASS (\d+)/gm)].map(t=>Number(t[1])).sort((a,b)=>a-b),Array.from({length:cases},(_,i)=>i+1))
    for(const theme of ['light','dark']){
      for(const [key,label] of Object.entries(labels)){
        const src=scale+'/'+theme+'-'+key+'.png'
        const image=nativeImage.createFromPath(path.join(root,src))
        assert.ok(!image.isEmpty(),src)
        const {width,height}=image.getSize()
        assert.ok(width>0&&height>0)
        entries.push({src,theme,label,scale,width,height})
      }
    }
  }
  const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pi Desktop · 桌面体验修复验收</title>'+
    '<style>*{box-sizing:border-box}body{margin:0 auto;padding:28px;max-width:1540px;background:#faf9f5;color:#292824;font:14px "Microsoft YaHei UI",sans-serif}header{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 0 20px}h1{font-size:23px;margin:0 auto 0 0}select{background:white;border:1px solid #dedcd5;border-radius:8px;padding:8px 12px;color:inherit}main{display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(min(100%,410px),1fr))}a{text-decoration:none;color:inherit;border:1px solid #dedcd5;border-radius:12px;overflow:hidden;background:white}a:hover{border-color:#b65030}img{width:100%;aspect-ratio:16/10;object-fit:contain;background:#efeee8;display:block}p{padding:0 14px}small{color:#706e66;float:right}</style>'+
    '<header><h1>Pi Desktop · 桌面体验修复验收</h1><span id="count"></span><select aria-label="显示缩放" id="scale"><option value="">全部缩放</option>'+[1,1.25,1.5,2].map(s=>'<option value="'+s+'">'+s*100+'%</option>').join('')+
    '</select><select id="theme" aria-label="主题"><option value="">全部主题</option><option value="light">浅色</option><option value="dark">深色</option></select></header><main>'+
    entries.map(t=>'<a data-theme="'+t.theme+'" data-scale="'+t.scale+'" href="'+t.src+'"><img loading="lazy" src="'+t.src+'" alt="'+t.label+'"><p><small>'+t.width+' × '+t.height+'</small>'+t.label+' · '+(t.theme==='dark'?'深色':'浅色')+' · '+100*t.scale+'%</p></a>').join('')+
    '</main><script>function apply(){let n=0;for(const a of document.links){a.hidden=Array.from(document.querySelectorAll("select")).some(s=>s.value&&s.value!==a.dataset[s.id]);if(!a.hidden)n++}document.getElementById("count").textContent=n+" 张原图"}document.onchange=apply;apply()</script></html>'
  fs.writeFileSync(path.join(root,'index.html'),html)
  fs.writeFileSync(path.join(root,'inventory.json'),JSON.stringify(entries,null,2))
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true}})
  await win.loadFile(path.join(root,'index.html'))
  const check=await win.webContents.executeJavaScript("(()=>{document.querySelector('#scale').value='1.5';document.querySelector('#theme').value='dark';apply();return [document.links.length,document.querySelectorAll('a:not([hidden])').length,[...document.links].every(a=>a.href===a.firstChild.src)]})()")
  assert.deepEqual(check,[perTheme*8,perTheme,true])
  console.log('PASS',entries.length,'PNG decoded, local gallery links and filters verified')
  const files=Object.fromEntries(['index.html','inventory.json',...entries.map(t=>t.src)].map(name=>[name,fs.readFileSync(path.join(root,name))]))
  const archive=path.join(root,followUp?'Pi-Desktop-Follow-Up.zip':'Pi-Desktop-UX.zip')
  fs.writeFileSync(archive,zipSync(files,{level:1}))
  const unpacked=unzipSync(fs.readFileSync(archive))
  assert.equal(Object.keys(unpacked).length,perTheme*8+2)
  for(const [name,bytes] of Object.entries(files))assert.ok(bytes.equals(unpacked[name]),name)
  console.log('PASS offline ZIP,',perTheme*8+2,'files checked byte for byte')
  app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
