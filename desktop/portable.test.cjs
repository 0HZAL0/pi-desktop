const test=require('node:test'),assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const {randomUUID}=require('node:crypto')
const {layout,relocate,restorePaths}=require('./portable/paths.cjs')
const {unlock,replace}=require('./portable/vault.cjs')
const {createUpdater}=require('./updater.cjs')
const {initProjects}=require('./projects.cjs')
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-usb-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  const paths=layout(path.join(dir,'first'))
  const library={chats:[],trash:[],folders:[paths.root]}
  initProjects(library,paths.root)
  const save=()=>replace(path.join(paths.profile,'library.json'),JSON.stringify(library))
  relocate(library,paths,save)
  const folder=path.join(paths.root,'项目 A')
  fs.mkdirSync(folder)
  const chat={id:randomUUID(),folder,mode:2,title:'hello'}
  const g=library.projectsByMode[2]
  g.folders.push(folder)
  g.projectMeta[folder]={title:'Test'}
  g.lastFolder=folder
  library.chats.push(chat)
  library.lastWorkspace={folder,mode:2}
  const relative=path.join('sessions',chat.id,'a.jsonl')
  fs.mkdirSync(path.dirname(path.join(paths.profile,relative)),{recursive:true})
  const header={type:'session',version:3,id:randomUUID(),timestamp:new Date().toISOString(),cwd:folder,parentSession:path.join(paths.profile,'sessions',randomUUID(),'parent.jsonl')}
  const body=JSON.stringify({type:'message',id:'111',parentId:null,message:{role:'user',content:folder}})
  fs.writeFileSync(path.join(paths.profile,relative),JSON.stringify(header)+'\n'+body+'\n')
  return {paths,library,save,chat,relative,header,body,move(){
    save()
    const next=path.join(dir,'新 路径')
    fs.renameSync(paths.base,next)
    const now=layout(next)
    return {...now,save:()=>replace(path.join(now.profile,'library.json'),JSON.stringify(library))}
  }}
}
test('password rotation, authenticated encryption, corrupt key and wrong password never reset a vault',async t=>{
  const {paths}=fixture(t)
  const file=path.join(paths.data,'portable.key')
  const vault=await unlock(file,'fixture-pass',true)
  assert.equal(await vault.isAsyncEncryptionAvailable(),true)
  const secret=await vault.encryptStringAsync('secret-data')
  assert.ok(!secret.includes('secret-data'))
  await assert.rejects(vault.change('wrong-key','other-key'))
  await vault.change('fixture-pass','second-pass')
  vault.close()
  assert.throws(()=>vault.decryptString(secret))
  await assert.rejects(unlock(file,'fixture-pass'))
  const next=await unlock(file,'second-pass')
  assert.equal((await next.decryptStringAsync(secret)).result,'secret-data')
  secret[15]^=1
  assert.throws(()=>next.decryptString(secret))
  fs.writeFileSync(file,'truncated')
  await assert.rejects(unlock(file,'second-pass'))
  assert.equal(fs.readFileSync(file,'utf8'),'truncated')
})
test('portable passwords accept 4–6 digits or a long password and preserve encrypted data across changes',async t=>{
  const file=path.join(fixture(t).paths.data,'portable.key')
  for(const invalid of [1234,'','123','1234567','123a','1234a','12345a',' 123','1234 ','１２３４','a'.repeat(513)]){
    await assert.rejects(unlock(file,invalid,true),/4～6 位数字/)
    assert.equal(fs.existsSync(file),false)
  }
  const vault=await unlock(file,'0012',true)
  const secret=vault.encryptString('saved-token')
  const original=fs.readFileSync(file)
  await assert.rejects(vault.change('0012','abcd'),/4～6 位数字/)
  await assert.rejects(vault.change('0013','1234'),/不正确/)
  assert.deepEqual(fs.readFileSync(file),original)
  await vault.change('0012','longpass')
  vault.close()
  await assert.rejects(unlock(file,'0012'),/不正确/)
  const long=await unlock(file,'longpass')
  assert.equal(long.decryptString(secret),'saved-token')
  await long.change('longpass','00007')
  long.close()
  await assert.rejects(unlock(file,'longpass'),/不正确/)
  const five=await unlock(file,'00007')
  await assert.rejects(unlock(file,'0007'),/不正确/)
  await five.change('00007','000007')
  five.close()
  await assert.rejects(unlock(file,'00007'),/不正确/)
  const reopened=await unlock(file,'000007')
  assert.equal(reopened.decryptString(secret),'saved-token')
  reopened.close()
})
test('relocate active, archived, trash and external projects without changing message bytes or IDs',t=>{
  const {library:l,chat,paths,move,relative,header,body}=fixture(t)
  l.notes=[{scope:'project:2:'+chat.folder,body:'remember'},{scope:'global',body:'global'}]
  chat.archivedAt=1
  const external=path.join(paths.base,'other')
  l.projectsByMode[1].folders.push(external)
  l.trash.push({kind:'project',mode:2,folder:external,chats:[{...chat,id:randomUUID(),folder:external}]})
  l.permissions={test:'full'}
  l.workflows=[{enabled:true}]
  const now=move()
  l.documentSources=[{auto:true,path:'old-host'}]
  relocate(l,now,now.save)
  assert.equal(l.documentSources,undefined)
  assert.equal(chat.folder,path.join(now.root,'项目 A'))
  assert.equal(l.projectsByMode[2].projectMeta[chat.folder].title,'Test')
  assert.equal(l.lastWorkspace.folder,chat.folder)
  assert.equal(l.notes[0].scope,'project:2:'+chat.folder)
  assert.equal(l.notes[1].scope,'global')
  assert.equal(l.projectsByMode[2].lastFolder,chat.folder)
  assert.equal(l.trash[0].projectMeta.unlinked,external)
  assert.equal(l.trash[0].folder,l.trash[0].chats[0].folder)
  assert.equal(l.projectsByMode[1].projectMeta[l.projectsByMode[1].folders[1]].unlinked,external)
  assert.deepEqual(l.permissions,{})
  assert.equal(l.workflows[0].enabled,false)
  const file=path.join(now.profile,relative)
  const [top,b]=fs.readFileSync(file,'utf8').split('\n')
  assert.equal(body,b)
  assert.deepEqual(JSON.parse(top),{...header,cwd:chat.folder,parentSession:path.join(now.profile,path.relative(paths.profile,header.parentSession))})
  assert.equal(require('./backup-chats.cjs').sessionFile(now.profile,chat),file)
  relocate(l,now,()=>assert.fail('unexpected second migration'))
})
test('interrupted index commit rolls sessions back before retry',t=>{
  const {library,move,relative,header}=fixture(t)
  const now=move(),index=path.join(now.profile,'library.json')
  const file=path.join(now.profile,relative)
  assert.throws(()=>relocate(library,now,()=>{throw Error('disk full')}),/disk full/)
  assert.equal(JSON.parse(fs.readFileSync(file+'.usb-original','utf8').split('\n')[0]).cwd,header.cwd)
  const prior=JSON.parse(fs.readFileSync(index,'utf8'))
  relocate(prior,now,()=>replace(index,JSON.stringify(prior)))
  assert.ok(!fs.existsSync(file+'.usb-original'))
  assert.equal(JSON.parse(fs.readFileSync(file,'utf8').split('\n')[0]).cwd,prior.chats[0].folder)
})
test('same root and changed computer still detach external folders, including recovery points',t=>{
  const {library,paths,save,chat}=fixture(t)
  const ext=path.join(paths.base,'external')
  library.projectsByMode[2].folders.push(ext)
  const point={portable:library.portable,root:paths.root,projects:[{folder:ext},{folder:chat.folder}],chats:[{folder:ext}],trash:[]}
  const other={...paths,host:'other'}
  relocate(library,other,save)
  restorePaths(point,other)
  assert.equal(point.projects[0].meta.unlinked,ext)
  assert.equal(point.chats[0].folder,library.projectsByMode[2].folders.at(-1))
  assert.equal(point.projects[1].folder,chat.folder)
})
test('junctions cannot redirect the profile or a workspace subdirectory',t=>{
  const {paths}=fixture(t)
  const alias=path.join(paths.root,'link')
  fs.symlinkSync(paths.data,alias,'junction')
  assert.throws(()=>paths.check(path.join(alias,'anything')),/链接/)
  const fresh=path.join(paths.base,'sibling')
  fs.mkdirSync(fresh)
  fs.symlinkSync(paths.data,path.join(fresh,'Data'),'junction')
  assert.throws(()=>layout(fresh),/链接/)
})
test('usage ledger and encrypted checkpoints keep project identity on move',async t=>{
  const {paths,library,chat,move}=fixture(t)
  const vault=await unlock(path.join(paths.data,'portable.key'),'fixture-123',true)
  const edits=p=>require('./changes.cjs').changes({data:p.profile,library,save(){},send(){},storage:vault,identity:p.identity})
  const usage=p=>require('./usage.cjs').openUsage(p.profile,library,p.root,{list:()=>[]},p.identity)
  const ledger=usage(paths)
  ledger.record(chat,{timestamp:Date.now(),role:'assistant',provider:'test',model:'test'})
  ledger.close()
  const before=edits(paths)
  before.setPolicy(chat,'edit')
  before.begin(chat)
  await before.authorize(chat,{id:'one',name:'write',input:{path:'note.txt'}})
  fs.writeFileSync(path.join(chat.folder,'note.txt'),'first')
  before.finish('one');before.end()
  const now=move()
  relocate(library,now,now.save)
  const after=edits(now)
  assert.equal(after.policy(chat),'ask')
  const [item]=after.list(chat)
  after.revert(chat,item.id,0)
  assert.ok(!fs.existsSync(path.join(chat.folder,'note.txt')))
  const moved=usage(now)
  try{assert.equal(moved.read()[0].project,'Test')}finally{moved.close()}
})
test('portable updater ignores installers even with imported auto-update preferences',async()=>{
  const asset={name:'Pi-Desktop-Setup-x64.exe',state:'uploaded',size:1,digest:'sha256:'+'0'.repeat(64)}
  let calls=0
  const updater=createUpdater({version:'2.0.0',portable:true,preferences:{autoUpdate:true},notify(){},save(){},
    fetch:async()=>{calls++;return Response.json({tag_name:'v2.1.0',assets:[asset]})},install:()=>assert.fail()})
  await updater.check(true)
  assert.match(updater.status().error,/ZIP/)
  asset.name='Pi-Desktop-Portable-x64.zip'
  await updater.check(true)
  await updater.download()
  assert.equal(updater.status().phase,'available')
  assert.equal(updater.status().installed,false)
  assert.equal(calls,2)
})

