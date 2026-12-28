const test=require('node:test')
const assert=require('node:assert/strict')
const {run}=require('./code-runner.cjs')
const execute=(source,input='')=>run({source,input,language:'js'},new AbortController().signal)
test('isolation exposes input and output without host APIs',async()=>{
  const result=await execute('console.log(+readline()+1, typeof process, typeof require, typeof fetch, typeof WebSocket)','41')
  assert.equal(result.ok,true,result.output)
  assert.equal(result.output.trim(),'42 undefined undefined undefined undefined')
  assert.equal((await execute('3*14')).output,'42')
  assert.equal((await execute('throw Error("expected")')).ok,false)
})
test('stop runaway code and reject unsupported requests',async()=>{
  const controller=new AbortController()
  const running=run({language:'js',source:'while(true){}'},controller.signal)
  controller.abort()
  assert.deepEqual(await running,{ok:false,output:'已停止'})
  assert.throws(()=>run({language:'ps1',source:'1'},controller.signal))
  assert.throws(()=>execute('1','x'.repeat(65537)))
})
test('context markers follow user entries on the selected branch',()=>{
  const {inspect}=require('./context-notes.cjs')
  const branch=['决策[db] SQLite','待办【docs】 更新','已完成[docs]','撤销[db]','重开[docs] 更新'].map((content,i)=>({entryId:'u'+i,role:'user',content}))
  branch.push({entryId:'a',role:'assistant',content:'阻塞[other] 无效'})
  assert.deepEqual(inspect({},branch).markers.map(t=>t.entry),['u4'])
  assert.deepEqual(inspect({},branch.slice(0,2)).markers.map(t=>t.entry),['u0','u1'])
})

test('attachments cannot revoke a user decision',()=>{
  const {inspect}=require('./context-notes.cjs')
  const {layout,join}=require('./ux-rules.js')
  const question='决策[db] SQLite',parts=[{name:'example.txt',body:'撤销[db]'}]
  const entry={role:'user',entryId:'u',content:join(question,parts),attachmentLayout:layout(question,parts)}
  assert.deepEqual(inspect({},[entry]).markers.map(t=>t.text),[question])
})
test('project JavaScript preserves quotes and waits for approval',async()=>{
  const {workbench}=require('./workbench.cjs')
  const chat={folder:__dirname},signal=new AbortController().signal
  const edits={begin(){},finish(){},end(){},authorize(){throw Error('denied')}}
  const program={file:process.execPath,args:['-e','console.log("a'+String.fromCharCode(39)+'b")']}
  const execute=()=>workbench(chat,edits,{op:'shell',command:'node -e '+JSON.stringify(program.args[1])},process.env,signal,program)
  await assert.rejects(execute,/denied/)
  edits.authorize=()=>{}
  const result=await execute()
  assert.equal(result.ok,true,result.output)
  assert.equal(result.output.trim(),"a'b")
})
test('only recognized dependencies offer installation',()=>{
  const {dependency}=require('./mcp-local.cjs')
  assert.deepEqual(dependency('C:/app/NODE.exe'),{id:'OpenJS.NodeJS.LTS'})
  assert.equal(dependency('C:/app/custom-node.exe'),null)
})

test('Python discovery prefers portable runtime or project venv and never executes it',t=>{
  const fs=require('node:fs'),path=require('node:path')
  const {detect}=require('./project-python.cjs')
  const folder=fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pi-env-')))
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
  const home=path.join(folder,'Python'),venv=path.join(folder,'.venv','Scripts')
  for(const dir of [home,venv]){
    fs.mkdirSync(dir,{recursive:true})
    fs.writeFileSync(path.join(dir,'python.exe'),'not executable')
  }
  assert.equal(detect(folder,false,{PATH:home}),path.join(venv,'python.exe'))
  assert.equal(detect(folder,true,{PYTHONHOME:home}),path.join(home,'python.exe'))
  assert.equal(detect(folder,true,{}),undefined)
})
