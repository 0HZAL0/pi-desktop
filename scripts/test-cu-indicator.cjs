// Only the indicator and synthetic smoke fixture are captured. Never sample the desktop.
const {app,screen,BrowserWindow}=require('electron')
const path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
const {showIndicator}=require('../desktop/cu/indicator.cjs')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pi-indicator-'))
app.setPath('userData',temp)
const out=path.resolve(process.env.PI_TEST_OUTPUT||'dist/cu-ui')
fs.mkdirSync(out,{recursive:true})
const windows=owner=>BrowserWindow.getAllWindows().filter(w=>w!==owner)
async function check(){
  const owner=new BrowserWindow({width:760,height:550,show:false,webPreferences:{sandbox:true}})
  await owner.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<title>Pi Computer Use 测试</title><body style="background:#faf9f5">Computer Use · 提示层测试</body>'))
  async function show(model,observe=false){
    const job=new AbortController()
    const previous=BrowserWindow.getFocusedWindow()
    const close=await showIndicator({owner,job,model,observe})
    const displays=screen.getAllDisplays()
    const layers=windows(owner)
    assert.equal(layers.length,displays.length)
    for(const win of layers){
      assert.ok(win.isVisible()&&!win.isFocusable()&&!win.isFocused()&&win.isAlwaysOnTop())
      const rect=win.getBounds(),expected=screen.getDisplayMatching(rect).bounds
      for(const key in expected)assert.ok(Math.abs(rect[key]-expected[key])<=1,JSON.stringify({expected,rect}))
      assert.equal(win.webContents.getZoomFactor(),1)
      const layout=await win.webContents.executeJavaScript(`(()=>{
        const label=document.querySelector('aside')
        const r=label.getBoundingClientRect()
        return [label.innerText, document.querySelector('bdi').textContent,
          r.x+r.width/2-innerWidth/2,r.y,r.height,r.width,innerWidth,
          getComputedStyle(document.body,'::before').backgroundImage,document.querySelectorAll('img').length]
      })()`)
      assert.equal(layout[1],model)
      assert.ok(layout[0].includes(observe?'在观察电脑':'在操控电脑'))
      assert.ok(layout[0].includes('双按 Esc 停止'))
      assert.ok(Math.abs(layout[2])<=1&&layout[3]>0&&layout[4]<=44&&layout[5]<layout[6])
      assert.equal(layout[7].split('linear-gradient').length,5)
      assert.equal(layout[8],0)
    }
    assert.equal(BrowserWindow.getFocusedWindow(),previous)
    return {job,close,win:layers[0]}
  }
  const first=await show('GPT-6.2 Sol')
  await delay(300)
  const capture=await first.win.webContents.capturePage()
  const {width,height}=capture.getSize()
  const pixels=capture.toBitmap()
  assert.equal(pixels[(Math.floor(height/2)*width+Math.floor(width/2))*4+3],0)
  assert.equal(pixels[3],255)
  const alpha=x=>pixels[(Math.floor(height/2)*width+x)*4+3]
  assert.ok(alpha(1)>alpha(8)&&alpha(8)>alpha(18)&&alpha(18)>alpha(31))
  fs.writeFileSync(path.join(out,'indicator.png'),capture.toPNG())
  const top=await first.win.webContents.capturePage({x:Math.floor(first.win.getBounds().width/2)-220,y:0,width:440,height:100})
  fs.writeFileSync(path.join(out,'indicator-top.png'),top.toPNG())
  console.log('PASS transparent center, screen bounds, label, topmost, no focus',width,height)
  const {x,y}=first.win.getBounds()
  const pt=screen.dipToScreenPoint({x:x+320,y:y+240})
  first.close.pointer({...pt,phase:'move'})
  await delay(250)
  const coords=await first.win.webContents.executeJavaScript("(()=>{const r=pointer.getBoundingClientRect();return [r.x,r.y]})()")
  assert.ok(Math.abs(coords[0]-320)<=1&&Math.abs(coords[1]-240)<=1)
  first.close.pointer({...pt,phase:'fill'})
  await delay(80)
  assert.equal(await first.win.webContents.executeJavaScript("pointer.className"),'pulse')
  fs.writeFileSync(path.join(out,'pointer.png'),(await first.win.webContents.capturePage({x:264,y:184,width:112,height:112})).toPNG())
  first.close()
  first.close()
  assert.equal(windows(owner).length,0)
  // Render the same layer against a neutral background for the documentation preview.
  owner.setContentSize(1280,720)
  await owner.loadFile(path.resolve(__dirname,'../desktop/desktop-agent/indicator.html'),{query:{model:'GPT-6.2 Sol',observe:'0'}})
  await owner.webContents.insertCSS('html{height:100%;background:linear-gradient(130deg,#edf2fa,#cbdaf1 55%,#eaf0fa)}')
  await owner.webContents.executeJavaScript("draw({x:735,y:313,phase:'move'})")
  await delay(150)
  const preview=await owner.webContents.capturePage()
  fs.writeFileSync(path.join(out,'indicator-preview.png'),preview.resize({width:1280}).toPNG())
  const second=await show('DeepSeek <img src=x> '+ '模型'.repeat(45),true)
  first.job.abort()
  assert.ok(second.win.isVisible())
  second.job.abort()
  assert.equal(windows(owner).length,0)
  const third=await show('Gemini 4 Helium')
  third.win.destroy()
  assert.ok(third.job.signal.aborted)
  assert.equal(windows(owner).length,0)
  if(process.argv.includes('--scratch')){
    const install=await require('./cu-test-store.cjs')()
    const host=require('../desktop/cu/host.cjs')
    try{
      const {job,close}=await show('Pi 测试')
      const task=await host.startWorker({dir:install.dir,execPath:path.resolve('node_modules/node-win-x64/bin/node.exe'),
        scenario:host.scenarios.editor,mode:'confirm',approve:async()=>{job.abort();return true},
        signal:AbortSignal.any([job.signal,AbortSignal.timeout(25000)]),onStop:close})
      try{
        const result=await task.run({target:'editor',action:'observe'})
        assert.equal(result.text,'')
        await assert.rejects(task.run({target:'editor',action:'fill',ref:result.items[0].ref,text:'测试'}))
        assert.equal(windows(owner).length,0)
        console.log('PASS installed worker stopped at confirmation')
      }finally{await task.close();close()}
    }finally{await install.close()}
  }
  const last=await show('Gemini 4 Helium')
  owner.destroy()
  assert.ok(last.job.signal.aborted)
  assert.equal(BrowserWindow.getAllWindows().length,0)
  console.log('PASS normal exit, read-only, long name, renderer loss, owner closed')
}
app.whenReady().then(check).then(()=>app.exit(0),error=>{console.error(error);app.exit(1)})
