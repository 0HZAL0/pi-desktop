const test=require('node:test')
const assert=require('node:assert/strict')
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os')
const {once}=require('node:events')
const {createMarket}=require('./plugin-market.cjs')
const {checkedFiles,pack,hash,parseCatalog}=require('./plugin-format.cjs')
const source=require('./plugin-source.cjs')
const id='computer-use'
const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519')
function sign(items,published=Date.now(),expires=published+60000){
  const payload=JSON.stringify({items,published,expires})
  return {payload,signature:crypto.sign(null,Buffer.from(payload),privateKey).toString('base64')}
}
async function build(version='1.0.0',name=id,invalid=false){
  const info={id:name,api:1,arch:'x64',version}
  const worker="process.on('message',()=>process.send({type:'hello',info:"+
    JSON.stringify(invalid?{}:info)+"}))"
  const {bytes,indexHash}=await pack([['worker.mjs',Buffer.from(worker)],['lib/test',Buffer.from(version)]])
  const item={...info,name,publisher:'test',description:'单元测试',changes:'版本变化',minApp:'2.0.0',maxApp:'2.9.9',
    size:bytes.length,indexHash,sha256:hash(bytes),file:name+'-'+version+'-x64.piplug',
    permissions:version==='1.0.0'?['观察']:['观察','填写']}
  return {item,bytes}
}
function setup(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pi-market-test-'))
  // Windows may still be releasing a crashed worker's directory handle.
  t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:100}))
  const local=path.join(root,'feed')
  fs.mkdirSync(local)
  const events=[]
  const config={root,source:{local,keys:[publicKey]},version:'2.0.5',arch:'x64',approve:async()=>true,notify:e=>events.push(e)}
  const put=(...packages)=>{
    for(const {item,bytes} of packages)fs.writeFileSync(path.join(local,item.file),bytes)
    fs.writeFileSync(path.join(local,'market.json'),JSON.stringify(sign(packages.map(p=>p.item))))
  }
  const start=opts=>createMarket({...config,...opts})
  return {root,local,put,start,events}
}
test('本机分别打包 CU 和 FreeFall 时保留另一项与旧公钥，拒绝替损坏的文件续签',async t=>{
  const {local}=setup(t)
  const develop=require('../scripts/plugin-development.cjs')
  const cu=await build(),ff=await build('1.0.0','freefall')
  develop(local,ff)
  const original=fs.readFileSync(path.join(local,'dev-key.pem'),'utf8')
  develop(local,cu)
  develop(local,ff)
  const catalog=path.join(local,'market.json')
  const bytes=fs.readFileSync(catalog)
  const {items}=parseCatalog(JSON.parse(bytes),fs.readFileSync(path.join(local,'dev-key.pem')))
  assert.deepEqual(items.map(i=>i.id),[id,'freefall'])
  assert.equal(fs.readFileSync(path.join(local,'dev-key-'+hash(Buffer.from(original)).slice(0,16)+'.pem'),'utf8'),original)
  fs.appendFileSync(path.join(local,cu.item.file),'x')
  assert.throws(()=>develop(local,ff),/摘要/)
  assert.deepEqual(fs.readFileSync(catalog),bytes)
})

