const test=require('node:test')
const assert=require('node:assert/strict')
const {create,scrub}=require('./browser/annotations.cjs')
const {compose,split}=require('./ux-rules.js')
const {prepare}=require('./attachment-record.cjs')
const {candidates}=require('./browser/sources.cjs')
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')

test('numbered webpage records coexist with ordinary files and image attachments',()=>{
  const text='#1 翻译标题\n#2 解释控件'
  const parts=[{name:'网页标注 #1.json',body:'{"number":1}'},{name:'网页标注 #1.png',image:true},
    {name:'网页标注 #2.json',body:'{"number":2}'}]
  const {message,attachmentLayout}=compose(text,parts)
  const record=prepare(message,[{type:'image'}],attachmentLayout)
  const result=split(message,record.map)
  assert.equal(result.question,text)
  assert.deepEqual(result.items.map(i=>i.body),[parts[0].body,parts[2].body])
  assert.deepEqual(record.map.images,[parts[1].name])
})
test('scrub removes secret fields and URL parameters',()=>{
  const value=scrub('token=sk-abc 密码：秘密 https://example.org/?session=abc hello@example.org')
  assert.doesNotMatch(value,/abc|秘密|hello@/)
})
test('verification is owner-scoped and rejects a relocated page and unapproved reload',async()=>{
  const notes=create(()=>{})
  const url='http://localhost:3000/'
  const view={webContents:{getURL:()=>url,isDestroyed:()=>false}}
  const item={t:{view},owner:'chat',entry:{},url}
  notes.records.set('one',item)
  await assert.rejects(notes.verify('one','another'),/其他对话/)
  await assert.rejects(notes.verify('one','chat',true),/未授权/)
  item.url+='changed'
  await assert.rejects(notes.verify('one','chat'),/标签已变化/)
})
test('verification checks individual computed properties, including normalized color',async()=>{
  const notes=create(()=>{})
  const url='http://localhost:3000/'
  const info={tag:'button',role:'button',text:'打开',styles:{color:'black',padding:'1px'},rect:{x:5,y:5}}
  const view={webContents:{getURL:()=>url,isDestroyed:()=>false,executeJavaScriptInIsolatedWorld:async()=>({...info,styles:{color:'rgb(255, 0, 0)',padding:'1px'}})}}
  notes.records.set('one',{t:{view},owner:'chat',entry:{},url,info,diff:{color:'#ff0000',padding:'2px'},expected:{color:'rgb(255, 0, 0)',padding:'2px'}})
  const r=await notes.verify('one','chat')
  assert.deepEqual(r.checks.map(c=>c.pass),[true,false])
  assert.equal(r.pass,false)
})
test('source hints only return locations and never open metadata paths',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pi-ask-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  await fs.writeFile(path.join(dir,'ui.js.map'),JSON.stringify({version:3,sources:['src/Button.vue'],sourcesContent:['<button>查看项目详情</button>']}))
  const hints=await candidates(dir,{source:['../../outside'],text:'查看项目详情',classes:''})
  assert.equal(hints[0].file,'src/Button.vue')
  assert.equal(hints[0].map,'ui.js.map')
  assert.doesNotMatch(JSON.stringify(hints),/outside|查看项目详情/)
})
