import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {manageProfile,openProfile} from './profile.mjs'
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'cu-profile-test-'))

test('拒绝打开或清理没有标记的同名目录',async()=>{
  const profileRoot=tmp()
  try{
    const dir=path.join(profileRoot,'ComputerUseBrowser')
    fs.mkdirSync(dir)
    const file=path.join(dir,'用户文件.txt')
    fs.writeFileSync(file,'安全')
    const signal=new AbortController().signal
    await assert.rejects(openProfile(profileRoot,signal,true,true),/接管/)
    await assert.rejects(manageProfile({profileRoot,profileAction:'reset'},signal),/接管/)
    assert.equal(fs.readFileSync(file,'utf8'),'安全')
  }finally{fs.rmSync(profileRoot,{recursive:true,force:true})}
})
test('专用浏览器关闭重开只复用测试站点资料，清理后不能再打开',{skip:process.platform!=='win32'},async()=>{
  const profileRoot=tmp()
  const signal=AbortSignal.timeout(30000)
  try{
    for(const initial of [true,false]){
      const context=await openProfile(profileRoot,signal,initial,true)
      try{
        const tabs=context.pages()
        assert.equal(tabs.length,1)
        assert.equal(tabs[0].url(),'about:blank')
        await context.route('**/*',route=>route.fulfill({body:'<p>授权专用页面</p>',contentType:'text/html'}))
        await tabs[0].goto('https://fixture.invalid/')
        if(initial)await tabs[0].evaluate(()=>localStorage.setItem('test','synthetic'))
        else assert.equal(await tabs[0].evaluate(()=>localStorage.getItem('test')),'synthetic')
      }finally{await context.close()}
    }
    await manageProfile({profileRoot,profileAction:'reset'},signal)
    await assert.rejects(openProfile(profileRoot,signal,false,true),/接管/)
  }finally{fs.rmSync(profileRoot,{recursive:true,force:true})}
})
