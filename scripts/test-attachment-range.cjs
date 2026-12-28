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
require('../desktop/smoke.cjs').check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const wait=async s=>{
    for(let i=0;i<220;i++){if(await js(s))return;await new Promise(r=>setTimeout(r,50))}
    throw Error(s+' '+await js("document.querySelector('.att-panel[open]')?.innerText.slice(-250)+' '+JSON.stringify(files.map(t=>[t.name,t.error]))"))
  }
  const click=text=>js("[...document.querySelectorAll('.att-panel[open] button')].find(b=>b.textContent==="+JSON.stringify(text)+").click()")
  const add=async(name,text)=>{
    await js("attachmentUI.add([new File(["+JSON.stringify(text)+"],"+JSON.stringify(name)+")]).then(()=>{attachmentUI.preview(files.at(-1))})")
    await wait("!!document.querySelector('.attachment-preview[open]')")
  }
  async function shot(name){
    if(!process.env.PI_REVIEW_DIR)return
    await new Promise(r=>setTimeout(r,400))
    fs.writeFileSync(path.join(process.env.PI_REVIEW_DIR,name+'.png'),(await win.webContents.capturePage()).resize({width:1100}).toPNG())
  }
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    win.setContentSize(1400,900)
    await wait('ready&&!!model')
    await add('路线.csv','编号,起点,终点,内部备注\n1,"山门,南",湖边,NeverSend\n2,湖边,松林,NeverSend\n3,松林,小屋,NeverSend')
    await js("window.cells=document.querySelector('.attachment-preview[open] [aria-label=单元格范围]');cells.value='B2:C3';cells.dispatchEvent(new Event('input'));void 0")
    assert.equal(await js("document.querySelectorAll('.att-grid .picked').length"),4)
    await shot('grid-range')
    await js("document.querySelector('.att-panel[open] footer .primary').click()")
    await wait("files[0].private&&!files[0].pending&&files[0].body.includes('山门,南')")
    assert.ok(await js("files[0].path.startsWith('pi-attachment:/')&&!files[0].body.includes('NeverSend')&&!files[0].body.includes('小屋')"))
    await add('source.js','NeverSend\nconst safe=1\nNeverSend')
    await js("for(const f of document.querySelectorAll('.att-panel[open] input[type=number]'))f.value='2'")
    await click('仅引用这些行')
    await wait("files[1].private&&files[1].body?.includes('const safe')")
    await add('report.pdf',sample())
    await wait("!!document.querySelector('.att-panel[open] [aria-label=本页发送方式]')")
    await click('第 2 页')
    await js("window.choice=document.querySelector('.att-panel[open] [aria-label=本页发送方式]');choice.value='image';choice.onchange();document.querySelector('.att-panel[open] .att-sections .att-row:last-child input').click()")
    await click('应用到已选兼容页')
    assert.equal(await js("document.querySelector('.att-panel[open] .att-sections .att-row:last-child input').checked"),false)
    await click('第 1 页 · 图片')
    await js("window.method=document.querySelector('.att-panel[open] [aria-label=本页发送方式]');method.value='text';method.onchange()")
    await shot('pdf-pages')
    await click('应用选择')
    await wait("files.length===4&&!!files[3].image")
    assert.ok(await js("files[2].body.includes('Visible')&&!files[2].body.includes('ImagePage')"))
    assert.ok(await js("!JSON.stringify(uxRules.compose('问题',files)).includes('NeverSend')"))
    await js("input.value='核对选区';submit();void 0")
    await wait("!!chat.title&&!busy&&!submitting")
    assert.ok(await js("call('history').then(rows=>!JSON.stringify(rows).includes('NeverSend')&&JSON.stringify(rows).includes('const safe'))"))
    console.log('PASS table range, code lines, mixed PDF pages, local snapshot and sent history')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
