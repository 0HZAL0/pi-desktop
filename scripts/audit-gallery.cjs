// Run after PI_QA=1 captures and scripts/gallery.cjs. Validate every indexed
// original and its packaged copy, including the captures of the smaller window.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const base=path.resolve('dist',process.env.PI_QA_DIR||'qa-final'),dest=path.join(base,'Pi-Desktop-2.0-QA')
const groups=fs.readdirSync(base).filter(s=>/^\d+\.\d+$/.test(s)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
const newest=Math.max(...fs.readdirSync('desktop').filter(f=>/\.(js|cjs|mjs|css|html)$/.test(f)&&!/(?:\.test|smoke|layout)\.cjs$/.test(f)).map(f=>fs.statSync(path.join('desktop',f)).mtimeMs))
const fourth=process.env.PI_QA_SCALES==='4'||groups.some(v=>fs.existsSync(path.join(base,v,'2','index.json')))
const names=new Set(),inventory=[],summary={}
for(const v of groups){
  const fixtures=new Set()
  for(const scale of ['1','1.25','1.5',...(fourth?['2']:[])]){
    const dir=path.join(base,v,scale)
    const index=JSON.parse(fs.readFileSync(path.join(dir,'index.json')))
    const captured=new Set()
    for(const {name,label,dark} of index){
      const key=JSON.stringify([label,dark])
      assert.equal(captured.has(key),false,'duplicate '+name)
      captured.add(key)
      if(scale==='1')fixtures.add(key)
      assert.ok(fixtures.has(key),'unexpected variant '+name)
      const file=name+'.png'
      assert.equal(path.basename(file),file)
      const from=path.join(dir,file),to=path.join(dest,'v'+v,scale==='1'?'':scale,file)
      const relative=path.relative(dest,to).replaceAll('\\','/')
      assert.ok(!names.has(relative))
      names.add(relative)
      const b=fs.readFileSync(from),at=fs.statSync(from).mtimeMs
      assert.ok(at>=newest,'older than client '+from)
      assert.ok(b.equals(fs.readFileSync(to)),'different file '+relative)
      assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a')
      const width=b.readUInt32BE(16),height=b.readUInt32BE(20)
      assert.ok(Math.abs(width/Number(scale)-(label.startsWith('小窗')?760:1240))<4,'scale '+relative)
      assert.ok(height/Number(scale)>=549)
      inventory.push({group:v,label,theme:dark?'深色':'浅色',scale,width,height,file:relative,captured:new Date(at).toISOString()})
    }
    assert.equal(captured.size,fixtures.size)
    for(const k of captured){
      const [label,dark]=JSON.parse(k)
      assert.ok(captured.has(JSON.stringify([label,!dark])))
    }
  }
  summary[v]=fixtures.size/2
}
assert.equal(fs.readdirSync(dest,{recursive:true}).filter(x=>x.endsWith('.png')).length,names.size)
if(process.env.PI_QA_BASELINE){
  const previous=JSON.parse(fs.readFileSync(process.env.PI_QA_BASELINE,'utf8')).images
  const identity=({group,label,theme,scale})=>JSON.stringify([group,label,theme,String(scale)])
  const current=new Set(inventory.map(identity))
  for(const item of previous)assert.ok(current.has(identity(item)),'missing baseline state '+identity(item))
  console.log('PASS retained all previous group, label, theme and scale combinations',previous.length)
}
fs.writeFileSync(path.join(base,'inventory.json'),JSON.stringify({summary,images:inventory},null,2))
console.log('PASS fresh files, complete theme/scale pairs and exact PNG copies',names.size,summary)