test('installation-style config and chat imports re-encrypt credentials and restore history after relocation',async t=>{
  const src=fixture(t),dest=fixture(t)
  const create=(library,paths,storage,portable,save)=>{
    const data=paths.profile,root=paths.root
    const providers=require('./providers.cjs').createProviders(data,storage)
    const b=require('./backups.cjs').createBackups({library,data,root,storage,providers,save,version:'2.0.0',
      toneFile:path.join(data,'tone'),catalog:{status:()=>({auto:true,aliases:[]}),importSettings(){}},
      updater:{status:()=>({autoCheck:true,autoUpdate:false,intervalDays:0}),importSettings(){}},
      portable:portable?{restorePaths:p=>restorePaths(p,paths)}:null,
      pick:async(_,kind,name)=>kind==='save'?path.join(data,require('node:crypto').randomUUID()+'-'+name):data,progress(){},changed(){},busy:()=>false})
    const win={isDestroyed:()=>false}
    return {providers,call:(kind,op,args)=>b.handle(win,{...args,kind,op})}
  }
  const source=create(src.library,src.paths,{isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:async value=>Buffer.from(value),decryptStringAsync:async value=>({result:value.toString()})},false,src.save)
  const storage=await unlock(path.join(dest.paths.data,'portable.key'),'destination-password',true)
  const target=create(dest.library,dest.paths,storage,true,dest.save)
  await source.providers.save({name:'Example',protocol:'gpt',url:'https://example.org',key:'backup-demo-key',models:['fixture']})
  const password='transfer-password'
  for(const [kind,opts] of [['config',{format:'piconfig',includeProviders:true,includeKeys:true}],
    ['chat',{format:'pichat',scope:'all',modes:[0,1,2],attachments:true,trash:true,archived:true}]]){
    const output=await source.call(kind,'export',{...opts,password})
    const bytes=fs.readFileSync(output.file)
    assert.ok(!bytes.includes('backup-demo-key'))
    const {token}=await target.call(kind,'preview',{bytes,password})
    await target.call(kind,'apply',{...opts,token,policy:'overwrite'})
  }
  assert.equal((await target.providers.runtime())[0].config.apiKey,'backup-demo-key')
  assert.ok(!fs.readFileSync(path.join(dest.paths.profile,'providers.json')).includes('backup-demo-key'))
  const imported=dest.library.chats.find(c=>c.id===src.chat.id)
  assert.equal(dest.library.projectsByMode[2].projectMeta[imported.folder].unlinked,src.chat.folder)
  const point=(await target.call('chat','list')).points[0].id
  const now=dest.move()
  relocate(dest.library,now,now.save)
  const moved=create(dest.library,now,storage,true,now.save)
  await moved.call('chat','restore',{point})
  assert.equal(dest.library.chats.length,1)
  const chat=dest.library.chats[0]
  assert.equal(chat.folder,path.join(now.root,'项目 A'))
  assert.ok(require('./backup-chats.cjs').sessionFile(now.profile,chat))
})


