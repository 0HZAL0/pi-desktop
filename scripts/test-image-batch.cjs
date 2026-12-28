// Exercise renderer controls and IPC. Only the destination picker is substituted.
const {app,dialog,nativeImage}=require('electron')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {unzipSync}=require('fflate')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('Requires --smoke')
require('../desktop/smoke.cjs').check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const wait=async fn=>{
    for(let i=0;i<100;i++){if(await fn())return;await delay(55)}
    throw Error('Timed out: '+await js("document.querySelector('dialog:has([aria-label=图片格式])')?.innerText"))
  }
  try{
    const dir=app.getPath('userData')
    assert.match(path.basename(dir),/^pi-test-/)
    await wait(()=>js('ready&&!!model'))
    let file
    dialog.showSaveDialog=async(_,opts)=>{
      assert.equal(opts.defaultPath,'图片.zip')
      return {filePath:file,canceled:false}
    }
    const original=await js(`(()=>{
      const c=document.createElement('canvas')
      c.width=80;c.height=40
      const g=c.getContext('2d')
      g.fillStyle='orange';g.fillRect(0,0,80,40)
      const src=c.toDataURL()
      const items=['样图.png','样图.png','排除.png'].map(name=>({name,src}))
      imagePreview.preview(items[0].name,src,items)
      return src
    })()`)
    for(const format of ['png','jpeg','webp','']){
      file=path.join(dir,(format||'original')+'.zip')
      await js(`(()=>{
        Array.from(document.querySelectorAll('.image-preview button')).find(b=>b.textContent==='批量与转换').click()
        const sel=Array.from(document.querySelectorAll('dialog[open] [aria-label=图片格式]')).at(-1),d=sel.closest('dialog')
        const [width,quality]=d.querySelectorAll('input[type=number]')
        sel.value='jpeg';sel.onchange()
        quality.value=${format==='png'?"''":"85"}
        sel.value=${JSON.stringify(format)};sel.onchange()
        if(!width.disabled)width.value=32
        d.querySelectorAll('input[type=checkbox]')[2].click()
        const zip=Array.from(d.querySelectorAll('button')).find(b=>b.textContent==='下载 ZIP')
        if(!quality.disabled){
          quality.value=''
          zip.click()
          if(!quality.validity.valueMissing||zip.disabled)throw Error('Missing quality did not block export')
          quality.value=85
        }
        zip.click()
      })()`)
      await wait(()=>js("!document.querySelector('[aria-label=图片格式]')"))
      const rows=unzipSync(fs.readFileSync(file))
      const ext=format==='jpeg'?'jpg':format||'png'
      assert.deepEqual(Object.keys(rows),['样图.'+ext,'样图 (2).'+ext])
      for(const raw of Object.values(rows)){
        const bytes=Buffer.from(raw)
        if(!format)assert.deepEqual(bytes,Buffer.from(original.split(',')[1],'base64'))
        else if(format==='webp'){
          const src='data:image/webp;base64,'+bytes.toString('base64')
          assert.deepEqual(await js("(async()=>{const img=new Image();img.src="+JSON.stringify(src)+";await img.decode();return [img.naturalWidth,img.naturalHeight]})()"),[32,16])
        }else assert.deepEqual(nativeImage.createFromBuffer(bytes).getSize(),{width:32,height:16})
      }
      console.log('PASS image ZIP selection, dimensions, same names and '+(format||'original'))
    }
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
