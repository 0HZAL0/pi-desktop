const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {studio,mcp,endpoint}=require('./studio.cjs')
const {exchange}=require('./sync.cjs')
const {workflows}=require('./workflows.cjs')
test('斜杠菜单只返回当前助手或模式启用的技能名称与正文',async()=>{
  let c={id:'a',mode:0,assistantId:'writer'}
  const library={resources:{'assistant:writer':{skills:[
    {id:'proof',title:'校对',body:'检查错字',previous:'旧正文',on:true},
    {title:'摘要',body:'未启用',on:false}
  ],mcp:[{title:'服务'}]}}}
  const api=studio({library,owner:()=>c,save(){},test:true})
  const list=id=>api.resources({id,op:'slashSkills'})
  assert.deepEqual(await list('a'),[{id:'proof',title:'校对',body:'检查错字'}])
  assert.deepEqual(await api.resources({id:'a',op:'slashCatalog'}),[{id:'proof',title:'校对',description:'检查错字'}])
  assert.deepEqual(await api.resources({id:'a',op:'slashSkills',value:['removed']}),[])
  c={id:'b',mode:0}
  await assert.rejects(list('a'))
  assert.deepEqual(await list('b'),[])
  c.mode=1
  assert.deepEqual(await list('b'),[])
})
test('resources and memory are scoped, disabled by default and stale actions rejected',async()=>{
  let c={id:'a',mode:0,assistantId:'a1'}
  const api=studio({library:{},save(){},owner:()=>c,test:true,root:'default'})
  const run=(op,value)=>api.resources({id:c.id,op,value,url:'https://example.org'})
  await assert.rejects(run('web'))
  await run('read',true)
  assert.ok((await run('web')).length)
  const add=scope=>api.memory({id:c.id,op:'add',scope,title:'item',body:scope})
  await add('global');await add('assistant:a1')
  c={id:'b',mode:0,assistantId:'a2'}
  await assert.rejects(run('web'))
  await assert.rejects(api.resources({op:'get',id:'a'}))
  const context=()=>api.memory({id:c.id,op:'context'})
  assert.doesNotMatch(await context(),/a1/)
  c={id:'c',mode:1,folder:'example'}
  await add('project:1:example')
  assert.match(await context(),/project:1/)
  c.mode=2
  assert.doesNotMatch(await context(),/project:1/)
  assert.throws(()=>endpoint('http://example.org'))
  assert.throws(()=>endpoint('https://user:password@example.org'))
})
test('MCP initialization and tool calls use negotiated headers and independent sessions',async()=>{
  const steps=[]
  async function send(url,{headers,body},id){
    const rpc=JSON.parse(body)
    steps.push(rpc.method)
    if(id===1)return {session:'example',text:JSON.stringify({id,result:{protocolVersion:rpc.params.protocolVersion}})}
    assert.equal(headers['Mcp-Session-Id'],'example')
    assert.ok(headers['MCP-Protocol-Version'])
    return {text:JSON.stringify({id,result:{tools:[{name:'read_notes',inputSchema:{}}],content:['example']}})}
  }
  assert.equal((await mcp('demo',null,null,send))[0].title,'read_notes')
  assert.deepEqual(steps,['initialize','notifications/initialized','tools/list'])
  assert.match((await mcp('demo','read_notes','{}',send))[0].body,/example/)
})
test('daily opt in, no duplicate on same day, budget stops after known or unknown cost',async()=>{
  for(const cost of [.5,null]){
    const library={}
    const wf=workflows({library,save(){},locked:()=>false,pool:()=>({runSingle:async()=>({id:'result',cost,text:'ok'})})})
    const step={model:{id:'mock',provider:'test'},message:'test'}
    const entry={name:'Morning',time:'08:45',steps:[step,step],budget:.4}
    const key=(await wf.action({op:'add',entry})).tasks[0].id
    const t=new Date(2026,2,2,8,45)
    await wf.tick(t)
    assert.equal(library.executions,undefined)
    await wf.action({op:'enable',key,enabled:true})
    await wf.tick(t);await wf.tick(t)
    assert.equal(library.executions.length,1)
    assert.equal(library.executions[0].steps.length,1)
    assert.match(library.executions[0].status,/预算/)
  }
})
test('directory sync excludes credentials, tasks and permissions, validates before applying',t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'pi-prefs-'))
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
  const source={attachmentMB:85,concurrency:4,permissions:'secret',apiKey:'secret',workflows:['secret']}
  const model={provider:'secret',id:'private'}
  source.modeSettings={0:{send:'ctrl',fallback:true,fallbacks:[model],defaultModel:model,predict:true,prediction:model}}
  const {file}=exchange(folder,{op:'push',ui:{theme:'dark',apiKey:'secret'}},source,()=>{})
  assert.doesNotMatch(fs.readFileSync(file,'utf8'),/secret/)
  const target={permissions:'old',modeSettings:{0:{fallback:false,predict:false}}}
  const shared=JSON.parse(fs.readFileSync(file,'utf8'))
  assert.deepEqual(shared.settings.modeSettings[0],{send:'ctrl'})
  shared.settings.modeSettings[0]=source.modeSettings[0]
  fs.writeFileSync(file,JSON.stringify(shared))
  assert.equal(exchange(folder,{op:'pull'},target,()=>{}).ui.theme,'dark')
  assert.deepEqual(target.modeSettings[0],{send:'ctrl',fallback:false,predict:false})
  assert.equal(target.permissions,'old');assert.equal(target.attachmentMB,85)
  fs.writeFileSync(file,'{}')
  assert.throws(()=>exchange(folder,{op:'pull'},target,()=>{}))
  assert.equal(target.attachmentMB,85)
})

