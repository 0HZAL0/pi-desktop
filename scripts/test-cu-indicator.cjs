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
  const owner=new BrowserWindow({width:760,height:550,show:false,webPreferences:{sandbox:true,backgroundThrottling:false}})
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
      assert.ok(layout[0].includes('双击Esc 停止'))
      assert.ok(Math.abs(layout[2])<=1&&layout[3]>0&&layout[4]<=44&&layout[5]<layout[6])
      assert.equal(layout[7].split('linear-gradient').length,5)
      assert.equal(layout[8],0)
    }
    assert.equal(BrowserWindow.getFocusedWindow(),previous)
    return {job,close,win:layers[0]}
  }
  const first=await show('GPT-6.2 Sol')
  await first.win.webContents.executeJavaScript(`(async()=>{
    const body=document.body
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      const style=getComputedStyle(body)
      if(style.animationName!=='reveal'||parseFloat(style.animationDuration)<=0)throw Error('Missing CU fade-in')
    }
    await Promise.all(body.getAnimations().map(a=>a.finished))
  })()`)
  const capture=await first.win.webContents.capturePage()
  const {width,height}=capture.getSize()
  const pixels=capture.toBitmap()
  assert.equal(pixels[(Math.floor(height/2)*width+Math.floor(width/2))*4+3],0)
  const alpha=x=>pixels[(Math.floor(height/2)*width+x)*4+3]
  assert.ok(alpha(0)>140&&alpha(0)<180&&pixels[3]<180)
  assert.ok(alpha(1)>alpha(8)&&alpha(8)>alpha(18)&&alpha(18)>alpha(31))
  // A fixed-width bright rim used to lose 38% opacity in just three DIPs.
  const scale=width/first.win.getBounds().width
  const depth=Math.max(36,Math.min(82,Math.min(width,height)*.06/scale))*scale
  for(let i=1;i<=Math.ceil(depth);i++){
    const drop=alpha(i-1)-alpha(i)
    assert.ok(drop>=-2&&drop<=Math.ceil(640/depth)+2,'Abrupt edge at pixel '+i+': '+drop)
  }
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
  const cursor=await first.win.webContents.capturePage({x:240,y:160,width:160,height:160})
  const bitmap=cursor.toBitmap(),size=cursor.getSize().width
  const sample=(x,y)=>{
    const i=4*(Math.floor((80+y)*size/160)*size+Math.floor((80+x)*size/160))
    return [...bitmap.subarray(i,i+4)]
  }
  const inside=sample(9,10),outline=sample(-1,1),glow=sample(-32,0)
  assert.ok(inside[3]===255&&inside.slice(0,3).every(c=>c<40))
  assert.ok(outline.every(c=>c>190))
  assert.ok(glow[0]>glow[2]&&glow[3]>45&&glow[3]<140)
  fs.writeFileSync(path.join(out,'pointer-idle.png'),cursor.toPNG())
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
  await owner.webContents.executeJavaScript("Promise.all(document.getAnimations().map(a=>a.finished)).then(()=>true)")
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
  const active=await show('Pi')
  const primary=screen.getPrimaryDisplay()
  const layer=windows(owner).find(w=>screen.getDisplayMatching(w.getBounds()).id===primary.id)
  let tones=0,resumes=0
  const controls=await require('../desktop/cu/controls.cjs').show({signal:active.job.signal,
    notify:()=>tones++,resume:()=>resumes++,stop:()=>active.job.abort()})
  try{
    const bar=windows(owner).find(w=>!w.isVisible())
    assert.ok(bar&&!bar.isFocusable())
    const hint=()=>bar.webContents.executeJavaScript("document.getElementById('hint').textContent")
    async function action(expected){
      for(let i=0;;i++){
        const label=await layer.webContents.executeJavaScript("document.getElementById('action').textContent")
        if(label===expected||i===50)return label
        await delay(20)
      }
    }
    active.close.paused(true)
    const reason='请处理弹窗，完成后点继续'
    controls(true,reason)
    controls(true,reason)
    await delay(240)
    assert.equal(tones,1)
    assert.equal(await hint(),reason)
    assert.equal(await action('已暂停'),'已暂停')
    assert.ok(bar.isVisible()&&!bar.isFocused()&&bar.isAlwaysOnTop())
    const bottom=await layer.webContents.executeJavaScript("document.querySelector('aside').getBoundingClientRect().bottom")
    const rect=bar.getBounds(),area=primary.bounds
    assert.ok(Math.abs(rect.x+rect.width/2-area.x-area.width/2)<=1)
    assert.ok(rect.y-area.y-bottom>=4&&rect.y-area.y-bottom<=9)
    const card=await bar.webContents.capturePage()
    assert.equal(card.toBitmap()[3],0)
    fs.writeFileSync(path.join(out,'takeover-card.png'),card.toPNG())
    fs.writeFileSync(path.join(out,'takeover-top.png'),(await layer.webContents.capturePage({
      x:Math.floor(area.width/2)-220,y:0,width:440,height:rect.y-area.y+rect.height+10})).toPNG())
    await bar.webContents.executeJavaScript("document.getElementById('resume').click();document.getElementById('resume').click()")
    await delay(60)
    assert.equal(resumes,1)
    controls(false,'')
    active.close.paused(false)
    assert.ok(!bar.isVisible()&&!active.job.signal.aborted)
    assert.equal(await action('在操控电脑'),'在操控电脑')
    for(const [state,label] of Object.entries({observe:'正在观察',background:'正在后台操作',thinking:'正在思考',
      foreground:'正在操控鼠标和键盘',waiting:'正在等待你操作完成',assist:'需要人工协助'})){
      active.close.activity(state)
      assert.equal(await action(label),label)
    }
    active.close.activity('paused')
    active.close.paused(true)
    assert.equal(await action(),'已暂停')
    controls(true,'已手动暂停',true)
    assert.equal(await hint(),'已手动暂停')
    assert.equal(tones,1)
    controls(false,'')
    controls(true,reason)
    assert.equal(tones,2)
  }finally{active.job.abort()}
  assert.equal(windows(owner).length,0)
  console.log('PASS takeover placement, pause/resume, one alert per automatic pause and cleanup')
  const last=await show('Gemini 4 Helium')
  owner.destroy()
  assert.ok(last.job.signal.aborted)
  assert.equal(BrowserWindow.getAllWindows().length,0)
  console.log('PASS normal exit, read-only, long name, renderer loss, owner closed')
}
app.whenReady().then(check).then(()=>app.exit(0),error=>{console.error(error);app.exit(1)})