test('bundled Git paths are scoped to child processes and follow a moved App without losing agent settings',t=>{
  const {tools}=require('./portable/git.cjs')
  const {paths,move}=fixture(t)
  const oldPath=process.env.PATH,oldConfig=process.env.GIT_CONFIG_GLOBAL
  const original=tools(path.join(paths.base,'App'))
  const config=path.join(paths.agent,'settings.json')
  assert.equal(original.available(),false)
  original.configure(paths.agent)
  assert.ok(!fs.existsSync(config))
  for(const item of ['bin/bash.exe','cmd/git.exe','usr/bin/bash.exe','usr/bin/msys-2.0.dll','ucrt64/bin/git.exe']){
    const file=path.join(original.root,item)
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,'fixture')
  }
  fs.writeFileSync(config,JSON.stringify({shellPath:'obsolete',custom:{keep:1}}))
  original.configure(paths.agent)
  assert.equal(JSON.parse(fs.readFileSync(config)).shellPath,original.bash)
  const now=move(),next=tools(path.join(now.base,'App'))
  assert.equal(next.available(),true)
  next.configure(now.agent)
  const updated=path.join(now.agent,'settings.json')
  assert.deepEqual(JSON.parse(fs.readFileSync(updated)),{shellPath:next.bash,custom:{keep:1}})
  const host={HOME:path.join(now.runtime,'home')},env=next.environment(host,'host-bin')
  assert.deepEqual(env.PATH.split(path.delimiter),[path.dirname(next.git),path.dirname(next.bash),'host-bin'])
  assert.equal(env.GIT_CONFIG_GLOBAL,path.join(host.HOME,'.gitconfig'))
  assert.equal(env.GIT_CONFIG_SYSTEM,path.join(next.root,'etc','gitconfig'))
  assert.equal(host.PATH,undefined)
  assert.equal(process.env.PATH,oldPath)
  assert.equal(process.env.GIT_CONFIG_GLOBAL,oldConfig)
  fs.writeFileSync(updated,'{broken')
  assert.throws(()=>next.configure(now.agent))
  assert.equal(fs.readFileSync(updated,'utf8'),'{broken')
})
test('portable build rejects altered Git archives and stays out of installation targets',t=>{
  const {paths}=fixture(t)
  const fake=path.join(paths.base,'untrusted.7z.exe')
  fs.writeFileSync(fake,'wrong contents')
  assert.throws(()=>require('../scripts/portable-git.cjs').verify(fake),/SHA-256/)
  const pkg=require('../package.json')
  assert.equal(pkg.main,'desktop/main.cjs')
  assert.equal(pkg.portable,undefined)
  assert.ok(pkg.build.files.includes('!desktop/portable/**/*'))
  assert.ok(!JSON.stringify(pkg.build.extraResources).includes('Git'))
})