test('目录同步预览、版本校验、写入与回滚包含新会话窗口，旧会话保持不变',t=>{
  const {describe}=require('./sync.cjs')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-window-sync-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const a='["demo","a"]',b='["demo","b"]'
  const defaults={[a]:{kind:'tokens',value:65536},[b]:null}
  const {file}=exchange(dir,{op:'push'},{quickWindows:{...defaults,invalid:'skip'}},()=>{})
  const chat={quickWindows:{[a]:{kind:'full'}}}
  const target={quickWindows:chat.quickWindows,chats:[chat]}
  const plan=describe(dir,{},target)
  assert.deepEqual(plan.remote.quickWindows,defaults)
  assert.deepEqual(plan.fields,['新会话上下文窗口'])
  const pull=(revision,save=()=>{})=>exchange(dir,{op:'pull',revision},target,save)
  target.quickWindows={[a]:null}
  assert.throws(()=>pull(plan.revision),/重新预览/)
  assert.throws(()=>pull(null,()=>{throw Error('失败')}),/失败/)
  assert.deepEqual(target.quickWindows,{[a]:null})
  pull()
  assert.deepEqual(target.quickWindows,defaults)
  assert.deepEqual(chat.quickWindows,{[a]:{kind:'full'}})
  assert.deepEqual(describe(dir,{},target).fields,[])
  const old=JSON.parse(fs.readFileSync(file))
  delete old.settings.quickWindows
  fs.writeFileSync(file,JSON.stringify(old))
  pull()
  assert.deepEqual(target.quickWindows,{})
})

