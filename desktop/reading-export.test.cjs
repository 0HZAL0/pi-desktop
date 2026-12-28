const test=require('node:test'),assert=require('node:assert/strict')
const {produce}=require('./reading-export.cjs')
const attachments=require('./attachment-record.cjs')
function fixture(){
  const content='我的邮箱 user@example.org'
  const map={...require('./ux-rules.js').layout(content,[]),citations:[{title:'手册',location:'第一节'}]}
  return {chats:[{id:'one',title:'私有标题',folder:'私人目录',entries:[
    {type:'custom',id:'a',customType:attachments.type,data:attachments.prepare(content,[],map)},
    {id:'b',parentId:'a',message:{role:'user',content}},
    {id:'c',message:{role:'assistant',model:'secret-model',content:[{type:'thinking',thinking:'私密推理'},{type:'text',text:'答复内容'}]}},
    {id:'d',message:{role:'toolResult',content:'工作内容'}}
  ]}]}
}
test('selective reading does not include private metadata, hidden reasoning or deselected messages',()=>{
  const data=fixture(),args={format:'json',sources:true}
  const {rows,stamp}=produce(data,args,true)
  assert.equal(rows.length,2)
  assert.ok(rows[0].sensitive)
  assert.match(rows[0].preview,/引用来源\n手册/)
  const opts={...args,stamp,selected:[rows[1].key]}
  const output=produce(data,opts)
  assert.match(output,/答复内容/)
  assert.doesNotMatch(output,/私有标题|手册|私密推理|工作内容|secret-model|私人目录|邮箱/)
  assert.throws(()=>produce(data,{...opts,models:true}),/已变化/)
  data.chats[0].entries[2].message.content[1].text='变更'
  assert.throws(()=>produce(data,opts),/已变化/)
})
test('ZIP exports only saved message attachment bytes under generated paths',()=>{
  const ux=require('./ux-rules.js')
  const parts=[{name:'../readme.txt',body:'snapshot'}]
  const text=ux.join('hello',parts),map=ux.layout('hello',parts)
  const entries=[{id:'a',type:'custom',customType:attachments.type,data:attachments.prepare(text,[],map)},
    {id:'b',parentId:'a',message:{role:'user',content:text}}]
  const data={chats:[{id:'first',title:'test',entries}]}
  const options={format:'zip',attachments:true}
  const {rows,stamp}=produce(data,options,true)
  const files=require('fflate').unzipSync(produce(data,{...options,stamp,selected:[rows[0].key]}))
  const [{snapshots}]=JSON.parse(Buffer.from(files['index.json']))
  assert.equal(snapshots[0].file,'attachments/1/1.txt')
  assert.equal(Buffer.from(files[snapshots[0].file]).toString(),'snapshot')
})
test('ZIP keeps branch relationships without deriving filenames from titles',()=>{
  const data=fixture()
  data.chats.push({...data.chats[0],title:'../branch',id:'two',parentChat:'one'})
  const args={format:'zip',work:true}
  const {rows,stamp}=produce(data,args,true)
  const files=require('fflate').unzipSync(produce(data,{...args,stamp,selected:rows.map(t=>t.key)}))
  const index=JSON.parse(Buffer.from(files['index.json']))
  assert.equal(index[1].parentChat,index[0].id)
  assert.equal(index[1].file,'chats/0002.html')
  assert.match(Buffer.from(files[index[1].file]).toString(),/工作内容/)
})
