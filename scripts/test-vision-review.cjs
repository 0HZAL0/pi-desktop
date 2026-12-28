const {app,BrowserWindow,nativeImage}=require('electron')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const delay=require('node:timers/promises').setTimeout
if(!process.argv.includes('--smoke'))throw Error('仅用于隔离测试')
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pi-review-')))
app.whenReady().then(async()=>{
  const owner=new BrowserWindow({show:false})
  const review=require('../desktop/cu/review.cjs').review
  const width=1920,height=1080
  const image=nativeImage.createFromBitmap(Buffer.alloc(width*height*4,255),{width,height}).toPNG().toString('base64')
  for(const mode of ['once','task','abort']){
    const control=new AbortController()
    const done=review(owner,control.signal,{image,repeat:true,label:'test'})
    const win=BrowserWindow.getAllWindows().find(t=>t!==owner)
    const js=s=>win.webContents.executeJavaScript(s)
    for(let i=0;i<100;i++){
      await delay(50)
      if(win.isVisible()&&await js("document.getElementById('shot')?.width===1920"))break
    }
    assert.ok(await js("document.querySelector('canvas').width===1920&&document.querySelector('canvas').getBoundingClientRect().bottom<=document.querySelector('footer').getBoundingClientRect().top"))
    if(mode==='abort')control.abort()
    else{
      if(mode==='once'){
        const [x,y]=await js("(()=>{const r=document.querySelector('canvas').getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]})()")
        for(const [type,n] of [['mouseDown',-20],['mouseMove',20],['mouseUp',20]])
          win.webContents.sendInputEvent({type,x:x+n,y:y+n,button:'left',clickCount:1})
        await delay(200)
        assert.equal(await js("document.getElementById('task').disabled"),true)
      }
      await js("setTimeout(()=>document.getElementById('"+mode+"').click(),20);true")
    }
    const result=await done
    if(mode==='abort')assert.equal(result,undefined)
    else{
      assert.equal(result.repeat,mode==='task')
      const bytes=nativeImage.createFromBuffer(Buffer.from(result.image,'base64')).toBitmap()
      assert.equal(bytes[4*(width*height/2+width/2)],mode==='once'?17:255)
    }
    console.log('PASS vision preview '+mode)
  }
  app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
setTimeout(()=>app.exit(2),30000).unref()
