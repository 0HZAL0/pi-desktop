// Launch a fresh Electron profile on each pass. Only the exported .pichat files cross processes.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
const question='原问题\n\n附件 这只是正文\n下一行'
const fileBody='真实正文\n\n附件 模拟行.txt\n结尾'
if(!process.versions.electron){
  const {spawnSync}=require('node:child_process')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-history-'))
  for(const mode of ['export','import','redacted']){
    const result=spawnSync(require('electron'),[__filename,'--smoke',mode],{
      timeout:90000,windowsHide:true,encoding:'utf8',env:{...process.env,PI_HISTORY_QA:dir}
    })
    const log=result.stdout+result.stderr
    if(result.error)throw result.error
    assert.equal(result.status,0,log)
    assert.ok(log.includes('PASS '+mode),log)
    console.log('PASS',mode,'in isolated profile')
  }
}else{
  const {app}=require('electron')
  const mode=process.argv.at(-1),dir=process.env.PI_HISTORY_QA
  assert.ok(process.argv.includes('--smoke')&&['export','import','redacted'].includes(mode))
  assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()))
  assert.match(path.basename(dir),/^pi-test-history-\w{6}$/)
  app.setPath('downloads',dir)
  const smoke=require('../desktop/smoke.cjs')
  smoke.check=async win=>{
    const js=s=>win.webContents.executeJavaScript(s),str=JSON.stringify
    const wait=async condition=>{
      for(let i=0;i<240;i++){if(await js(condition))return;await delay(75)}
      throw Error(condition)
    }
    async function exportBackup(attachments,format){
      const args={kind:'chat',modes:[0],scope:'all',format,attachments,images:false}
      if(format){
        const {rows,stamp}=await js("call('backup',"+str({...args,op:'readPreview'})+")")
        assert.ok(rows.length>=2)
        assert.ok(!rows.some(t=>t.preview.includes(fileBody)))
        args.stamp=stamp
        args.selected=[rows[0].key]
      }
      const task=format?js("call('backup',"+str({...args,op:'export'})+")"):js("call('backup',{kind:'chat',op:'export',modes:[0],scope:'all',format:'pichat',attachments:"+attachments+"})")
      for(let i=0;i<200;i++){
        const v=win.contentView.children.find(c=>c.webContents?.getURL().endsWith('/picker.html'))
        if(v&&!v.webContents.isLoading()&&await v.webContents.executeJavaScript("config?.kind==='destination'&&box.open&&!loading")){
          await v.webContents.executeJavaScript("void window.pick('accept',"+str(dir)+")")
          const {file}=await task
          assert.equal(path.dirname(file),dir)
          if(format){
            const bytes=fs.readFileSync(file)
            if(format==='pdf')assert.equal(bytes.subarray(0,5).toString(),'%PDF-')
            else{
              const files=require('fflate').unzipSync(bytes)
              const index=JSON.parse(Buffer.from(files['index.json']).toString())
              assert.equal(index.length,1)
              const page=Buffer.from(files[index[0].file]).toString()
              assert.match(page,/原问题/);assert.doesNotMatch(page,/真实正文|Hello Pi/)
            }
            return
          }
          fs.copyFileSync(file,path.join(dir,attachments?'import.pichat':'redacted.pichat'),fs.constants.COPYFILE_EXCL)
          return
        }
        await delay(50)
      }
      throw Error('destination picker timeout')
    }
    try{
      assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
      await wait("typeof ready!=='undefined'&&ready&&model?.provider==='fixture'")
      if(mode==='export'){
        await js("input.value="+str(question)+";input.setSelectionRange(3,3)")
        await js("addFiles([new File(["+str(fileBody)+"],'真实.txt')]).then(()=>true)")
        await js("submit()")
        await wait("ready&&!busy&&!!$('.sent-file')")
        await js("$('.final-answer button[aria-label=重新生成]').click()")
        await wait("ready&&!busy&&$('.version-count')?.textContent==='2 / 2'")
        await js("$('.message-versions button[aria-label=上一版回答]').click()")
        await wait("ready&&!busy&&$('.version-count')?.textContent==='1 / 2'")
        await exportBackup(true)
        await exportBackup(false)
        await exportBackup(false,'pdf')
        await exportBackup(false,'zip')
        await js("chatBackup({id:chat.id,mode:0});void 0")
        await wait("[...document.querySelectorAll('.backup-content button')].some(b=>b.textContent==='PDF')")
        await js("[...document.querySelectorAll('.backup-content button')].find(b=>b.textContent==='PDF').click()")
        await js("[...document.querySelectorAll('.backup-content button')].find(b=>b.textContent==='导出聊天记录').click()")
        await wait("!!document.querySelector('dialog[open][aria-label=核对阅读导出] input[type=checkbox]')")
        await js("document.querySelector('dialog[open][aria-label=核对阅读导出]').close()")
      }else{
        const bytes=fs.readFileSync(path.join(dir,mode+'.pichat')).toString('base64')
        const token=await js("call('backup',{kind:'chat',op:'preview',bytes:Uint8Array.fromBase64("+str(bytes)+")}).then(v=>v.token)")
        await js("call('backup',{kind:'chat',op:'apply',policy:'skip',token:"+str(token)+"})")
        await wait("ready&&!opening&&info.library.chats.length===1")
        await js("openChat(info.library.chats[0].id)")
        assert.equal(await js("$('.version-count').textContent"),'1 / 2')
        await js("$('.message-versions button[aria-label=下一版回答]').click()")
        await wait("ready&&!busy&&$('.version-count')?.textContent==='2 / 2'")
        assert.equal(smoke.lastRequest(),undefined)
        assert.equal(await js("$('.question-body')?[...document.querySelectorAll('.question-body')].map(n=>n.textContent).join(''):$('.question').textContent"),question)
        assert.equal(await js("document.querySelectorAll('.sent-file').length"),mode==='import'?1:0)
        if(mode==='import'){
          assert.equal(await js("$('.sent-file pre').textContent"),fileBody)
          assert.equal(await js("$('.sent-file').previousElementSibling.textContent"),question.slice(0,3))
        }
        await js("$('.user-actions button[aria-label=重新发送]').click()")
        await wait("ready&&!busy&&!!$('.answer')")
        const actual=smoke.lastRequest().messages.at(-1).content
        const request=typeof actual==='string'?actual:actual[0].text
        if(mode==='import')assert.match(request,/^原问题 @pi-attachment:\/[\da-f-]+\/真实\.txt\n\n附件 这只是正文\n下一行$/)
        else assert.equal(request,question)
        assert.doesNotMatch(str(smoke.lastRequest()),/真实正文|模拟行/)
        assert.doesNotMatch(str(smoke.lastRequest()),/pi-desktop\.attachments|attachmentLayout/)
      }
      console.log('PASS '+mode)
      win.close()
    }catch(e){console.error(e);app.exit(1)}
  }
  require('../desktop/main.cjs')
}
