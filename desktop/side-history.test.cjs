const assert=require('node:assert/strict'),test=require('node:test')
const {through,ledger}=require('./side-history.cjs')
const {compose}=require('./ux-rules.js')
test('only visible text through the chosen source is shared',()=>{
  const {message,attachmentLayout}=compose('first',[{name:'private.txt',body:'local data'}])
  const anchor={role:'assistant',timestamp:2,entryId:'answer',text:'reply'}
  const rows=[{role:'user',content:message,attachmentLayout},{role:'toolResult',content:'private'},
    {...anchor,content:[{type:'thinking',thinking:'private'},{type:'text',text:'reply'}]},{role:'user',content:'later'}]
  assert.deepEqual(through(rows,anchor).map(t=>t.content),['first','reply'])
  assert.throws(()=>through(rows,{...anchor,text:'modified'}),/版本/)
})
test('side branch tokens are window-, version- and chat-specific',()=>{
  const l=ledger(),a={entryId:'a',text:'current'}
  const {token}=l.remember('chat','question','answer',{id:'A',provider:'B'},a)
  for(const [store,owner,anchor] of [[l,'other',a],[ledger(),'chat',a],[l,'chat',{...a,text:'changed'}]])
    assert.throws(()=>store.branch(owner,[token],anchor))
  const rows=l.branch('chat',[token],a).entries
  assert.equal(rows[2].message.desktopSideCopy,true)
  assert.equal(rows[2].parentId,rows[1].id)
  assert.equal(rows[2].message.content[0].text,'answer')
})