test('ejection waits for durable state, refuses busy instances and recovers from a failed handoff',async()=>{
  const {prepare}=require('./portable/eject.cjs')
  const portable={},events=[]
  const opts={portable,eject:true,busy:()=>false,save:()=>events.push('save'),
    session:{flushStorageData:()=>events.push('data'),cookies:{async flushStore(){events.push('cookies')}}},
    launch:async()=>{events.push('handoff')}}
  for(const state of [{changing:true},{pendingActions:1},{exiting:true}]){
    await assert.rejects(prepare({...opts,portable:state}),/请等待/)
  }
  await assert.rejects(prepare({...opts,busy:()=>true}),/请等待/)
  await assert.rejects(prepare({...opts,save(){throw Error('write failed')}}),/write failed/)
  assert.deepEqual(events,[])
  await assert.rejects(prepare({...opts,launch(){throw Error('no helper')}}),/no helper/)
  assert.equal(portable.exiting,false)
  assert.deepEqual(events.splice(0),['save','data','cookies'])
  await prepare({...opts,eject:false,portable:{}})
  assert.deepEqual(events.splice(0),['save','data','cookies'])
  await prepare(opts)
  assert.deepEqual(events,['save','data','cookies','handoff'])
  assert.equal(portable.exiting,true)
})
test('USB handoff has no drive argument, uses the sibling helper and does not ship in installers',async t=>{
  const {handoff}=require('./portable/eject.cjs')
  const {paths}=fixture(t)
  const exe=path.join(paths.base,'Pi Desktop.exe'),helper=path.join(paths.base,'PiEject.exe')
  await assert.rejects(async()=>handoff(exe),/缺少/)
  fs.writeFileSync(helper,'fixture')
  function start(code){
    return (file,args,options)=>{
      assert.equal(file,helper)
      assert.deepEqual(args,['--pi',String(process.pid)])
      assert.equal(options.cwd,paths.base)
      const child=new (require('node:events').EventEmitter)()
      setImmediate(()=>child.emit('exit',code))
      return child
    }
  }
  await assert.rejects(handoff(exe,start(11)),/未能/)
  await handoff(exe,start(0))
  assert.doesNotMatch(JSON.stringify(require('../package.json').build),/PiEject|一键安全弹出/)
})
test('portable Python paths follow the drive and preserve dependencies without changing the host environment',t=>{
  const {pythonEnvironment}=require('./portable/python.cjs')
  const {paths,move}=fixture(t)
  const keys=['PATH','PYTHONHOME','PYTHONUSERBASE','PIP_CACHE_DIR','PIP_USER','PIP_CONFIG_FILE']
  const host=Object.fromEntries(keys.map(key=>[key,process.env[key]]))
  const clean={PATH:'host-tools',HOME:paths.runtime}
  const app=path.join(paths.base,'App')
  assert.throws(()=>pythonEnvironment(app,paths.data,clean),/Python 不完整/)
  for(const name of ['python.exe','python3.exe','python313.dll','pip.exe','pip3.exe','Lib/site-packages/pip/__main__.py']){
    const file=path.join(app,'Python',name)
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,'fixture')
  }
  const isolated=pythonEnvironment(app,paths.data,clean,randomUUID())
  const first=pythonEnvironment(app,paths.data,clean)
  assert.notEqual(first.PYTHONUSERBASE,isolated.PYTHONUSERBASE)
  assert.equal(isolated.PATH.split(path.delimiter).length,first.PATH.split(path.delimiter).length)
  assert.throws(()=>pythonEnvironment(app,paths.data,clean,'../outside'))
  const relative=path.join('Python313','site-packages','dependency.py')
  fs.writeFileSync(path.join(first.PYTHONUSERBASE,relative),'version = 1\n')
  const now=move(),next=pythonEnvironment(path.join(now.base,'App'),now.data,{PATH:'host-tools'})
  assert.equal(next.PYTHONHOME,path.join(now.base,'App','Python'))
  assert.deepEqual(next.PATH.split(path.delimiter),[next.PYTHONHOME,path.join(now.data,'python','Python313','Scripts'),'host-tools'])
  assert.equal(next.PYTHONUSERBASE,path.join(now.data,'python'))
  assert.equal(next.PIP_CACHE_DIR,path.join(now.data,'python','cache'))
  assert.equal(next.PIP_CONFIG_FILE,'nul')
  assert.equal(next.PIP_USER,'1')
  assert.equal(next.PYTHONUTF8,'1')
  assert.equal(fs.readFileSync(path.join(next.PYTHONUSERBASE,relative),'utf8'),'version = 1\n')
  assert.deepEqual(clean,{PATH:'host-tools',HOME:paths.runtime})
  for(const key of keys)assert.equal(process.env[key],host[key])
})
test('portable Python rejects corrupt archives and dependency folders linked outside Data',t=>{
  const {pythonEnvironment}=require('./portable/python.cjs')
  const {paths}=fixture(t)
  const fake=path.join(paths.base,'bad.nupkg')
  fs.writeFileSync(fake,'not python')
  assert.throws(()=>require('../scripts/portable-python.cjs').verify(fake),/SHA-256/)
  const app=path.join(paths.base,'App')
  for(const name of ['python.exe','python3.exe','python313.dll','pip.exe','pip3.exe','Lib/site-packages/pip/__main__.py']){
    const file=path.join(app,'Python',name)
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,'fixture')
  }
  fs.symlinkSync(paths.root,path.join(paths.data,'python'),'junction')
  assert.throws(()=>pythonEnvironment(app,paths.data,{PATH:''}),/链接/)
  assert.ok(!fs.existsSync(path.join(paths.root,'Python313')))
})
