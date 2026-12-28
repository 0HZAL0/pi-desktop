const {app}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('仅允许隔离测试')
const smoke=require('../desktop/smoke.cjs')
require('../desktop/picker.cjs')
let content='第一版'
require.cache[require.resolve('../desktop/picker.cjs')].exports=async(_,kind)=>{
  assert.equal(kind,'knowledge')
  return [{name:'路线说明.md',bytes:Buffer.from(content)}]
}
const capture=require('../desktop/attachment-capture.cjs')
const create=capture.create
let sample
capture.create=(_,owner)=>create({isDestroyed:()=>false,isFocused:()=>true},owner,{
  dialog:{showMessageBox:async()=>({response:0})},
  desktopCapturer:{getSources:async()=>[{id:'window:123',name:'合成画面',thumbnail:{isEmpty:()=>false,toDataURL:()=>sample}}]}
})
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  async function wait(s){
    for(let i=0;i<160;i++){
      if(await js(s))return
      await new Promise(r=>setTimeout(r,50))
    }
    throw Error('timeout '+s+' '+await js("document.querySelector('.studio-error')?.textContent"))
  }
  async function shot(name){
    if(!process.env.PI_REVIEW_DIR)return
    await new Promise(r=>setTimeout(r,400))
    fs.writeFileSync(path.join(process.env.PI_REVIEW_DIR,name+'.png'),(await win.webContents.capturePage()).resize({width:1100}).toPNG())
  }
  const click=text=>js("[...document.querySelectorAll('.att-panel[open] button')].find(b=>b.textContent==="+JSON.stringify(text)+").click()")
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    win.setContentSize(1400,900)
    await wait('ready&&!!model')

    sample=await js("(()=>{const c=document.createElement('canvas');c.width=1200;c.height=640;const ctx=c.getContext('2d');ctx.fillStyle='#49725e';ctx.fillRect(0,0,1200,640);ctx.fillStyle='#faf9f5';ctx.font='40px sans-serif';ctx.fillText('Pi Desktop',400,320);return c.toDataURL()})()")
    await js("by('add').click()")
    await wait("!!by('attachment-capture')")
    await js("by('attachment-capture').click()")
    await wait("!!document.querySelector('.att-panel[open] .reference-list button')")
    await click('合成画面')
    await wait("!!document.querySelector('.attachment-crop')")
    await new Promise(r=>setTimeout(r,350))
    const [x,y,w,h]=await js("(()=>{const r=document.querySelector('.attachment-crop').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()")
    assert.ok(w>300&&w<720&&Math.abs(w/h-1200/640)<0.03)
    const mouse=(type,v)=>win.webContents.sendInputEvent({type,button:'left',modifiers:type==='mouseMove'?['leftButtonDown']:[],clickCount:1,x:Math.round(x+w*v),y:Math.round(y+h*v)})
    win.focus();win.webContents.focus()
    mouse('mouseMove',0.25)
    mouse('mouseDown',0.25)
    await new Promise(r=>setTimeout(r,80))
    mouse('mouseMove',0.75)
    await new Promise(r=>setTimeout(r,80))
    mouse('mouseUp',0.75)
    await shot('crop')
    await click('加入草稿')
    await wait('files.length===1&&!files[0].pending')
    const [width,height]=await js('[files[0].width,files[0].height]')
    assert.ok(Math.abs(width-600)<6&&Math.abs(height-320)<6,width+'x'+height)
    assert.equal(await js('!!chat.title||busy'),false)
    await js("attachmentUI.preview(files[0])")
    await click('裁剪')
    await wait("!!document.querySelector('.att-panel[open] .attachment-crop')")
    await js("[...document.querySelectorAll('.att-panel[open]')].at(-1).close()")
    assert.equal(await js('files[0].width'),width)
    await click('裁剪')
    await wait("!!document.querySelector('.att-panel[open] .attachment-crop')")
    await js(`(()=>{
      const frame=document.querySelector('.att-panel[open] .attachment-crop')
      const tool=frame.closest('dialog').querySelector('select')
      tool.value='mask';tool.onchange()
      const r=frame.getBoundingClientRect()
      frame.setPointerCapture=()=>{}
      const event=v=>({isPrimary:true,clientX:r.left+r.width*v,clientY:r.top+r.height*v,pointerId:2,preventDefault(){}})
      frame.onpointerdown(event(.25))
      frame.onpointerup({...event(.75),type:'pointerup'})
    })()`)
    await click('应用裁剪')
    await wait("files.length===1&&!files[0].pending&&!document.querySelector('.att-panel[open] .attachment-crop')")
    const pixel=await js(`(async()=>{
      const img=new Image();img.src=files[0].image;await img.decode()
      const c=document.createElement('canvas');c.width=img.width;c.height=img.height
      const g=c.getContext('2d');g.drawImage(img,0,0)
      return [...g.getImageData(img.width/2,img.height/2,1,1).data]
    })()`)
    assert.deepEqual(pixel,[20,20,20,255])
    console.log('PASS redaction flattened into a single draft image')
    console.log('PASS simulated screenshot chooser, pointer crop, draft only, cancelled edit')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
