const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {destination}=require('./save-file.cjs')
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-export-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return path.join(dir,'自定义 文件名.pichat')
}
test('保存到指定位置，取消生成不会覆盖已有备份或留下临时文件',async t=>{
  const file=fixture(t)
  await destination(file)(Buffer.from('first'))
  await assert.rejects(destination(file)('second',async()=>{throw Error('已取消')}),/已取消/)
  assert.equal(fs.readFileSync(file,'utf8'),'first')
  await destination(file)('second')
  assert.equal(fs.readFileSync(file,'utf8'),'second')
  assert.deepEqual(fs.readdirSync(path.dirname(file)),[path.basename(file)])
})
test('用户选定路径后若文件被新建、移除或改写，停止覆盖',async t=>{
  const file=fixture(t)
  const create=destination(file)
  fs.writeFileSync(file,'external')
  await assert.rejects(create('first'),/已改变/)
  const update=destination(file)
  fs.writeFileSync(file,'external changes')
  await assert.rejects(update('overwrite'),/已改变/)
  assert.equal(fs.readFileSync(file,'utf8'),'external changes')
  const missing=destination(file)
  fs.unlinkSync(file)
  await assert.rejects(missing('second'),/已改变/)
  assert.deepEqual(fs.readdirSync(path.dirname(file)),[])
})
test('导出拒绝目录和已有文件的硬链接',t=>{
  const file=fixture(t)
  assert.throws(()=>destination(path.dirname(file)),/普通文件/)
  fs.writeFileSync(file,'unchanged')
  fs.linkSync(file,file+'.link')
  assert.throws(()=>destination(file+'.link'),/普通文件/)
  assert.equal(fs.readFileSync(file,'utf8'),'unchanged')
})