test('background thresholds use the original session, defer questions and never double compact',async()=>{
  const {createPool}=require('./runs.cjs')
  for(const policy of ['custom','ask','native']){
    const pending=new Map(),calls=[]
    const pool=createPool((initial,send)=>{
      let id=initial,writing=false
      const actions={
        async open(arg){id=arg.id;return {chat:{id}}},
        async prompt(){writing=true;pending.set(id,()=>{writing=false;send({type:'done'})})},
        async contextStats(key){assert.equal(key,id);return {contextUsage:{tokens:93,contextWindow:100}}},
        async compress({id}){calls.push(id)}
      }
      return {actions,id:()=>id,busy:()=>writing,describe:()=>({id}),stop(){},compacting:()=>false}
    },{initialId:'a',emit(){},count:()=>0,library:{insights:{policy,enabled:true,threshold:80}}})
    await pool.actions.prompt({owner:'a'})
    await pool.actions.open({id:'b'})
    pending.get('a')()
    const result=await pool.actions.open({id:'a'})
    assert.equal(result.checkThreshold,policy==='ask')
    assert.deepEqual(calls,policy==='custom'?['a']:[])
    assert.equal((await pool.actions.open({id:'a'})).checkThreshold,false)
    pool.stop()
  }
})

test('compare keeps the current session and retries only failed empty output, never an abort',async()=>{
  const {createPool}=require('./runs.cjs')
  for(const [event,partial,retried] of [[{failed:true},false,true],[{failed:true},true,false],[{aborted:true},false,false]]){
    const submitted=[]
    let serial=0
    const pool=createPool((initial,send)=>{
      let model,busy=false
      const id=initial||String(++serial)
      return {id:()=>id,describe:()=>({id}),busy:()=>busy,stop(){},mode:()=>0,
        actions:{
          async open(){},async model(m){model=m.id},
          async prompt(){
            submitted.push(model);busy=true
            queueMicrotask(()=>{
              if(partial&&model==='A'){
                send({type:'text',delta:'interrupted'})
                send({type:'run-phase',phase:'auto_retry_start',attempt:1})
              }
              if(partial||model!=='A')send({type:'text',delta:'response'})
              busy=false
              send({type:'done',...(model==='A'?event:{})})
            })
          }
        }}
    },{library:{},initialId:'source',ledger:{read:()=>[]},save(){},emit(){},count:()=>0})
    const results=await pool.actions.compare({id:'source',models:[{id:'A'},{id:'B'}],message:'example',fallback:{id:'spare'}})
    if(partial)assert.equal(results[0].text,'response')
    assert.equal(!!results[0].retried,retried)
    assert.equal(submitted.length,retried?3:2)
    assert.ok(pool.foreground('source'))
    pool.stop()
  }
})

test('two isolated profiles recover a failed pull without sharing private values',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-sync-profiles-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const a={attachmentMB:22,concurrency:3,apiKey:'private-a'}
  const b={attachmentMB:9,concurrency:2,apiKey:'private-b',insights:{}}
  const write=()=>exchange(dir,{op:'push',ui:{theme:'dark'}},a,()=>{})
  const read=save=>exchange(dir,{op:'pull'},b,save)
  const {file}=write()
  assert.throws(()=>read(()=>{throw Error('disk busy')}),/disk busy/)
  assert.deepEqual(b,{attachmentMB:9,concurrency:2,apiKey:'private-b',insights:{}})
  fs.writeFileSync(file,'{')
  assert.throws(()=>read(()=>{}))
  assert.equal(b.attachmentMB,9)
  write()
  assert.equal(read(()=>{}).ui.theme,'dark')
  assert.equal(b.attachmentMB,22)
  assert.equal(b.apiKey,'private-b')
})

test('模式记忆仅在同模式可见，撤销需匹配来源会话与保存正文',async()=>{
  let c={id:'a',mode:1,folder:'project'}
  const api=studio({library:{},save(){},owner:()=>c,test:true,root:'default'})
  const run=(op,args={})=>api.memory({id:c.id,op,...args})
  const key=await run('add',{scope:'mode:1',source:'u1',title:'偏好',body:'保留单位'})
  assert.equal((await run('receipts'))[0].source,'u1')
  c={...c,mode:2}
  assert.equal((await run('get')).items.length,0)
  await assert.rejects(run('add',{scope:'mode:1',title:'越界',body:'不能保存'}))
  c={...c,mode:1,id:'b'}
  assert.equal((await run('get')).items.length,1)
  assert.deepEqual(await run('receipts'),[])
  await assert.rejects(run('undo',{key,body:'保留单位'}))
  c.id='a'
  await assert.rejects(run('undo',{key,body:'过时内容'}))
  await run('undo',{key,body:'保留单位'})
  assert.deepEqual(await run('receipts'),[])
})