const row=m=>m.snapshot().items.find(p=>p.id===id)
const install=async m=>{
  assert.equal((await m.refresh()).error,undefined)
  await m.act(id,'install')
  await assert.rejects(m.open(id))
  await m.act(id,'enable')
  assert.equal(m.enabled(id),true)
}
test('M01 离线重启能停用和卸载，过期和不兼容版本禁止安装',async t=>{
  const {put,local,start,root}=setup(t)
  const first=await build()
  put(first)
  for(const opts of [{arch:'arm64'},{version:'3.0.0'},{version:'1.9.9'}]){
    const m=start(opts)
    await m.refresh()
    assert.equal(row(m).canInstall,false)
    await assert.rejects(m.act(id,'install'))
  }
  const m=start()
  await install(m)
  const old=JSON.stringify(sign([first.item],Date.now()-3000,Date.now()-100))
  fs.writeFileSync(path.join(root,'plugin-cache','market.json'),old)
  fs.writeFileSync(path.join(local,'market.json'),old)
  const offline=start()
  assert.ok((await offline.refresh()).error)
  assert.equal(row(offline).canInstall,false)
  fs.unlinkSync(path.join(local,'market.json'))
  assert.ok((await offline.refresh()).error)
  assert.ok(await offline.open(id))
  await offline.act(id,'disable')
  await offline.act(id,'uninstall')
  assert.equal(row(offline).installed,false)
})
test('M02 回环下载，限流、合并刷新、取消、并发安装、掉线重试、进度',async t=>{
  const {start,events}=setup(t)
  const p=await build()
  const signed=JSON.stringify(sign([p.item]))
  let mode='limit',requests=0
  const server=http.createServer((req,res)=>{
    requests++
    if(mode==='limit')return res.writeHead(429).end()
    if(req.url==='/market.json')return res.end(signed)
    if(mode==='break')return res.destroy()
    if(mode==='hang')return res.write(p.bytes.subarray(0,1))
    res.end(p.bytes)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  const m=start({source:{url:'http://127.0.0.1:'+server.address().port+'/',keys:[publicKey],loopback:true}})
  assert.match((await m.refresh()).error,/429/)
  mode='hang'
  await Promise.all([m.refresh(),m.refresh()])
  assert.equal(requests,2)
  const pending=m.act(id,'install')
  await assert.rejects(m.act(id,'install'),/正忙/)
  for(let n=0;n<100&&requests<3;n++)await new Promise(r=>setTimeout(r,10))
  assert.equal(requests,3)
  await m.act(id,'cancel')
  await pending
  assert.equal(row(m).installed,false)
  mode='break'
  await assert.rejects(m.act(id,'install'))
  assert.equal(m.enabled(id),false)
  mode='ready'
  await m.act(id,'install')
  assert.equal(row(m).version,'1.0.0')
  assert.ok(events.some(e=>e.progress?.percent===96))
  assert.equal(m.working(),false)
})
test('M03 签名、索引、入口、清单及路径检查在启动前完成',async t=>{
  const {local,start,put}=setup(t)
  const p=await build()
  const signed=sign([p.item])
  assert.throws(()=>parseCatalog({...signed,payload:signed.payload+' '},publicKey))
  for(const patch of [{id:'../dest'},{file:'..'},{version:'01.2.3'},{size:0},{minApp:'4.0.0'}])
    assert.throws(()=>parseCatalog(sign([{...p.item,...patch}]),publicKey))
  assert.throws(()=>parseCatalog(sign([p.item,p.item]),publicKey))
  const file=name=>({name,size:0,digest:hash('')})
  const entry=file('worker.mjs')
  for(const f of ['../abc','a/../b','file:stream','\\x','/tmp','COM1.txt','foo.','a//b','WORKER.MJS','worker.mjs/sub'])
    assert.throws(()=>checkedFiles([entry,file(f)]))
  assert.throws(()=>checkedFiles([entry,{...file('link'),link:'a'}]))
  assert.throws(()=>checkedFiles([file('no-entry')]))
  assert.throws(()=>checkedFiles([entry,file('x/a'),file('X')]))
  let probes=0
  const m=start({probe:async()=>{probes++}})
  fs.writeFileSync(path.join(local,'market.json'),JSON.stringify({...signed,signature:'bad'}))
  assert.ok((await m.refresh()).error)
  for(const changes of [{size:p.bytes.length-1},{size:p.bytes.length+1},{sha256:hash('bad')},{indexHash:hash('bad')}]){
    put({...p,item:{...p.item,...changes}})
    await m.refresh()
    await assert.rejects(m.act(id,'install'))
    assert.equal(row(m).installed,false)
  }
  assert.equal(probes,0)
  await assert.rejects(m.act('../other','install'))
})
test('M04 更新时固定活动版本，拒绝新权限，错误握手与磁盘异常保留旧版，回退跨重启',async t=>{
  const {put,start,root}=setup(t)
  const first=await build(),second=await build('1.1.0')
  put(first)
  let active=false
  const m=start({active:()=>active})
  await install(m)
  const dir=await m.open(id)
  put(await build('1.1.0',id,true))
  await m.refresh()
  await assert.rejects(m.act(id,'install'),/启动检查失败/)
  assert.equal(await m.open(id),dir)
  put(second)
  await m.refresh()
  await m.act(id,'install',async({item})=>{assert.deepEqual(item.permissions,['观察','填写']);return false})
  assert.equal(row(m).version,'1.0.0')
  const disk=start({probe:async()=>{throw Object.assign(Error('full'),{code:'ENOSPC'})}})
  await assert.rejects(disk.act(id,'install'),/磁盘/)
  assert.equal(await disk.open(id),dir)
  active=true
  await m.act(id,'install')
  assert.equal(row(m).version,'1.1.0')
  for(const op of ['disable','uninstall','rollback'])await assert.rejects(m.act(id,op))
  put(await build('1.2.0'))
  await m.refresh()
  await m.act(id,'install')
  assert.equal(fs.readFileSync(path.join(dir,'lib','test'),'utf8'),'1.0.0')
  active=false
  m.sweep(id)
  assert.equal(fs.existsSync(dir),false)
  await m.act(id,'rollback')
  const reboot=start()
  assert.equal(path.basename(await reboot.open(id)),'1.1.0')
  await reboot.act(id,'install')
  const current=await reboot.open(id)
  fs.writeFileSync(path.join(current,'lib','test'),'changed')
  await assert.rejects(reboot.open(id),/校验/)
  await reboot.act(id,'rollback')
  const dest=path.join(root,'plugins',id)
  const leftover=fs.mkdtempSync(path.join(dest,'.staging-'))
  assert.equal(path.basename(await start().open(id)),'1.1.0')
  assert.equal(fs.existsSync(leftover),false)
})
test('M05 保留与清除插件资料，重装后默认停用，其他插件与个人文件独立',async t=>{
  const {put,start,root}=setup(t)
  put(await build(),await build('1.0.0','example'))
  const cleared=[]
  const m=start({clearSettings:key=>cleared.push(key)})
  await install(m)
  const personal=path.join(root,'library.json')
  fs.writeFileSync(personal,'personal')
  await m.act('example','install')
  await m.act('example','enable')
  const account=path.join(m.dataRoot(id),'setting')
  fs.writeFileSync(account,'sample')
  await m.act(id,'uninstall',async()=>false)
  assert.equal(m.enabled(id),true)
  await m.act(id,'uninstall')
  assert.deepEqual(cleared,[])
  assert.equal(m.enabled(id),false)
  assert.equal(fs.readFileSync(account,'utf8'),'sample')
  await install(m)
  assert.equal(fs.readFileSync(account,'utf8'),'sample')
  await m.act(id,'uninstall',async()=>'clear')
  assert.deepEqual(cleared,[id])
  assert.equal(fs.existsSync(account),false)
  assert.equal(fs.readFileSync(personal,'utf8'),'personal')
  assert.equal(path.basename(await m.open('example')),'1.0.0')
})
test('没有插件目录资料时仍清除主程序权限，写入失败可重新卸载',async t=>{
  const {put,start}=setup(t)
  put(await build())
  let count=0
  const m=start({clearSettings:key=>{
    assert.equal(key,id)
    if(++count===1)throw Error('权限写入失败')
  }})
  await install(m)
  await assert.rejects(m.act(id,'uninstall',async()=>'clear'),/权限写入失败/)
  assert.equal(m.enabled(id),true)
  await m.act(id,'uninstall',async()=>'clear')
  assert.equal(count,2)
  assert.equal(row(m).installed,false)
})
test('正式配置忽略开发密钥，开发模式刷新后可验证新目录',async t=>{
  const {root,start}=setup(t)
  const dev=source(root,true)
  const m=start({source:dev})
  assert.ok((await m.refresh()).error)
  fs.mkdirSync(dev.local,{recursive:true})
  fs.writeFileSync(path.join(dev.local,'dev-key.pem'),publicKey.export({type:'spki',format:'pem'}))
  fs.writeFileSync(path.join(dev.local,'market.json'),JSON.stringify(sign([(await build()).item])))
  assert.equal((await m.refresh()).items.length,1)
  assert.equal(source(root,false).keys.length,0)
  const prod=start({source:source(root,false)})
  assert.equal((await prod.refresh()).items.length,0)
})
test('P01/P03 插件工作进程不继承模型配置，异常退出后关闭自己的子进程',
  {skip:process.platform!=='win32',timeout:15000},async t=>{
  const {root}=setup(t)
  const host=require('./cu/host.cjs')
  const marker=path.join(root,'closed')
  fs.writeFileSync(path.join(root,'worker.mjs'),`
    import {spawn} from 'node:child_process'
    import fs from 'node:fs'
    process.on('message',({type,id})=>{
      if(type==='start'){
        const child=spawn(process.execPath,['-e',"setTimeout(()=>{},10000)"],{windowsHide:true,stdio:'ignore'})
        fs.writeFileSync('closed',String(child.pid))
        if(process.env.PI_CU_TEST_PRIVATE||process.env.CUSTOM_LLM_API_KEY)process.exit(7)
        process.send({type:'ready'})
      }
      if(type==='call')process.exit(3)
    })
  `)
  const prev=process.env.PI_CU_TEST_PRIVATE
  process.env.PI_CU_TEST_PRIVATE='local-marker'
  try{
    const task=await host.startWorker({dir:root,scenario:{editor:true},mode:'observe',
      execPath:process.execPath,signal:AbortSignal.timeout(6000)})
    const pid=Number(fs.readFileSync(marker,'utf8'))
    try{
      assert.ok(pid>0)
      assert.doesNotThrow(()=>process.kill(pid,0))
      await assert.rejects(task.run({target:'editor',action:'observe'}),/异常退出/)
      assert.throws(()=>task.run({target:'editor',action:'observe'}),/异常退出/)
      for(let n=0;n<40;n++){
        try{process.kill(pid,0)}catch{return}
        await new Promise(r=>setTimeout(r,50))
      }
      assert.fail('子进程在插件异常退出后仍在运行')
    }finally{await task.close()}
  }finally{
    if(prev===undefined)delete process.env.PI_CU_TEST_PRIVATE
    else process.env.PI_CU_TEST_PRIVATE=prev
  }
})
test('R01 迁移便携 Data 后相对路径仍可启动，应用超出兼容范围时禁止运行',async t=>{
  const {root,put,start}=setup(t)
  put(await build())
  const data=path.join(root,'Data')
  fs.mkdirSync(data)
  const m=start({root:data})
  await install(m)
  fs.writeFileSync(path.join(m.dataRoot(id),'sample'),'local')
  const dest=path.join(root,'migrated','Data')
  fs.mkdirSync(path.dirname(dest))
  fs.renameSync(data,dest)
  const next=start({root:dest,version:'2.1.0'})
  assert.ok((await next.open(id)).startsWith(dest+path.sep))
  assert.equal(fs.readFileSync(path.join(next.dataRoot(id),'sample'),'utf8'),'local')
  const newer=start({root:dest,version:'3.0.0'})
  await assert.rejects(newer.open(id))
  await newer.act(id,'uninstall')
  assert.equal(row(newer).installed,false)
})

test('插件握手退出后的临时目录占用仅重试重命名一次，不重复启动插件',async t=>{
  const {put,start}=setup(t)
  put(await build())
  const rename=fs.renameSync
  let attempts=0,probes=0
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(path.basename(from).startsWith('.staging-')&&++attempts===1)
      throw Object.assign(Error('busy'),{code:'EBUSY'})
    return rename(from,to)
  })
  const m=start({probe:async()=>{probes++}})
  await install(m)
  assert.equal(probes,1)
  assert.equal(attempts,2)
  await m.open(id)
})

