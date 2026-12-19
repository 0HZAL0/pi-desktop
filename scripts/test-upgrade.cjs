// Migrate only a fresh, synthetic v1.6 profile with its original provider and session writers.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {app,safeStorage}=require('electron'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process')
if(!process.argv.includes('--smoke'))throw Error('Requires --smoke')
const smoke=require('../desktop/smoke.cjs'),setup=smoke.setup
const original=app.setPath.bind(app),root=path.resolve(__dirname,'..')
const id=randomUUID(),user='Alex'
let legacy
app.setPath=(key,dir)=>{
  original(key,dir)
  if(key!=='userData')return
  assert.match(path.basename(dir),/^pi-test-/)
  legacy=path.join(dir,'legacy')
  fs.mkdirSync(legacy)
  for(const name of ['providers.cjs','backup-chats.cjs','projects.cjs']){
    const raw=execFileSync('git',['show','90e8cb3:desktop/'+name],{windowsHide:true})
    fs.writeFileSync(path.join(legacy,name),raw)
  }
  const library={displayName:user,attachmentMB:28,folders:[root],chats:[{id,title:'历史对话',mode:0,assistantId:'',folder:root}],trash:[],lastWorkspace:{mode:0,folder:root}}
  require(path.join(legacy,'projects.cjs')).initProjects(library,root)
  fs.writeFileSync(path.join(dir,'library.json'),JSON.stringify(library))
  const folder=path.join(dir,'sessions',id)
  fs.mkdirSync(folder,{recursive:true})
  const entries=[{type:'session',version:3,timestamp:new Date().toISOString()}]
  for(let i=0;i<300;i++){
    const timestamp=Date.now()-1000000+i
    const message={role:i%2?'assistant':'user',content:[{type:'text',text:'历史消息 '+i}],timestamp}
    if(i%2)Object.assign(message,{api:'openai-completions',provider:'fixture',model:'fixture',usage:{input:2,output:2,cacheWrite:0,cacheRead:0,totalTokens:4},stopReason:'stop'})
    entries.push({type:'message',id:String(i+1),parentId:i?String(i):null,timestamp:new Date(timestamp).toISOString(),message})
  }
  const history=require(path.join(legacy,'backup-chats.cjs')).writeSession(entries,root)
  fs.writeFileSync(path.join(folder,'legacy.jsonl'),history)
}
smoke.setup=async dir=>{
  await setup(dir)
  const api=require(path.join(legacy,'providers.cjs')).createProviders(dir,safeStorage,()=>{throw Error('No network')})
  for(const protocol of ['gpt','claude','gemini'])await api.save({protocol,enabled:false,name:protocol,url:'https://example.org',key:'demo-only',models:[{id:'synthetic',supportedLevels:['off']}]})
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const sleep=n=>new Promise(r=>setTimeout(r,n))
  try{
    for(let i=0;i<300&&!await js('typeof ready!=="undefined"&&ready');i++)await sleep(60)
    assert.equal(await js('info.attachmentLimit.mb'),28)
    assert.equal(await js("call('providers').then(s=>s.items.length)"),3)
    assert.ok(!await js("call('providers').then(s=>JSON.stringify(s.items).includes('demo-only'))"))
    await js("openChat('"+id+"')")
    assert.equal(await js("document.querySelectorAll('.answer').length"),150)
    for(let i=0;i<2;i++)assert.equal(await js("call('statistics').then(r=>r.rows.length)"),150)
    win.setSize(760,550)
    await sleep(300)
    for(const dark of [false,true]){
      await js('theme('+dark+');void 0')
      for(const tab of ['memory','models','tasks','mcp','sync']){
        await js("studio.open('"+tab+"');void 0")
        await sleep(330)
        const overflow=await js("Array.from(document.querySelectorAll('.studio[open],.studio-body,.studio-item,.studio-row,.studio .segments')).filter(n=>n.offsetWidth&&n.scrollWidth>n.clientWidth+2).map(n=>n.className)")
        assert.deepEqual(overflow,[],tab+' overflow '+overflow)
        await js("$('.studio').close()");await sleep(220)
      }
    }
    console.log('PASS v1.6, 3 provider types, 300 messages, 150 unique rows, 760x550 dual themes')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
