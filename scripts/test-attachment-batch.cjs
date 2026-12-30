const {app}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('仅允许隔离测试')
function sample(){
  let file='%PDF-1.4\n'
  const pages=['Visible','ImagePage','NeverSend'],offsets=[]
  const blocks=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 3 >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  for(const title of pages){
    const text='BT /F1 14 Tf 20 100 Td ('+title+') Tj ET\n'
    blocks.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(blocks.length+2)+' 0 R >>','<< /Length '+text.length+' >>\nstream\n'+text+'endstream')
  }
  for(const block of blocks){
    offsets.push(file.length)
    file+=offsets.length+' 0 obj\n'+block+'\nendobj\n'
  }
  const xref=file.length
  return file+'xref\n0 10\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 10 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'
}
const smoke=require('../desktop/smoke.cjs'),requests=[]
let release
smoke.pdfFixture=async(request,res)=>{
  requests.push(request)
  if(requests.length===1)await new Promise(r=>{release=r;setTimeout(r,6000).unref()})
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const emit=(type,event)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...event})+'\n\n')
  const response={id:'resp_local',model:'fixture',status:'in_progress',output:[]}
  const item={id:'msg_local',type:'message',role:'assistant',content:[],status:'in_progress'}
  emit('response.created',{response})
  emit('response.output_item.added',{item,output_index:0})
  const part={type:'output_text',text:'',annotations:[]}
  emit('response.content_part.added',{item_id:item.id,output_index:0,content_index:0,part})
  part.text='核对完毕'
  emit('response.output_text.delta',{item_id:item.id,output_index:0,content_index:0,delta:part.text})
  item.content=[part];item.status='completed'
  emit('response.output_item.done',{item,output_index:0})
  emit('response.completed',{response:{...response,output:[item],status:'completed',usage:{input_tokens:50,output_tokens:4,total_tokens:54}}})
  res.end()
}
smoke.check=async win=>{
  const wc=win.webContents,js=s=>wc.executeJavaScript(s)
  const drag=async files=>{
    wc.debugger.attach('1.3')
    try{
      for(const type of ['dragEnter','dragOver','drop']){
        await wc.debugger.sendCommand('Input.dispatchDragEvent',{type,x:450,y:300,data:{items:[],files,dragOperationsMask:1}})
        if(type==='dragOver')await wait("!by('attachment-drop').hidden")
      }
    }finally{wc.debugger.detach()}
  }

  const wait=async s=>{
    for(let i=0;i<240;i++){if(await js(s))return;await new Promise(r=>setTimeout(r,50))}
    throw Error(s+' '+await js("JSON.stringify([model?.api,by('notice')?.textContent,document.querySelector('dialog[open]')?.innerText?.slice(-270),files.map(f=>[f.name,f.error]),article.innerText.slice(-250)])"))
  }
  const click=text=>js("[...document.querySelectorAll('dialog.att-panel[open] button')].find(b=>b.textContent==="+JSON.stringify(text)+").click()")
  async function select(mode){
    await js("attachmentUI.manage();window.modeTest=document.querySelector('[aria-label=批量发送方式]');modeTest.value='"+mode+"';modeTest.onchange();void 0")
    await click('选择兼容项')
  }
  const load=async()=>js("attachmentUI.add([new File(["+JSON.stringify(sample())+"],'甲.pdf'),new File(["+JSON.stringify(sample().replace('Visible','Second1'))+"],'乙.pdf'),new File(['保留原状'],'丙.txt')]).then(()=>true)")
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    win.setContentSize(1280,860)
    await wait("ready&&!!model")
    const root=app.getPath('userData'),file=path.join(root,'local.txt'),binary=path.join(root,'binary.iso')
    fs.writeFileSync(file,'private text')
    fs.writeFileSync(binary,'private binary')
    await drag([file,binary])
    await wait("files.length===2&&files.every(f=>!f.pending)")
    assert.ok(await js("files[0].path.startsWith('pi-attachment:/')&&!attachmentUI.validate()"))
    await js("attachmentUI.preview(files[1])")
    await js("document.querySelector('.att-panel footer .primary').click()")
    assert.ok(await js("attachmentUI.validate()&&files[1].pathOnly&&!files[1].allowBrowser"))
    await js("attachmentUI.preview(files[0])")
    await js("window.pathBox=document.querySelector('div[data-whole-file] input');pathBox.click()")
    assert.equal(await js("files[0].path"),file)
    assert.equal(await js("!!files[0].allowBrowser"),false)
    await js("pathBox.click()")
    assert.ok(await js("files[0].path.startsWith('pi-attachment:/')&&!files[0].allowBrowser"))
    await js("files=[];attachments()")
    await load()
    await select('both')
    assert.equal(await js("document.querySelectorAll('dialog[open] input:checked').length"),2)
    if(process.env.PI_REVIEW_DIR){
      await new Promise(r=>setTimeout(r,400))
      fs.writeFileSync(path.join(process.env.PI_REVIEW_DIR,'batch.png'),(await win.webContents.capturePage()).resize({width:1100}).toPNG())
    }
    await click('应用到所选')
    await wait("files.length===9&&files.filter(f=>f.image).length===6")
    assert.ok(await js("files[8].name==='丙.txt'&&files[8].body==='保留原状'&&files[0].body.includes('Visible')&&files[4].body.includes('Second1')"))
    await js("files=[];attachments()")
    await load()
    await select('original')
    assert.equal(await js("document.querySelectorAll('dialog[open] input:checked').length"),2)
    await click('应用到所选')
    await wait("!!document.querySelector('dialog[open] #confirm-cancel')")
    await js("by('confirm-cancel').click()")
    await wait("!document.querySelector('dialog[open] footer').inert")
    assert.ok(await js("!files.some(f=>f.originalTarget)"))
    await click('应用到所选')
    await wait("!!document.querySelector('dialog[open] #confirm-enter')")
    await js("by('confirm-enter').click()")
    await wait("files.filter(f=>f.originalTarget).length===2")
    await js("attachmentUI.preview(files[0])")
    await js("window.startTest=document.querySelector('[aria-label=起始行]');startTest.value='2';startTest.oninput()")
    assert.ok(await js("document.querySelector('.att-panel [data-whole-file]').disabled&&!attachmentUI.validate()"))
    await js("document.querySelector('.att-panel footer button[aria-label=清除选区]')?.click(); startTest.value='1';startTest.oninput()")
    await js(`(async()=>{
      const originals=attachmentUI.originals
      attachmentUI.originals=async selected=>{
        const docs=await originals(selected)
        docs[0].target='stale-model'
        return docs
      }
      input.value='核对原件'
      try{await submit()}finally{attachmentUI.originals=originals}
    })()`)
    await wait("by('notice').textContent.includes('请核对 PDF 原件')")
    assert.ok(await js("!by('notice').querySelector('.continue-task')&&files.filter(f=>f.originalTarget).length===2&&input.value==='核对原件'"))
    assert.equal(requests.length,0)
    console.log('PASS failed PDF send preserves original draft and excludes invalid replay')
    await js("window.originalDraft=files.slice();input.value='核对原件';submit();void 0")
    for(let i=0;i<200&&!release;i++)await new Promise(r=>setTimeout(r,50))
    assert.ok(release)
    await js("call('queue',{id:chat.id,action:'add',kind:'followUp',text:'排队核对'})")
    release()
    await wait("!!chat.title&&!busy&&!submitting&&article.innerText.includes('核对完毕')")
    assert.ok(requests.length>=2&&!JSON.stringify(requests.slice(1)).includes('input_file'))
    const sent=requests[0].input.findLast(t=>t.role==='user').content.filter(t=>t.type==='input_file')
    assert.deepEqual(sent.map(f=>f.filename),['甲.pdf','乙.pdf'])
    assert.equal(sent[0].file_data,'data:application/pdf;base64,'+Buffer.from(sample()).toString('base64'))
    assert.ok(await js("call('history').then(rows=>!JSON.stringify(rows).includes('JVBERi0')&&!JSON.stringify(rows).includes('NeverSend'))"))
    const n=requests.length
    await js("input.value='继续核对';submit();void 0")
    await wait("!busy&&!submitting")
    assert.ok(requests.length>n&&!JSON.stringify(requests.slice(n)).includes('input_file'))
    await js("files=originalDraft.slice();attachments();input.value='重发原件';submit();void 0")
    await wait("!busy&&!submitting")
    const last=requests.at(-1).input.filter(t=>t.role==='user')
    assert.equal(last.at(-1).content.filter(t=>t.type==='input_file').length,2)
    assert.ok(!JSON.stringify(last.slice(0,-1)).includes('input_file'))
    await js("files=[{name:'local.iso',pathOnly:true,path:'D:/local.iso',size:123,body:''}];attachments()")
    assert.equal(await js("attachmentUI.validate()"),false)
    await js("attachmentUI.preview(files[0])")
    await js("document.querySelector('.att-panel footer .primary').click()")
    assert.equal(await js("attachmentUI.validate()"),true)
    console.log('PASS batch PDF, skipped text, confirmation, exact original bytes, queued follow-up, resubmit and path consent')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
