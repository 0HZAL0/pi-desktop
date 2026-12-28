const {app,nativeImage,screen}=require('electron')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {setTimeout:wait}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('仅允许隔离测试')
require('../desktop/smoke.cjs').check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  try{
    for(let i=0;i<160&&!await js("!!window.preferencesUI&&ready");i++)await wait(60)
    assert.ok(await js('ready'))
    if(process.env.PI_NATIVE_CAPTION==='1'){
      win.hide()
      win.restore()
      win.showInactive()
      await wait(400)
      assert.ok(win.isVisible()&&!win.isMinimized(),'test window hidden')
    }
    const cross=process.argv.includes('--cross-display')
    const displays=cross?screen.getAllDisplays():[null]
    if(cross)assert.ok(displays.length>=2,'Two displays are required')
    for(const display of displays)for(const [w,h,dark] of [[1172,818,true],[760,550,true],[1172,818,false],[1240,950,false]]){
      if(display){
        const {x,y}=display.workArea
        win.setBounds({x:x+20,y:y+20,width:w,height:h})
        await wait(400)
        assert.equal(screen.getDisplayMatching(win.getBounds()).id,display.id)
        const ratio=await js('devicePixelRatio')
        console.log('display',display.id,'scale',ratio,'bounds',win.getBounds())
        assert.ok(Math.abs(display.scaleFactor-ratio)<0.02)
      }
      win.setContentSize(w,h)
      await js('theme('+dark+')')
      if(!await js("modal.open"))await js("settings();void 0")
      await wait(550)
      const metrics=await js(`(()=>{
        const rect=by('prefs').getBoundingClientRect()
        const caption=navigator.windowControlsOverlay?.getTitlebarAreaRect()
        return {open:by('prefs').open,width:innerWidth,height:innerHeight,top:rect.top,bottom:innerHeight-rect.bottom,bar:caption?.bottom||38}
      })()`)
      console.log(metrics)
      assert.ok(metrics.open&&metrics.top>=metrics.bar+7&&metrics.bottom>=11)
      if(process.env.PI_REVIEW_DIR&&w===1172){
        const name=(display?display.id+'-':'')+'caption-'+(dark?'dark':'light')
        const dir=process.env.PI_REVIEW_DIR
        fs.mkdirSync(dir,{recursive:true})
        fs.writeFileSync(path.join(dir,name+'.png'),(await win.webContents.capturePage()).toPNG())
        if(process.platform==='win32'&&process.env.PI_NATIVE_CAPTION==='1'){
          const hwnd=win.getNativeWindowHandle().readBigUInt64LE()
          const capture=`Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public static class CaptionCheck{[DllImport("user32.dll")]public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);[DllImport("user32.dll")]public static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);[DllImport("user32.dll")]public static extern bool GetClientRect(IntPtr hwnd,out System.Drawing.Rectangle rect);}' -ReferencedAssemblies System.Drawing
[void][CaptionCheck]::SetThreadDpiAwarenessContext([IntPtr](-4))
$rect=[System.Drawing.Rectangle]::Empty
$hwnd=[IntPtr]${hwnd}
[void][CaptionCheck]::GetClientRect($hwnd,[ref]$rect)
$bitmap=New-Object System.Drawing.Bitmap($rect.Width,160)
$g=[System.Drawing.Graphics]::FromImage($bitmap)
$dc=$g.GetHdc()
$ok=[CaptionCheck]::PrintWindow($hwnd,$dc,3)
$g.ReleaseHdc($dc);$g.Dispose()
if(!$ok){exit 1}
$bitmap.Save($env:PI_CAPTION_IMAGE,[System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()`
          const nativePath=path.join(dir,name+'-native.png')
          await require('node:util').promisify(require('node:child_process').execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',capture],{windowsHide:true,timeout:7000,env:{...process.env,PI_CAPTION_IMAGE:nativePath}})
          const strip=nativeImage.createFromPath(nativePath)
          const width=strip.getSize().width,scale=width/metrics.width
          const bitmap=strip.toBitmap()
          assert.ok(bitmap.some((value,i)=>i%4!==3&&value>80),'empty native capture')
          const pixel=x=>bitmap.subarray((Math.round(6*scale)*width+Math.round(x*scale))*4,(Math.round(6*scale)*width+Math.round(x*scale))*4+3)
          const left=pixel(metrics.width-154),right=pixel(metrics.width-122)
          assert.ok(left.length===3&&left.every((c,i)=>Math.abs(c-right[i])<=3),'caption background mismatch')
          assert.ok(dark?right[0]<24:right[0]>140,'unexpected native background')
          for(const offset of [23,69,115]){
            const x=Math.round(width-offset*scale)
            let contrast=0
            for(let y=Math.round(10*scale);y<Math.round(29*scale);y++){
              for(let i=x-Math.round(9*scale);i<=x+Math.round(9*scale);i++){
                if(Math.abs(bitmap[(y*width+i)*4]-right[0])>90)contrast++
              }
            }
            assert.ok(contrast>=6,'missing native caption glyph at '+offset)
          }
        }
      }
    }
    console.log('PASS settings clears native controls, compact and desktop layouts')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
