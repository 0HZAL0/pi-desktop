const {app,nativeImage}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
const {zipSync,strToU8}=require('fflate')
if(!process.argv.includes('--smoke'))throw Error('仅供隔离测试')
process.env.PI_ATTACHMENT_QA='1'
const smoke=require('../desktop/smoke.cjs')
const scale=process.argv.find(t=>t.startsWith('--force-device-scale-factor='))?.split('=')[1]||'1'
const dir=path.resolve('dist',process.argv.includes('--follow-up')?'follow-up-qa/attachments':process.env.PI_UX_QA==='1'?'ux-qa/attachments':'attachments-qa',scale)
fs.mkdirSync(dir,{recursive:true})
app.on('web-contents-created',(_,wc)=>wc.on('console-message',e=>{if(e.level==='error'||e.level===3)console.log(e.message,e.sourceId,e.lineNumber)}))
function pdf(){
  const a='BT /F1 16 Tf 30 120 Td (Selected Page A) Tj ET\n',b=a.replace('A)','B)')
  const page=id=>'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 240] /Resources << /Font << /F1 5 0 R >> >> /Contents '+id+' 0 R >>'
  return writePdf(['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',page(6),page(7),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',...[a,b].map(t=>'<< /Length '+t.length+' >>\nstream\n'+t+'endstream')])
}
function writePdf(parts){
  let data='%PDF-1.4\n'
  const offsets=[]
  for(const part of parts){
    offsets.push(data.length);data+=offsets.length+' 0 obj\n'+part+'\nendobj\n'
  }
  const pos=data.length
  return data+'xref\n0 '+(parts.length+1)+'\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(parts.length+1)+' /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF\n'
}
smoke.check=async win=>{
  const wc=win.webContents,js=s=>wc.executeJavaScript(s),root=app.getPath('userData')
  const wait=async test=>{
    for(let i=0;i<180;i++){if(await js(test))return;await delay(60)}
    throw Error('等待超时 '+test)
  }
  const close=async()=>{await js("document.querySelectorAll('dialog[open],.attachment-preview[open]').forEach(d=>d.close())");await delay(230)}
  const click=text=>js("[...document.querySelectorAll('.att-panel[open] button')].findLast(t=>t.textContent==="+JSON.stringify(text)+").click()")
  const shot=async name=>{
    await delay(320)
    const errors=await js("Array.from(document.querySelectorAll('dialog[open],.att-panel[open] .att-body,#box,#attachments,#attachment-menu:popover-open,#tools')).filter(n=>n.scrollWidth>n.clientWidth+2||n.getBoundingClientRect().right>innerWidth+1||n.getBoundingClientRect().bottom>innerHeight+1||n.getBoundingClientRect().top<0).map(n=>n.id||n.className)")
    assert.deepEqual(errors,[],name)
    const png=(await wc.capturePage()).toPNG()
    assert.ok(!nativeImage.createFromBuffer(png).isEmpty())
    fs.writeFileSync(path.join(dir,name+'.png'),png)
  }
  const drag=async files=>{
    wc.debugger.attach('1.3')
    try{
      for(const type of ['dragEnter','dragOver','drop']){
        await wc.debugger.sendCommand('Input.dispatchDragEvent',{type,x:450,y:300,data:{items:[],files,dragOperationsMask:1}})
        if(type==='dragOver')await wait("!by('attachment-drop').hidden")
      }
    }finally{wc.debugger.detach()}
  }
  try{
    assert.match(path.basename(root),/^pi-test-/)
    await wait("typeof ready!=='undefined'&&ready&&model?.provider==='fixture'")
    const folder=path.join(root,'示例文件')
    fs.mkdirSync(folder)
    fs.writeFileSync(path.join(folder,'方案.js'),'const sample = 42\nconsole.log(sample)\n// end')
    fs.writeFileSync(path.join(folder,'说明.md'),'设计说明')
    fs.writeFileSync(path.join(folder,'.env'),'DO NOT SEND')
    const zip=data=>zipSync(Object.fromEntries(Object.entries(data).map(([k,v])=>[k,strToU8(v)])))
    const sheet=text=>'<worksheet><sheetData><row r="1"><c t="inlineStr"><is><t>'+text+'</t></is></c><c r="C1"><v>220</v></c></row></sheetData></worksheet>'
    const xml='<w:document><w:body><w:p><w:r><w:t>Word 正文</w:t></w:r></w:p></w:body></w:document>'
    const samples={'项目 概览.pdf':pdf(),'季度预算.xlsx':zip({'xl/worksheets/sheet1.xml':sheet('研发预算'),'xl/worksheets/sheet2.xml':sheet('未选择的部门')}),
      '讨论纪要.docx':zip({'word/document.xml':xml}),'说明.pptx':zip({'ppt/slides/slide1.xml':'<p:sld><a:p><a:r><a:t>演示文稿</a:t></a:r></a:p></p:sld>'}),
      '统计.js':'const total = rows.reduce((sum, item) => sum + item.cost, 0)'}
    const paths=Object.entries(samples).map(([k,v])=>{const file=path.join(root,k);fs.writeFileSync(file,v);return file})
    await js("input.value='请对照附件，汇总本季度的预算。';input.dispatchEvent(new Event('input'))")
    await drag(paths)
    await wait("files.length===5&&files.every(t=>!t.pending)")
    assert.deepEqual(await js("files.filter(t=>t.error).map(t=>[t.name,t.error])"),[])
    await js("addFiles([new File(['无效'],'bad.exe'),new File(['正文'],'ok.txt'),new File(['正文'],'again.txt')]).then(()=>true)")
    assert.ok(await js("files.length===7&&files[5].error&&files[6].body==='正文'"))
    await js("attachmentUI.preview(files[5])")
    await click('重试');await wait("!!files[5].error&&!files[5].pending")
    await js("files.splice(5);attachments()")
    console.log('PASS drop, documents, per-item errors, retry and content deduplication')
    await js("(()=>{const c=document.createElement('canvas');c.width=680;c.height=100;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,680,100);g.font='50px Arial';g.fillStyle='#222';g.fillText('PI DESKTOP 2026',12,68);return new Promise(r=>c.toBlob(blob=>{const dt=new DataTransfer();dt.items.add(new File([blob],'截图.png',{type:'image/png'}));input.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt}));r()}))})()")
    await wait("files.length===6&&!!files[5].image")
    assert.ok(await js("document.querySelectorAll('#file-refs .att-card').length===5&&$('.att-rail').childElementCount===1&&input.firstChild.data===input.value&&getComputedStyle($('.att-picture .att-open')).borderRadius===getComputedStyle(by('box')).borderRadius"))
    await js("files.push(...Array.from({length:12},()=>({...files[5]})));attachmentUI.cards(files.slice(6))")
    await wait("$('.att-arrow:last-child').hidden&&!$('.att-arrow:first-child').hidden")
    await js("$('.att-rail').dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-2000}))")
    await wait("$('.att-rail').scrollLeft===0&&$('.att-arrow:first-child').hidden&&!$('.att-arrow:last-child').hidden")
    await js("$('.att-arrow:last-child').click()")
    await wait("$('.att-rail').scrollLeft>0")
    await js("files.splice(6);attachments()")
    await js("switchMode(1)")
    assert.ok(await js("chat.mode===1&&!files.length&&!input.value"))
    assert.ok(await js("call('attachmentProject',{id:chat.id,op:'list'}).then(()=>false,()=>true)"))
    await js("switchMode(0)")
    assert.ok(await js("files.length===6&&input.value.includes('预算')"))
    console.log('PASS paste, drafts, mode isolation, project permission denial')
    await js("chooseModel(models.find(m=>m.id==='coding'))")
    assert.ok(await js("model.id==='fixture'&&files.length===6&&!busy&&$('.att-panel[open]').innerText.includes('转为文字')"))
    await click('保留当前模型')
    assert.ok(await js("files.length===6&&!!files[5].image&&model.id==='fixture'"))
    await js("chooseModel(models.find(m=>m.id==='coding'))")
    await click('转为文字')
    await wait("ready&&model.id==='coding'&&files[5].body?.includes('2026')")
    await js("chooseModel(models.find(m=>m.id==='fixture'))")
    await js("attachmentUI.preview(files[5])")
    await wait("!!$('.attachment-preview[open]')")
    await click('恢复转换前的附件')
    assert.ok(await js("!!files[5].image&&files.length===6&&model.id==='fixture'"))
    assert.equal(smoke.lastRequest(),undefined)
    await js("chooseModel(models.find(m=>m.id==='fixture'))")
    await js("$('.att-options').click()")
    await wait("!!$('.attachment-preview[open]')")
    await click('识别文字')
    await wait("!!$('.att-panel[open] textarea')||!!$('.att-panel[open] .att-error').textContent")
    assert.match(await js("$('.att-panel[open] textarea')?.value||$('.att-panel[open] .att-error').textContent"),/2026/)
    await close()
    console.log('PASS unsupported vision blocked before dispatch, Windows OCR')
    for(const dark of [false,true]){
      const prefix=dark?'dark-':'light-'
      await js('theme('+dark+')')
      for(const [w,h] of [[1920,1080],[1440,900],[1240,820],[960,640],[760,550]]){
        win.setSize(w,h)
        await delay(180)
        await shot(prefix+'cards-'+w)
      }
      await js("by('add').click()")
      await wait("!!$('#attachment-menu:popover-open')")
      await shot(prefix+'menu')
      await js("by('attachment-menu').dispatchEvent(new KeyboardEvent('keydown',{key:'End'}))")
      assert.equal(await js("document.activeElement.hidden"),false)
      assert.equal(await js("by('attachment-file').click(); document.activeElement.id"),'attachment-system')
      assert.equal(await js("by('attachment-browse').hidden"),false)
      await js("by('attachment-menu').hidePopover();by('context-ring').click()")
      await wait("by('context-card').textContent.includes('附件估计')")
      await shot(prefix+'meter')
      await js("by('context-card').hidePopover()")
      for(const [i,title] of ['pdf','sheet','word','slides','code','image'].entries()){
        await js(i===5?"$('.att-picture .att-open').click()":"document.querySelectorAll('#file-refs .att-open')["+i+"].click()")
        await shot(prefix+title)
        if(!i){
          await click('查看原页')
          await wait("!!$('.att-panel[open] canvas')||!!$('.att-panel[open] .att-error').textContent")
          assert.equal(await js("$('.att-panel[open] .att-error').textContent"),'')
          await shot(prefix+'original')
          assert.ok(await js("(()=>{const c=$('.att-panel[open] canvas');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(n=>n<100)})()"),'PDF 原页不能为空白')
        }
        await close()
      }
      await js('attachmentUI.manage()')
      await shot(prefix+'manage');await close()
      await js("by('add').click();by('attachment-recent').click()")
      await shot(prefix+'recent');await close()
      await drag([folder])
      await wait("!!$('.att-panel[open] label')")
      assert.equal(await js("document.querySelectorAll('.att-panel[open] label').length"),2)
      await shot(prefix+'folder');await close()
      console.log('PASS theme, five sizes, keyboard, previews, recent, folder exclusions',prefix,scale)
    }
    for(const [i,buttonName] of [[0,'第 2 页'],[1,'sheet2']]){
      await js("attachmentUI.preview(files["+i+"])")
      await js("document.querySelectorAll('.att-panel[open] .att-sections input')[1].click()")
      await click('应用选择');await wait('!!files['+i+'].private&&!files['+i+'].pending')
    }
    assert.ok(await js("files[0].body.includes('Page A')&&!files[0].body.includes('Page B')&&!files[1].body.includes('未选择')"))
    const references=await js("files.filter(f=>!f.image).map(f=>f.path)")
    assert.ok(references.every(p=>p.startsWith('pi-attachment:/')))
    assert.equal(smoke.lastRequest(),undefined)
    let first,hold=false,held
    smoke.onRequest=(r,res)=>{
      if(first){
        if(hold){held=res;return true}
        return
      }
      first=r
      const tool_calls=[{index:0,id:'read-doc',type:'function',function:{name:'read_attachment',arguments:JSON.stringify({path:references[0]})}}]
      res.writeHead(200,{'content-type':'text/event-stream'})
      for(const [delta,finish_reason] of [[{role:'assistant',tool_calls},null],[{},'tool_calls']])
        res.write('data: '+JSON.stringify({id:'x',model:'fixture',object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason}],
          usage:finish_reason?{prompt_tokens:123,completion_tokens:12,total_tokens:135}:undefined})+'\n\n')
      res.end('data: [DONE]\n\n')
      return true
    }
    const ask="(()=>{const {message,attachmentLayout}=uxRules.compose(input.value,files);return call('sideRequest',{id:chat.id,kind:'btw',message,images:[],attachments:attachmentLayout.files})})()"
    const usage=()=>js("call('contextStats',chat.id).then(s=>s.rows.filter(r=>r.kind==='btw').map(r=>r.input))")
    const side=await js(ask)
    assert.match(side,/Hello\** Pi/)
    assert.deepEqual(first.tools.map(t=>t.function.name),['read_attachment'])
    assert.doesNotMatch(JSON.stringify(first),/Page A|Page B|研发预算|Word 正文/)
    assert.match(JSON.stringify(smoke.lastRequest().messages.at(-1)),/Page A/)
    assert.deepEqual(await usage(),[123,21452])
    first=null;hold=true
    const interrupted=js(ask+".then(()=>false,()=>true)")
    for(let i=0;!held&&i<180;i++)await delay(60)
    assert.ok(held,'第二轮请求应已到达')
    assert.deepEqual(await usage(),[123,21452,123])
    await js("call('cancelSide',chat.id)")
    assert.equal(await interrupted,true)
    hold=false;held.end()
    assert.deepEqual(await usage(),[123,21452,123])
    console.log('PASS independent attachment turns metered exactly once, including before cancellation')
    await js("(()=>{const c=document.createElement('canvas');c.width=3000;c.height=600;return new Promise(r=>c.toBlob(blob=>r(addFiles([new File([blob],'大图.png',{type:'image/png'})])))).then(()=>true)})()")
    await wait("files.length===7&&!!files[6].image")
    first=null
    await js("submit()")
    await wait("!busy&&article.innerText.includes('Hello Pi')")
    smoke.onRequest=undefined
    assert.ok(first.tools.some(t=>t.function.name==='read_attachment'))
    assert.ok(!first.tools.some(t=>t.function.name==='read'))
    const content=first.messages.at(-1).content
    const [prompt,note]=content.find(p=>p.type==='text').text.split('\n\n')
    assert.equal(prompt,'请对照附件，汇总本季度的预算。 '+references.map(p=>/\s/.test(p)?'@"'+p+'"':'@'+p).join(' '))
    assert.match(note,/^\[Image: original 3000x600, displayed at /)
    assert.match(JSON.stringify(content),/data:image\/png;base64,/)
    assert.doesNotMatch(JSON.stringify(first),/Page A|Page B|研发预算|未选择的部门|Word 正文|演示文稿|const total|DO NOT SEND/)
    const tool=smoke.lastRequest().messages.at(-1)
    assert.equal(tool.role,'tool')
    assert.match(JSON.stringify(tool),/Page A/)
    assert.doesNotMatch(JSON.stringify(tool),/Page B|未选择的部门|DO NOT SEND/)
    console.log('PASS local snapshots and image on first request, selected PDF page only after read_attachment')
    await js("(()=>{const dt=new DataTransfer();dt.setData('text/plain','x'.repeat(350000));input.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt}))})()")
    await wait("files[0]?.editable&&!files[0].pending")
    assert.ok(await js("attachmentUI.estimate(input.value).attachments<200"))
    await js("attachmentUI.preview(files[0])")
    await click('编辑')
    await js("$('.att-panel[open] textarea').value='短文字'")
    await click('保存文字')
    await wait("files[0]?.body==='短文字'")
    await js("attachmentUI.preview(files[0])")
    await click('还原到输入框')
    assert.ok(await js("input.value==='短文字'&&!files.length"))
    console.log('PASS long paste, reference-only budget, editable text and restore')
    await js("input.value='附件失败样例';addFiles([new File(['retry body'],'重试.txt')]).then(()=>true)")
    await js('submit()')
    await wait("!busy&&files[0]?.body==='retry body'&&input.value==='附件失败样例'")
    console.log('PASS simulated HTTP failure restores text and attachment')
    await js("attachmentUI.preview(files[0])")
    await click('转知识库')
    await wait("!!$('dialog[open][aria-label=保存到本地知识库]')")
    assert.ok(await js(`(()=>{
      const s=$('dialog[open][aria-label=保存到本地知识库] select.form-select')
      return s?.length>0&&s.selectedIndex===s.length-1&&getComputedStyle(s).appearance==='base-select'
    })()`))
    await click('保存并检索')
    await wait("!!$('dialog[open][aria-label=从知识库引用] pre')")
    await js("$('dialog[open][aria-label=从知识库引用] pre').previousElementSibling.click()")
    await click('引用所选片段')
    await wait("files[0]?.body?.includes('retry body')")
    assert.ok(await js("!files[0].body.includes('未选择')&&files[0].citations.length===1"))
    await js("attachmentUI.manage()")
    assert.equal(await js("!!document.querySelector('dialog[open] [aria-label=批量发送方式]')"),false)
    await close()
    console.log('PASS explicit local knowledge transfer and selected excerpt')
    await js("files=[];input.value='';attachments();switchMode(2)")
    const pick=async (condition,code)=>{
      for(let i=0;i<150;i++){
        const view=win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/picker.html'))
        if(view&&!view.webContents.isLoading()&&await view.webContents.executeJavaScript(condition)){
          return view.webContents.executeJavaScript(code)
        }
        await delay(80)
      }
      throw Error('项目选择器超时')
    }
    await js("void call('folder').then(folder=>openChat(null,2,folder))")
    await pick("box.open&&folderOnly&&!loading","void window.pick('accept',"+JSON.stringify(folder)+")")
    await pick("config?.kind==='project'&&confirmation.open","get('confirm-enter').click()")
    await wait("ready&&chat.folder==="+JSON.stringify(folder))
    assert.ok(await js("call('attachmentProject',{id:chat.id,op:'view',name:'../外部.js'}).then(()=>false,()=>true)"))
    assert.ok(await js("call('attachmentProject',{id:chat.id,op:'shell',name:'x.js'}).then(()=>false,()=>true)"))
    await js("input.focus();input.dispatchEvent(new KeyboardEvent('keydown',{key:'#',cancelable:true,bubbles:true}))")
    await wait("$('.att-panel[open]')?.innerText.includes('方案.js')")
    await click('方案.js')
    await wait("!!$('.att-panel[open] input[type=number]')")
    await js("document.querySelectorAll('.att-panel[open] input[type=number]').forEach(n=>{n.value=2;n.dispatchEvent(new Event('input'))})")
    await shot('dark-project')
    await click('添加代码行')
    await wait("files[0]?.body?.includes('console.log')")
    assert.ok(await js("!files[0].body.includes('const sample')&&!files[0].body.includes('// end')"))
    console.log('PASS trusted project, path restrictions, # line selection')
    const shortcut=path.join(folder,'Pi Desktop.lnk'),disk=path.join(folder,'测试 镜像.iso')
    fs.writeFileSync(shortcut,'NEVER_SEND_SHORTCUT_BYTES')
    fs.writeFileSync(disk,'NEVER_SEND_ISO_BYTES')
    fs.truncateSync(disk,101*1024*1024)
    await js("files=[];input.value='请检查';attachments();input.focus();input.setSelectionRange(3,3)")
    await drag([shortcut,shortcut])
    await wait("files.length===1&&files[0].pathOnly&&!files[0].pending&&!files[0].error")
    assert.equal(await js("files[0].path"),shortcut)
    await js("by('add').click();by('attachment-file').click();by('attachment-browse').click()")
    await pick("box.open&&!loading&&entries.childElementCount>1","[...entries.children].find(n=>n.dataset.tip.endsWith('.iso')).click();accept.click()")
    await wait("files.length===2&&files.every(f=>f.pathOnly&&!f.pending&&!f.error)")
    assert.equal(await js("files[1].file.size"),0)
    assert.equal(await js("files[1].size"),101*1024*1024)
    assert.ok(await js("attachmentSize(files)===0&&files.every(f=>f.body==='')"))
    await js("attachmentUI.manage()")
    assert.equal(await js("$('dialog.att-panel[open]').innerText.split('请确认是否发送本地路径').length"),3)
    await js("$('.att-panel[open] .att-grow').click()")
    await wait("!!$('.att-panel[open] pre')")
    assert.equal(await js("$('.att-panel[open] pre').textContent"),shortcut)
    await click('允许仅发送路径')
    await js("attachmentUI.preview(files[1])")
    await click('允许仅发送路径')
    await js("submit()")
    await wait("!busy&&article.innerText.includes('Hello Pi')")
    const request=smoke.lastRequest(),last=request.messages.at(-1).content
    assert.equal(typeof last==='string'?last:last[0].text,'请检查 @"'+shortcut+'" @"'+disk+'"')
    assert.doesNotMatch(JSON.stringify(request),/NEVER_SEND_|pi-attachment:/)
    assert.ok(!request.tools?.some(t=>t.function.name==='read_attachment'))
    assert.deepEqual(await js("[...article.querySelectorAll('.sent-file pre')].map(n=>n.textContent)"),[shortcut,disk])
    console.log('PASS unsupported local formats sent as paths, deduplicated, no file bytes or snapshot tool')
    await js("files=[];input.value='';attachments();theme(false)")
    wc.debugger.attach('1.3')
    try{
      await wc.debugger.sendCommand('Page.enable')
      await wc.debugger.sendCommand('Page.setInterceptFileChooserDialog',{enabled:true})
      const opened=new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('未触发系统多选')),6000)
        function receive(_,name,params){
          if(name!=='Page.fileChooserOpened')return
          clearTimeout(timeout);wc.debugger.off('message',receive);resolve(params)
        }
        wc.debugger.on('message',receive)
      })
      await wc.debugger.sendCommand('Runtime.evaluate',{expression:"by('add').click();by('attachment-file').click();by('attachment-system').click()",userGesture:true})
      const params=await opened
      assert.equal(params.mode,'selectMultiple')
      await wc.debugger.sendCommand('DOM.setFileInputFiles',{backendNodeId:params.backendNodeId,files:paths.slice(0,2)})
    }finally{wc.debugger.detach()}
    await wait("files.length===2&&files.every(t=>!t.pending&&!t.error)")
    assert.deepEqual(await js("files.map(f=>window.pi.filePath(f.file))"),paths.slice(0,2))
    assert.ok(await js("files.every(f=>f.path.startsWith('pi-attachment:/'))"))
    console.log('PASS native multi-select request intercepted with two temporary files')
    await js("by('add').click();by('attachment-project').click()")
    await wait("!!$('.att-panel[open] .att-body button')")
    await shot('light-project');await close()


    const git=(...args)=>require('node:child_process').execFileSync('git',['-c','core.fsmonitor=false',...args],{cwd:folder,windowsHide:true,env:{...process.env,GIT_CONFIG_GLOBAL:'NUL',GIT_CONFIG_NOSYSTEM:'1'}})
    git('init','--quiet')
    git('add','--','方案.js')
    fs.appendFileSync(path.join(folder,'方案.js'),'\n// patch marker')
    const ref=async title=>{
      await js("by('add').click();by('attachment-project').click()")
      await wait("!!$('.att-panel[open] .att-body button')")
      await click(title)
    }
    await js("files=[];attachments()")
    await ref('未暂存差异')
    await wait("files[0]?.body?.includes('patch marker')")
    await ref('已暂存差异')
    await wait("files[1]?.body?.includes('const sample')")
    await js("by('bench').click();$('.workbench[open] .segments').selectOption('terminal')")
    await wait("!!$('.workbench[open] .studio-body input')")
    await js("$('.workbench[open] .studio-body input').value=\"Write-Output 'ATTACHMENT QA'\";[...document.querySelectorAll('.workbench[open] button')].find(t=>t.textContent==='执行一次').click()")
    await wait("confirmation.open")
    await js("by('confirm-enter').click()")
    await wait("$('.workbench[open] pre')?.textContent.includes('ATTACHMENT QA')")
    await close()
    await ref('终端输出')
    await wait("files[2]?.body?.includes('ATTACHMENT QA')")
    console.log('PASS Git staged and unstaged diff, manual terminal confirmation and output')
    await js("files=[];attachments()")
    await js("(()=>{const dt=new DataTransfer();for(const name of ['one.md','two.js'])dt.items.add(new File([name],name));input.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt}))})()")
    await wait("files.length===2&&files.every(t=>!t.pending&&!t.error)")
    assert.equal(await js("files.map(t=>t.body).join()"),'one.md,two.js')
    console.log('PASS synthetic file clipboard event')


    // Rasterize the text fixture in Chromium and embed its pixels in a PDF with no text layer.
    const raster=await js("(()=>{const c=el('canvas','');c.width=680;c.height=100;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,680,100);g.fillStyle='black';g.font='50px Arial';g.fillText('PI DESKTOP 2026',15,65);return g.getImageData(0,0,680,100).data.filter((v,i)=>i%4===0)})()")
    const hex=Buffer.from(raster).toString('hex')+'>'
    const stream='q 680 0 0 100 0 0 cm /Pic Do Q\n'
    const scan=writePdf(['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 680 100] /Resources << /XObject << /Pic 4 0 R >> >> /Contents 5 0 R >>',
      '<< /Type /XObject /Subtype /Image /Width 680 /Height 100 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length '+hex.length+' >>\nstream\n'+hex+'\nendstream',
      '<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream'])
    const scanned=path.join(root,'扫描件.pdf')
    fs.writeFileSync(scanned,scan)
    await js("files=[];attachments()")
    await drag([scanned])
    await wait("files[0]?.chosen?.size===0")
    await js("attachmentUI.preview(files[0])")
    await wait("!!$('.att-panel[open] canvas')")
    await shot('light-scan')
    await click('识别本页')
    await wait("$('.att-panel[open] pre')?.textContent.includes('2026')")
    await click('应用选择')
    await wait("files[0]?.body?.includes('2026')")
    console.log('PASS raster-only PDF requires explicit OCR and selection')
    const sample=JSON.stringify(pdf())
    for(let i=0;i<3;i++)assert.ok(await js("Promise.all([0,1,2].map(i=>call('attachmentParse',{name:'sample.pdf',bytes:new TextEncoder().encode("+sample+")}))).then(all=>all.every(r=>r.rows.length===2))"))
    console.log('PASS nine repeated PDF parses across three concurrent workers')


    app.exit(0)
  }catch(e){
    console.error(e,await js("JSON.stringify({visible:document.body.innerText.slice(-420),files:files.map(f=>[f.name,f.error,f.pending]),notice:by('notice').innerText})"))
    fs.writeFileSync(path.join(dir,'failure.png'),(await wc.capturePage()).toPNG())
    app.exit(1)
  }
}
require('../desktop/main.cjs')
