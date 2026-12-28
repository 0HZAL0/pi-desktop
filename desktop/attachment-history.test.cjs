const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {history,same}=require('./attachment-history.cjs')
const {copies}=require('./attachment-copies.cjs')
const {compose}=require('./ux-rules.js'),record=require('./attachment-record.cjs')
const {entriesFor}=require('./usage.cjs')
const current={id:'a',mode:0,assistantId:'default'},other={...current,id:'b',assistantId:'other'}
function example(){
  const image={type:'image',mimeType:'image/png',data:'YWJj'}
  const parts=[{name:'part.txt',file:{},body:'ONLY',path:'pi-attachment:/snap',offset:0},
    {name:'pic.png',file:{},image},{name:'local.txt',body:'HIDDEN',file:{},sessionOnly:true},
    {name:'private.txt',body:'HIDDEN',file:{},private:true},{name:'hidden.txt',body:'HIDDEN'}]
  const {message,attachmentLayout}=compose('question',parts)
  const parent={type:'custom',id:'p',customType:'pi-desktop.attachments.v1',data:record.prepare(message,[image],attachmentLayout)}
  const row={type:'message',id:'q',parentId:'p',message:{role:'user',content:[{type:'text',text:message},image],attachmentLayout}}
  const read=()=>entriesFor(null,current,[parent,row])
  const call=args=>history({current,chats:[other],read},{id:current.id,owner:other.id,...args})
  return {parent,row,call}
}
test('history uses bound selection and explicit scope, rechecks owner at preview',()=>{
  const {call}=example()
  assert.throws(()=>call({op:'list'}))
  const items=call({op:'list',all:true})
  assert.deepEqual(items.map(t=>t.name),['part.txt','pic.png'])
  assert.ok(!JSON.stringify(items).includes('ONLY'))
  const key=items[0].key
  assert.throws(()=>call({op:'preview',key}))
  assert.throws(()=>call({op:'preview',id:'stale',key,all:true}))
  assert.equal(call({op:'preview',key,all:true}).body,'ONLY')
  assert.equal(call({op:'preview',key:items[1].key,all:true}).body,'YWJj')
  assert.equal(same({mode:1,folder:'a'},{mode:2,folder:'a'}),false)
})
test('unbound message layout and forged selection are not reusable',()=>{
  const {parent,call}=example()
  parent.data.map.files[0].body='FAKE'
  assert.deepEqual(call({op:'list',all:true}),[])
})
test('originals are explicit, scoped, restartable and separately removable',t=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'pi-copies-'))
  t.after(()=>fs.rmSync(data,{recursive:true,force:true}))
  const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}
  const invoke=(op,extra={},owner=current)=>copies({data,storage,current:owner},{op,id:owner.id,...extra})
  const key=invoke('saveCopy',{name:'selected.txt',bytes:Buffer.from('ABC')})
  assert.equal(invoke('copies')[0].key,key)
  assert.deepEqual(invoke('copies',{},other),[])
  assert.throws(()=>invoke('readCopy',{key},other))
  assert.throws(()=>invoke('removeCopy',{key:'../library.json',all:true}))
  assert.equal(invoke('readCopy',{key,all:true},other).bytes.toString(),'ABC')
  invoke('removeCopy',{key})
  assert.deepEqual(invoke('copies'),[])
  assert.throws(()=>invoke('readCopy',{key}))
})
