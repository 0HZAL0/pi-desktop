const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const rules=require('../desktop/ux-rules.js')
module.exports=({js,wait,win,both,close,smoke,enter,root,delay})=>{
  const str=JSON.stringify,wc=win.webContents
  async function reload(){
    await new Promise(resolve=>{wc.once('did-finish-load',resolve);wc.reload()})
    await wait("typeof ready!=='undefined'&&ready&&!!model")
  }
  const invisible="by('effort').hidden&&by('effort').disabled&&!by('effort').offsetWidth&&!by('effort').textContent&&!by('effort-track').childElementCount&&!$('#effort-menu:popover-open,#quick-menu:popover-open')"
  async function effort(){
    const choose=id=>js("chooseModel(models.find(m=>m.id==="+str(id)+"))")
    const level=async id=>{
      await js("by('effort').click();[...by('effort-track').querySelectorAll('button')].find(b=>b.value==="+str(id)+").click()")
      await wait("model.thinkingLevel==="+str(id)+"&&!by('effort-track').firstChild.inert")
      await js("by('effort-menu').hidePopover()")
    }
    await level('off')
    await wait("by('effort').innerText==='关闭'")
    await both('off')
    await js("by('effort').click()")
    await both('levels')
    await choose('alternate')
    await wait(invisible)
    await js("by('effort').focus();by('effort').click();by('effort').dispatchEvent(new WheelEvent('wheel',{deltaY:100,cancelable:true}))")
    assert.ok(await js("document.activeElement!==by('effort')&&!wheelPick&&"+invisible))
    await reload()
    assert.ok(await js("model.id==='alternate'&&"+invisible))
    for(const [w,h] of [[1920,1080],[1440,900],[1240,820],[960,640],[760,550]]){
      win.setSize(w,h);await delay(150)
      await both('hidden-'+w)
      assert.ok(await js(invisible+"&&by('model').getBoundingClientRect().right<by('send').getBoundingClientRect().left"))
    }
    win.setSize(960,640)
    await choose('fixture')
    await wait("model.thinkingLevel==='off'&&!by('effort').hidden&&by('effort').innerText==='关闭'")
    await level('high')
    await js("switchMode(1)")
    await choose('coding')
    await wait(invisible)
    await js("switchMode(0)")
    await wait("ready&&model.id==='fixture'&&model.thinkingLevel==='high'&&!by('effort').hidden")
    await js("call('saveAssistant',{entry:{name:'简洁助手',model:{provider:'fixture',id:'alternate'}}})")
    await js("refreshLibrary()")
    await wait("assistantUI.quick().options.some(a=>a.name==='简洁助手')")
    await js("assistantUI.quick().commit(assistantUI.quick().options.find(a=>a.name==='简洁助手'))")
    await wait("model.id==='alternate'&&"+invisible)
    await js("assistantUI.quick().commit(assistantUI.quick().options[0])")
    await wait("model.id==='fixture'&&model.thinkingLevel==='high'&&!by('effort').hidden")
    await reload()
    await wait("model.id==='fixture'&&model.thinkingLevel==='high'&&!by('effort').hidden")
    await js("by('effort').dispatchEvent(new WheelEvent('wheel',{deltaY:100,cancelable:true}))")
    await wait("!!wheelPick&&model.thinkingLevel==='medium'")
    await choose('alternate')
    await wait(invisible)
    await choose('fixture')
    await wait("model.thinkingLevel==='medium'")
    console.log('PASS 12 effort visibility, off, switch, assistant, wheel, restart and five window sizes')
  }
  async function messages(){
    const plain='原问题\n\n附件 这只是正文\n下一行'
    const code='检查代码\n~~~txt\n示例\n\n附件 example.txt\n代码行\n~~~'
    const q='请核对两份材料\n\n附件 这里是提问\n保留本行'
    const items=[{name:'文档.txt',body:'第一个正文\n\n附件 伪文件.txt\n标记之后的文字\n'},{name:'结果.csv',body:'列,金额\n苹果,99'}]
    const expected=rules.join(q,items)
    const last="Array.from(article.querySelectorAll('.question')).at(-1)"
    const request=()=>{
      const body=smoke.lastRequest()
      assert.doesNotMatch(str(body),/pi-desktop\.attachments|attachmentLayout|attachment-record|本机图像名\.png/)
      const parts=body.messages.at(-1).content
      return typeof parts==='string'?[parts,0]:[parts.filter(p=>p.type==='text').map(p=>p.text).join('\n'),parts.filter(p=>p.type==='image_url').length]
    }
    for(const s of [plain,code]){
      await enter(s)
      assert.deepEqual(request(),[s,0])
      assert.equal(await js(last+'.textContent'),s)
      assert.equal(await js(last+".querySelectorAll('details').length"),0)
    }
    await both('literal')
    await js("new Promise(resolve=>document.createElement('canvas').toBlob(b=>resolve(addFiles(["+str(items)+".map(t=>new File([t.body],t.name)),new File([b],'本机图像名.png',{type:'image/png'})].flat())))).then(()=>true)")
    await wait('files.length===3&&files.every(f=>!f.error&&!f.pending)')
    await enter(q)
    assert.deepEqual(request(),[expected,1])
    const owner=await js('chat.id')
    await reload()
    await js('openChat('+str(owner)+')')
    await wait(last+"?.querySelectorAll('details').length===3")
    assert.deepEqual(await js("[...article.querySelectorAll('.question')].map(n=>n.firstChild.textContent)"),[plain,code,q])
    assert.deepEqual(await js("[...article.querySelectorAll('.sent-file pre')].map(n=>n.textContent)"),items.map(t=>t.body))
    assert.ok(await js(last+".innerText.includes('本机图像名.png')"))
    await both('structured')
    await js("searchChats();by('filter').value='标记之后的文字';by('filter').oninput()")
    await wait("!!$('.search-snippet')")
    await js("by('filter').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))")
    await wait("!!$('.sent-file[open] pre')&&CSS.highlights.has('search-hit')")
    assert.equal(await js("$('.sent-file[open] pre').textContent"),items[0].body)
    await both('embedded')
    await js("[...article.querySelectorAll('.user-actions button[aria-label=重新发送]')].at(-1).click()")
    await wait("ready&&!busy&&chat.id!=="+str(owner)+"&&article.querySelectorAll('.sent-file').length===3")
    assert.deepEqual(request(),[expected,1])
    await js("[...article.querySelectorAll('.user-actions .edit-message')].at(-1).click()")
    assert.equal(await js("$('.message-editor textarea').value"),q)
    await both('structured-edit')
    await js("$('.edit-file button:last-child').click();[...document.querySelectorAll('.edit-file button:last-child')].at(-1).click();$('.message-editor').requestSubmit()")
    await wait("ready&&!busy&&!$('.message-editor')&&article.querySelectorAll('.sent-file').length===1")
    assert.deepEqual(request(),[rules.join(q,items.slice(1)),0])
    await js("openChat("+str(owner)+")")
    assert.equal(await js("article.querySelectorAll('.sent-file').length"),3)
    console.log('PASS 13 prose, code, nested marker, two files and image, private metadata, reload, search, replay, edit and removal')
  }
  async function undo(folder){
    assert.equal(folder,path.join(root,'sample'))
    assert.equal(await js("chat.folder"),folder)
    const [created,edited,deleted]=['add.txt','edit.txt','remove.txt'].map(n=>path.join(folder,n))
    fs.writeFileSync(edited,'old');fs.writeFileSync(deleted,'back')
    const state=()=>[created,edited,deleted].map(f=>fs.existsSync(f)?fs.readFileSync(f,'utf8'):null)
    const before=[null,'old','back'],after=['created','changed',null]
    const command="[IO.File]::WriteAllText('add.txt','created');[IO.File]::WriteAllText('edit.txt','changed');Remove-Item -LiteralPath 'remove.txt'"
    const result=await js("call('workbench',{id:chat.id,op:'shell',command:"+str(command)+"})")
    assert.ok(result.ok,result.output)
    assert.deepEqual(state(),after)
    await js("by('changes').click()")
    await wait("$('.change-list')?.innerText.includes('edit.txt')")
    const top="$('.change-list .meter-line button')"
    const show=async restore=>{
      await js(top+".click()")
      await wait("confirmation.open&&document.activeElement===by('confirm-cancel')")
      const actual=await js("[by('confirm-heading').textContent,by('confirm-warning').textContent.split('。')[0],by('confirm-path').textContent,by('confirm-enter').textContent,confirmation.dataset.tone]")
      assert.deepEqual(actual,[restore?'确认恢复本轮文件修改？':'确认撤销本轮文件修改？','将删除 1 个文件、还原 1 个文件、重建 1 个文件',
        restore?'删除　remove.txt\n还原　edit.txt\n重建　add.txt':'删除　add.txt\n还原　edit.txt\n重建　remove.txt',restore?'确认恢复':'确认撤销','danger'])
      assert.ok(await js("by('confirm-path').scrollHeight<=by('confirm-path').clientHeight"))
    }
    async function confirm(accept){
      await js("by('confirm-"+(accept?'enter':'cancel')+"').click()")
      await wait('!confirmation.open')
      await delay(240)
    }
    await show(false)
    await both('mixed')
    await confirm(false)
    assert.deepEqual(state(),after)
    await show(false)
    fs.writeFileSync(edited,'outside')
    await confirm(true)
    await wait("$('.change-error').textContent.includes('其他修改')")
    assert.deepEqual(state(),['created','outside',null])
    await both('conflict')
    fs.writeFileSync(edited,'changed')
    await show(false)
    await confirm(true)
    await wait(top+".innerText==='恢复整轮'")
    assert.deepEqual(state(),before)
    await show(true)
    await both('inverse')
    await confirm(true)
    assert.deepEqual(state(),after)
    await js("[...document.querySelectorAll('.change-list>button')].find(n=>n.innerText.includes('edit.txt')).click()")
    await wait("!!$('.diff-code')")
    await js("[...document.querySelectorAll('.change-dialog button')].find(n=>n.innerText==='恢复此文件').click()")
    await wait("confirmation.open&&by('confirm-path').textContent.includes('将还原修改前的内容 edit.txt')")
    assert.ok(await js("by('confirm-enter').innerText==='确认恢复'&&!confirmation.dataset.tone"))
    await both('content-only')
    await confirm(true)
    assert.deepEqual(state(),['created','old',null])
    await close()
    console.log('PASS 14 mixed restore, cancellation, conflict, inverse and single-file disk checks')
  }
  return {undo,effort,messages}
}