async function race(t,file,alias){
  const values=['first','second']
  const writes=[destination(file),destination(alias)]
  // Release both staged writes together and defer the actual filesystem rename.
  let arrivals=0,release
  const gate=new Promise(resolve=>{release=resolve})
  const staged=()=>{if(++arrivals===2)release();return gate}
  const rename=fs.promises.rename
  t.mock.method(fs.promises,'rename',async(...args)=>{
    await new Promise(resolve=>setImmediate(resolve))
    return rename(...args)
  })
  const results=await Promise.allSettled(writes.map((write,i)=>write(values[i],staged)))
  const winner=results.findIndex(r=>r.status==='fulfilled')
  assert.notEqual(winner,-1)
  assert.match(results[1-winner].reason?.message||'',/已改变/)
  assert.equal(fs.readFileSync(file,'utf8'),values[winner])
  assert.equal(fs.readdirSync(path.dirname(file)).length,1)
  await destination(file)('later')
  assert.equal(fs.readFileSync(file,'utf8'),'later')
}
test('两个窗口同时覆盖同一版本，只有先提交的内容能保留',async t=>{
  const file=fixture(t)
  fs.writeFileSync(file,'old')
  await race(t,file,process.platform==='win32'?file.replace('.pichat','.PICHAT'):file)
})
function shortNameFixture(t){
  const dir=path.dirname(fixture(t)),file=path.join(dir,'a long export file name.txt')
  fs.writeFileSync(file,'old')
  const shortPath=require('koffi').load('kernel32.dll').func('uint32_t __stdcall GetShortPathNameW(str16, void*, uint32_t)')
  const buf=Buffer.alloc(65536),size=shortPath(file,buf,buf.length/2)
  assert.ok(size>0&&size<buf.length/2)
  const alias=path.join(dir,path.basename(buf.toString('utf16le',0,size*2)))
  if(alias.toLowerCase()===file.toLowerCase()){
    t.skip('临时目录所在卷未启用 8.3 短文件名')
    return
  }
  assert.equal(fs.realpathSync.native(alias),fs.realpathSync.native(file))
  return {file,alias}
}
test('Windows 长文件名和 8.3 短文件名同时导出时只能成功一次',{skip:process.platform!=='win32'},async t=>{
  const paths=shortNameFixture(t)
  if(paths)await race(t,paths.file,paths.alias)
})
test('Windows 选择 8.3 别名覆盖时保留原长文件名',{skip:process.platform!=='win32'},async t=>{
  const paths=shortNameFixture(t)
  if(!paths)return
  await destination(paths.alias)('new')
  assert.deepEqual(fs.readdirSync(path.dirname(paths.file)),[path.basename(paths.file)])
  assert.equal(fs.readFileSync(paths.file,'utf8'),'new')
})
test('提交失败释放目标锁，不影响同名文件重试',async t=>{
  const file=fixture(t)
  fs.writeFileSync(file,'original')
  const mock=t.mock.method(fs.promises,'rename',async()=>{throw Error('磁盘不可用')})
  await assert.rejects(destination(file)('failed'),/磁盘不可用/)
  mock.mock.restore()
  assert.equal(fs.readFileSync(file,'utf8'),'original')
  await destination(file)('retry')
  assert.equal(fs.readFileSync(file,'utf8'),'retry')
  assert.equal(fs.readdirSync(path.dirname(file)).length,1)
})
test('保存前父目录被同名目录替换或离线，拒绝创建文件或临时文件',async t=>{
  const dir=path.dirname(fixture(t)),selected=path.join(dir,'目标'),old=path.join(dir,'原目录')
  fs.mkdirSync(selected)
  const save=destination(path.join(selected,'新文件.txt'))
  fs.renameSync(selected,old)
  await assert.rejects(save('first'),/目录.*已改变/)
  fs.mkdirSync(selected)
  await assert.rejects(save('second'),/目录.*已改变/)
  assert.deepEqual(fs.readdirSync(old),[])
  assert.deepEqual(fs.readdirSync(selected),[])
})
test('临时文件写入后目录链接改指，拒绝提交且不删除新目录里的同名文件',async t=>{
  const dir=path.dirname(fixture(t)),a=path.join(dir,'a'),b=path.join(dir,'b'),alias=path.join(dir,'alias')
  fs.mkdirSync(a);fs.mkdirSync(b)
  fs.symlinkSync(a,alias,'junction')
  const save=destination(path.join(alias,'data.txt'))
  let other
  await assert.rejects(save('private',()=>{
    const [temp]=fs.readdirSync(a)
    other=path.join(b,temp)
    fs.writeFileSync(other,'unrelated')
    fs.unlinkSync(alias)
    fs.symlinkSync(b,alias,'junction')
  }),/目录.*已改变/)
  assert.deepEqual(fs.readdirSync(a),[])
  assert.deepEqual(fs.readdirSync(b),[path.basename(other)])
  assert.equal(fs.readFileSync(other,'utf8'),'unrelated')
})
test('同一目录的其他文件变化不影响当前保存',async t=>{
  const file=fixture(t),save=destination(file)
  fs.writeFileSync(file+'.other','another')
  await save('ok')
  assert.equal(fs.readFileSync(file,'utf8'),'ok')
})

test('仅允许新文件的导出拒绝已有文件和保存途中出现的新文件',async t=>{
  const file=fixture(t)
  const save=destination(file,{exclusive:true})
  await assert.rejects(save('new',()=>fs.writeFileSync(file,'other')),/已改变/)
  assert.throws(()=>destination(file,{exclusive:true}),{code:'EEXIST'})
  assert.equal(fs.readFileSync(file,'utf8'),'other')
})
test('替换临时文件时阻止提交且不清理无关文件',async t=>{
  const file=fixture(t),dir=path.dirname(file)
  let temp
  await assert.rejects(destination(file)('secret',()=>{
    temp=path.join(dir,fs.readdirSync(dir)[0])
    fs.renameSync(temp,temp+'.moved')
    fs.writeFileSync(temp,'other')
  }),/已改变/)
  assert.equal(fs.existsSync(file),false)
  assert.equal(fs.readFileSync(temp,'utf8'),'other')
})
test('Windows 写入期间锁定实际父目录，结束后立即释放',{skip:process.platform!=='win32'},async t=>{
  const dir=path.dirname(fixture(t)),sub=path.join(dir,'sub'),other=path.join(dir,'other')
  fs.mkdirSync(sub)
  const file=path.join(sub,'data.txt')
  await destination(file)('ok',()=>assert.throws(()=>fs.renameSync(sub,other),/EPERM|EBUSY|EACCES/))
  fs.renameSync(sub,other)
  assert.equal(fs.readFileSync(path.join(other,'data.txt'),'utf8'),'ok')
})