test('记忆匹配排除其他模式、禁用项、旧版手动项和文档',()=>{
  const {recall}=require('./memory.cjs')
  const t={scope:'mode:1',body:'翻译时保留专业术语',title:'翻译',on:true,recall:'smart'}
  const notes=[t,{...t,recall:'always',scope:'global',body:'回复简短'},
    {...t,scope:'mode:2',body:'翻译代码'},{...t,doc:true,body:'翻译文档'},
    {...t,on:false,body:'翻译其他'},{...t,recall:undefined,body:'翻译旧版'}]
  const read=q=>recall({notes},{mode:1,folder:'a'},'root',q)
  assert.match(read('翻译'),/翻译时保留专业术语/)
  assert.doesNotMatch(read('翻译'),/翻译代码|翻译文档|翻译其他|翻译旧版/)
  assert.doesNotMatch(read('天气'),/翻译/)
  assert.match(read('天气'),/回复简短/)
})

test('记忆修改、移入回收站、恢复和永久删除保留边界',async()=>{
  const library={},c={id:'foo',mode:2,folder:'example'}
  const api=studio({library,save(){},owner:()=>c,test:true,root:'default'})
  const run=(op,args={})=>api.memory({id:c.id,op,...args})
  const key=await run('add',{scope:'mode:2',title:'格式',body:'回答分条'})
  await run('edit',{key,title:'格式',body:'回答简明'})
  assert.equal((await run('history',{key}))[0].body,'回答分条')
  await run('remove',{key})
  assert.equal((await run('get')).trash.length,1)
  assert.equal(require('./memory.cjs').recall(library,c,'default','回答'),'')
  await run('restore',{key})
  assert.equal((await run('history',{key}))[0].body,'回答分条')
  await run('remove',{key})
  await run('purge',{key})
  assert.deepEqual(library.notes,[])
})

test('从设置跨模式修改联网配置，隔离会话助手、工具授权与远程操作',async()=>{
  let c={id:'a',mode:0,assistantId:'writer'}
  const registered={skills:[{body:'private'}],mcp:[{secret:'private'}],auto:true,read:false,search:''}
  const library={resources:{'mode:2':registered}}
  const api=studio({library,owner:()=>c,save(){},test:true})
  const config=(webMode,op='get',value)=>api.resources({id:'a',key:'web',webMode,op,value})
  const url='https://code.example.invalid/search'
  assert.deepEqual(await config(2),{search:'',read:false})
  assert.deepEqual(await config(2,'search',url),{search:url,read:false})
  await config(2,'read',true)
  assert.deepEqual(library.resources['mode:2'],{...registered,search:url,read:true})
  assert.deepEqual(await config(0),{search:'',read:false})
  assert.deepEqual(await config(1),{search:'',read:false})
  assert.equal(library.resources['assistant:writer'],undefined)
  await assert.rejects(config(2,'search','http://example.invalid'))
  for(const op of ['tools','auto','remove','web','query','slashCatalog'])await assert.rejects(config(2,op),/范围无效/)
  await assert.rejects(config('2'),/范围无效/)
  await assert.rejects(api.resources({id:'a',key:'mcp',webMode:2,op:'get'}),/范围无效/)
  c={id:'b',mode:2}
  await assert.rejects(config(2,'search',''),/重新打开/)
  const live=await api.resources({id:'b',op:'get'})
  assert.equal(live.search,url)
  assert.equal(live.read,true)
  await api.resources({id:'b',key:'web',op:'read',webMode:0,value:true})
  assert.equal(library.resources['assistant:default'].read,true)
})
