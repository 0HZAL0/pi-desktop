const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const sourceShortcut=require('./source-shortcut.cjs')

test('源码版使用独立入口，修复项目启动图标且保留无关快捷方式',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-shortcut-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const local=path.join(dir,'Pi Desktop.lnk')
  const target=path.join(dir,'electron.exe'),args='"'+dir+'"',icon=path.join(dir,'icon.ico')
  const links=new Map([[local,{target,args}]])
  fs.writeFileSync(local,'')
  const writes=[]
  const shell={
    readShortcutLink:file=>links.get(file),
    writeShortcutLink(file,operation,details){
      writes.push(operation)
      fs.writeFileSync(file,'')
      links.set(file,details)
      return true
    }
  }
  const run=()=>sourceShortcut(shell,dir,dir,target,icon,'source','toast')
  run()
  run()
  assert.deepEqual(writes,['create','update'])
  assert.equal(links.size,2)
  for(const details of links.values())assert.deepEqual(details,{
    target,args,cwd:dir,icon,iconIndex:0,appUserModelId:'source',toastActivatorClsid:'toast'
  })
  for(const file of links.keys())links.set(file,{target:'other.exe',appUserModelId:'other'})
  run()
  assert.equal(writes.length,2)
})