test('locked plugin remains pinned and local catalogs cannot opt into unattended updates',async t=>{
  const {start,put}=setup(t)
  const store=start()
  put(await build());await store.refresh();await store.act(id,'install')
  await assert.rejects(store.act(id,'auto'),/签名来源/)
  await store.act(id,'lock')
  put(await build('1.0.1'));await store.refresh()
  await assert.rejects(store.act(id,'install'),/锁定/)
  assert.equal(start().snapshot().items[0].locked,true)
  await store.act(id,'unlock');await store.act(id,'install')
  assert.equal(store.snapshot().items[0].version,'1.0.1')
})
test('approved signed source updates without extra privileges and stops at a permission or source change',async t=>{
  const {local,start,put}=setup(t)
  const source={url:'https://plugins.example.org/feed/',keys:[publicKey]}
  const request=async url=>new Response(fs.readFileSync(path.join(local,path.basename(url))))
  const store=start({source,request})
  put(await build());await store.refresh();await store.act(id,'install')
  await store.act(id,'auto',async()=>false)
  assert.equal(store.snapshot().items[0].auto,false)
  await store.act(id,'auto')
  const next=await build('1.0.1')
  next.item.permissions=['观察']
  put(next)
  await store.refresh()
  assert.equal(store.snapshot().items[0].version,'1.0.0')
  await store.act(id,'enable')
  const [a,b]=await Promise.all([store.refresh(),store.refresh()])
  assert.deepEqual(a,b)
  assert.equal(a.checking,false)
  assert.equal(store.snapshot().items[0].version,'1.0.1')
  assert.equal(store.snapshot().items[0].previous,'1.0.0')
  assert.equal(store.snapshot().items[0].auto,true)
  assert.equal(start({source:{...source,url:'https://other.example.org/'},request}).snapshot().items[0].auto,false)
  put(await build('1.0.2'));await store.refresh()
  assert.equal(store.snapshot().items[0].version,'1.0.1')
  assert.equal(store.snapshot().items[0].needsReview,true)
  await store.act(id,'install')
  assert.equal(store.snapshot().items[0].auto,false)
  await store.act(id,'rollback')
  assert.equal(store.snapshot().items[0].version,'1.0.1')
})
