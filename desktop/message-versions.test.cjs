const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const v=require('./message-versions.cjs'),branch=require('./message-branch.cjs')
const {buildSessionContext}=require('../node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js')
function fixture(){
  const entries=[{type:'session',version:3,id:'header'}]
  let i=0
  function add(role,text){
    const e={id:String(++i),parentId:entries.length===1?null:entries.at(-1).id,type:'message',message:{role,timestamp:i,content:[{type:'text',text}]}}
    entries.push(e)
    return {entryId:e.id,role,timestamp:i}
  }
  function apply(op){
    const {rows,replay}=v.plan(entries,op)
    entries.push(...rows)
    if(replay)return add('user',replay.message)
  }
  function page(m,role,step){
    const messages=v.pathOf(entries).filter(e=>e.message).map(e=>({...e.message,entryId:e.id}))
    v.decorate(entries,messages)
    const pager=messages.find(x=>x.entryId===m.entryId)?.versions?.find(t=>t.role===role)
    assert.ok(pager)
    apply({...pager,action:'switch',step})
  }
  const texts=()=>buildSessionContext(entries.slice(1)).messages.map(m=>m.content[0].text)
  return {entries,add,apply,page,texts}
}
test('问题、回答和后续追问分别恢复各自选中的版本，模型仅收到活动路径',()=>{
  const {add,apply,texts,page}=fixture()
  const a=add('user','A'),a1=add('assistant','A1')
  add('user','B');const b1=add('assistant','B1')
  apply({...b1,action:'retry'});const b2=add('assistant','B2')
  apply({...a,action:'retry'});const a2=add('assistant','A2')
  add('user','C');add('assistant','C1')
  page(a2,'assistant',-1)
  assert.deepEqual(texts(),['A','A1','B','B2'])
  page(b2,'assistant',-1)
  const d=apply({...a,action:'edit',text:'D'})
  add('assistant','D1')
  page(d,'user',-1)
  assert.deepEqual(texts(),['A','A1','B','B1'])
  page(a1,'assistant',1)
  assert.deepEqual(texts(),['A','A2','C','C1'])
  assert.throws(()=>apply({...b1,action:'retry'}))
})
test('编辑回答沿用原请求，创建分支复制选中内容，连续重试后可切回编辑版本',()=>{
  const {entries,add,apply,texts,page}=fixture()
  add('user','A');const a=add('assistant','old')
  apply({...a,action:'edit',text:'new'})
  assert.deepEqual(texts(),['A','new'])
  assert.equal(entries.filter(e=>e.message?.role==='assistant').length,1)
  assert.equal(branch(entries,{...a,action:'branch'}).entries.at(-1).message.content[0].text,'new')
  apply({...a,action:'retry'});const b=add('assistant','second')
  apply({...b,action:'retry'});const c=add('assistant','third')
  page(c,'assistant',-1);page(b,'assistant',-1)
  assert.deepEqual(texts(),['A','new'])
  page(a,'assistant',-1)
  assert.deepEqual(texts(),['A','old'])
})
test('派发前中断可恢复，拒绝无效版本及越界切换，保留原始文件',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-versions-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const file=path.join(dir,'session.jsonl')
  const {entries,add,apply}=fixture()
  add('user','Q');const a=add('assistant','A')
  fs.writeFileSync(file,entries.map(e=>JSON.stringify(e)).join('\n'))
  assert.throws(()=>apply({action:'switch',user:'1',version:'1',role:'assistant',step:-1}))
  const {rows}=v.plan(entries,{...a,action:'retry'})
  v.append(file,entries,rows)
  const read=()=>require('./context-recovery.cjs').parse(fs.readFileSync(file,'utf8'))
  v.recover(file,read())
  assert.equal(v.pathOf(read()).at(-2).id,a.entryId)
  assert.deepEqual(read().slice(0,entries.length),entries)
  assert.ok(!v.pending(read()))
})
test('历史写入和外部操作需复核，纯观察无需额外确认',()=>{
  const call=(name,action)=>({message:{role:'assistant',content:[{type:'toolCall',name,arguments:{action}}]}})
  assert.equal(v.risky([call('read'),call('browser_use','observe')]),false)
  for(const name of ['edit','bash','computer_use','browser_use'])assert.ok(v.risky([call(name,'click')]))
})
test('阅读导出和压缩前恢复都使用选中回答，完整会话保留旧版本',()=>{
  const {entries,add,apply}=fixture()
  add('user','Q');const a=add('assistant','old')
  apply({...a,action:'edit',text:'revised'})
  const parentId=entries.at(-1).id
  entries.push({type:'compaction',parentId,id:'cut',timestamp:'stamp',firstKeptEntryId:'cut',details:{desktop:{version:1}}})
  const restored=branch(entries,{action:'restore-context',role:'compaction',entryId:'cut',timestamp:'stamp'})
  assert.equal(buildSessionContext(restored.entries.slice(1)).messages.at(-1).content[0].text,'revised')
  const exported=require('./backup-format.cjs').readable({chats:[{entries,title:'test'}]},'md')
  assert.match(exported,/revised/)
  assert.doesNotMatch(exported,/old/)
  assert.equal(entries[2].message.content[0].text,'old')
})
