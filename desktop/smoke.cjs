const fs=require('node:fs'), path=require('node:path'), http=require('node:http')
const {app,WebContentsView}=require('electron')
// The Windows test launcher can close its log pipes while Electron is still
// running. Limit this to smoke diagnostics, never RPC, file or child streams.
if(process.argv.includes('--smoke')){
  for(const stream of [process.stdout,process.stderr]){
    stream.on('error',error=>{
      if(error.code!=='EPIPE')throw error
    })
  }
}
const startDark=process.argv.includes('--smoke-dark')
let firstFrame,lastRequest
exports.lastRequest=()=>lastRequest
exports.setup=async dir=>{
  if(startDark){
    // Seed the temporary profile before the main window exists.
    const seed=new WebContentsView()
    const file=path.join(dir,'theme-test.html')
    fs.writeFileSync(file,'<!doctype html><title>Theme test</title>')
    await seed.webContents.loadFile(file)
    await seed.webContents.executeJavaScript("localStorage.theme='dark'")
    seed.webContents.close()
  }
  app.once('browser-window-created',(_,win)=>{
    win.once('show',()=>{
      firstFrame=win.webContents.capturePage().then(image=>({image,background:win.getBackgroundColor()}),error=>({error}))
    })
  })
  const server=http.createServer((req,res)=>{
    let body=''
    req.on('data',s=>body+=s)
    req.on('end',()=>{
      if(req.url==='/v1/models'&&req.headers.authorization==='Bearer demo-secret'){
        return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({data:[{id:'remote-model'},{id:'ignored'}]}))
      }
      if(exports.pdfFixture&&req.url==='/v1/responses')return exports.pdfFixture(JSON.parse(body),res)
      if(!req.url.endsWith('/chat/completions'))return res.writeHead(404).end()
      lastRequest=JSON.parse(body)
      if(exports.onRequest?.(lastRequest,res))return
      if(process.env.PI_ATTACHMENT_QA&&body.includes('附件失败样例'))return res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'本地模拟请求失败'}}))
      if(process.env.PI_REVIEW_VERSION==='1.12'&&body.includes('模拟切换')&&lastRequest.model==='fixture')
        return res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'本地模拟 · 主模型不可用'}}))
      if(process.env.PI_UX_QA&&JSON.stringify(lastRequest.messages.at(-1)).includes('后台草稿失败'))return setTimeout(()=>res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'模拟拒绝'}})),1600)
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      function chunk(delta,finish_reason=null){
        res.write('data: '+JSON.stringify({id:'x',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}],...(finish_reason?{usage:{prompt_tokens:21452,completion_tokens:38,total_tokens:21490}}:{})})+'\n\n')
      }
      if(process.env.PI_REVIEW_VERSION==='1.10'&&lastRequest.messages.at(-1)?.role==='user'&&body.includes('本地网页测试')){
        if(!lastRequest.tools?.some(t=>t.function?.name==='desktop_resource'))return res.end()
        chunk({role:'assistant',tool_calls:[{index:0,id:'web_'+Date.now(),type:'function',function:{name:'desktop_resource',arguments:JSON.stringify({operation:'read',argument:'https://example.org/design'})}}]})
        chunk({},'tool_calls');res.end('data: [DONE]\n\n');return
      }
      if(process.env.PI_UX_QA&&lastRequest.messages.at(-1)?.role==='user'&&body.includes('审批写入样例')){
        const args={path:'summary.txt',content:'合计129'}
        chunk({role:'assistant',tool_calls:[{index:0,id:'write_'+Date.now(),type:'function',function:{name:'write',arguments:JSON.stringify(args)}}]})
        chunk({},'tool_calls');res.end('data: [DONE]\n\n');return
      }
      if(process.env.PI_REVIEW_VERSION==='1.8'&&lastRequest.messages.at(-1)?.role==='user'&&body.includes('检查点测试')){
        const args={path:'notes.md',content:'# 开发笔记\\n\\n- 完成原型\\n- 审查变更\\n- 验收桌面界面\\n'.replaceAll('\\n','\n')}
        chunk({role:'assistant',tool_calls:[{index:0,id:'test_'+Date.now(),type:'function',function:{name:'write',arguments:JSON.stringify(args)}}]})
        chunk({},'tool_calls');res.end('data: [DONE]\\n\\n'.replaceAll('\\n','\n'));return
      }
      if(process.env.PI_UI_CHECK&&body.includes('模拟半途断开')&&lastRequest.model==='fixture'){
        chunk({role:'assistant',content:'收到部分内容'})
        return setTimeout(()=>res.destroy(),120)
      }
      if(process.env.PI_REVIEW_VERSION==='1.12'&&body.includes('数组去重')){
        const code=lastRequest.model==='coding'?'const unique = a => a.filter(\n  (v, i) => a.indexOf(v) === i\n)':'const unique = a => [...new Set(a)]'
        const text=['### '+(lastRequest.model==='coding'?'按首次出现过滤':'使用 Set'),'**保留原始顺序**','- 不修改输入数组','- 返回新数组','','\x60\x60\x60js',code,'\x60\x60\x60','','| 输入 | 输出 |','| --- | --- |','| 2, 1, 2 | 2, 1 |'].join('\n')
        chunk({role:'assistant',content:text});chunk({},'stop');res.end('data: [DONE]\n\n');return
      }
      chunk({role:'assistant',content:'**Hello**'})
      if(JSON.stringify(lastRequest.messages.at(-1)?.content||'').includes('slow')||process.env.PI_REVIEW_VERSION==='1.9'&&body.includes('后台验收'))return
      setTimeout(()=>{chunk({content:' Pi'},'stop');res.end('data: [DONE]\n\n')},250)
    })
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  process.env.PI_CODING_AGENT_DIR=dir
  const providers={fixture:{baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',api:'openai-completions',apiKey:'fixture',models:[{id:'fixture',name:'Pi Local',input:['text','image'],reasoning:true,thinkingLevelMap:{xhigh:'xhigh',max:'max'}},{id:'coding',name:'Coding Local',input:['text']},{id:'alternate',name:'Second Local'}]}}
  if(exports.pdfFixture)providers.fixture.api='openai-responses'
  if(exports.secondFixture)providers.backup={...providers.fixture,models:[{id:'backup-local',name:'Local Backup',input:['text']}]}
  fs.writeFileSync(path.join(dir,'models.json'),JSON.stringify({providers}))
}
exports.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const reload=()=>new Promise(resolve=>{
    win.webContents.once('did-finish-load',resolve)
    win.reload()
  })
  async function checkTip(selector,expected,wc=win.webContents){
    const run=code=>wc.executeJavaScript(code)
    // A newly mounted picker can still be animating or waiting for focus.
    win.focus()
    wc.focus()
    wc.sendInputEvent({type:'mouseMove',x:4,y:4})
    await new Promise(resolve=>setTimeout(resolve,260))
    const point=await run(`(()=>{
      const r=document.querySelector('${selector}').getBoundingClientRect()
      return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}
    })()`)
    for(let i=0;i<30;i++){
      if(i%10===9)wc.sendInputEvent({type:'mouseMove',x:4,y:4})
      if(i%10===0)wc.sendInputEvent({type:'mouseMove',...point})
      await new Promise(resolve=>setTimeout(resolve,75))
      if(await run(`(()=>{
        const t=document.querySelector('#tooltip:popover-open')
        if(!t||t.textContent!==${JSON.stringify(expected)}||getComputedStyle(t).opacity!=='1')return false
        const style=getComputedStyle(t)
        const dark=document.body.classList.contains('dark')
        if(style.backgroundColor!==(dark?'rgb(56, 56, 56)':'rgb(48, 47, 43)')||
           style.color!==(dark?'rgb(238, 238, 238)':'rgb(255, 254, 250)'))return false
        const r=t.getBoundingClientRect()
        return r.left>=7 && r.top>=7 && r.right<=innerWidth-7 && r.bottom<=innerHeight-7
      })()`))return
    }
    throw Error('Tooltip mismatch: '+selector)
  }
  async function modePoint(index){
    await wait("!by('mode').getAnimations().length")
    return js(`(()=>{
      const r=modeButtons[${index}].getBoundingClientRect()
      return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}
    })()`)
  }
  async function clickMode(index){
    const point=await modePoint(index)
    for(const type of ['mouseMove','mouseDown','mouseUp']){
      win.webContents.sendInputEvent({...point,type,button:'left',clickCount:1})
    }
  }
  async function checkDrag(selector,selectable,distance=64){
    const {x,y}=await js(`(()=>{
      getSelection().removeAllRanges()
      const r=$('${selector}').getBoundingClientRect()
      return {x:Math.round(r.left+3),y:Math.round(r.top+r.height/2)}
    })()`)
    const mouse=(type,dx,pressed)=>win.webContents.sendInputEvent({
      type,x:x+dx,y,button:'left',clickCount:1,modifiers:pressed?['leftButtonDown']:[]
    })
    mouse('mouseMove',0,false)
    mouse('mouseDown',0,true)
    mouse('mouseMove',20,true)
    mouse('mouseMove',distance,true)
    mouse('mouseUp',distance,false)
    await new Promise(resolve=>setTimeout(resolve,100))
    const selected=await js("getSelection().toString().length>0")
    await js('getSelection().removeAllRanges()')
    if(selected!==selectable)throw Error('Unexpected drag selection on '+selector)
  }
  async function dragSlider(selector,to,preview){
    await wait(`!$('${selector}').closest('dialog,[popover]').getAnimations({subtree:true}).length`)
    const {x,y,end,endY,from}=await js(`(()=>{
      const group=$('${selector}'),buttons=[...group.querySelectorAll('button')]
      group.scrollIntoView({block:'nearest'})
      const from=buttons.findIndex(b=>b.ariaPressed==='true')
      const a=buttons[from].getBoundingClientRect(),b=buttons[${to}].getBoundingClientRect()
      return {x:Math.round(a.left+a.width/2),y:Math.round(a.top+a.height/2),end:Math.round(b.left+b.width/2),endY:Math.round(b.top+b.height/2),from}
    })()`)
    const mouse=(type,x,y,pressed)=>win.webContents.sendInputEvent({
      type,x,y,button:'left',clickCount:1,modifiers:pressed?['leftButtonDown']:[]
    })
    mouse('mouseMove',x,y,false)
    mouse('mouseDown',x,y,true)
    await new Promise(resolve=>setTimeout(resolve,180))
    mouse('mouseMove',Math.round((x+end)/2),Math.round((y+endY)/2),true)
    mouse('mouseMove',end,endY,true)
    try{
      await wait(`$('${selector}').classList.contains('dragging') && $('${selector}').querySelectorAll('button')[${from}].ariaPressed==='true'`)
      if(preview)await wait(preview)
      // Chromium may dispatch the midpoint and the final move on separate frames.
      await wait(`(()=>{
        const g=$('${selector}'),marker=g.querySelector('[aria-pressed=true] .option-marker')
        if(marker){
          const r=marker.getBoundingClientRect()
          return Math.abs(r.left+r.width/2-${end})<2
        }
        const css=getComputedStyle(g,'::before')
        if(g.classList.contains('vertical'))return Math.abs(new DOMMatrix(css.transform).m42-parseFloat(css.height)*${to})<2
        return Math.abs(new DOMMatrix(css.transform).m41-parseFloat(css.width)*${to})<2
      })()`)
    }finally{mouse('mouseUp',end,endY,false)}
    await wait(`!$('${selector}').classList.contains('dragging') && $('${selector}').querySelectorAll('button')[${to}].ariaPressed==='true'`)
  }
  async function wheelOneStep(id,direction,expected){
    const [x,y]=await js(`(()=>{const r=by('${id}').getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()`)
    const mouse=(type,offset)=>win.webContents.sendInputEvent({type,x,y:y+direction*offset,button:'left',clickCount:1,modifiers:type==='mouseUp'?[]:['leftButtonDown']})
    const changed=!await js(expected)
    const animate=changed&&await js("document.body.classList.contains('motion')")
    const before=await js(`by('${id}').textContent`)
    mouse('mouseDown',0)
    mouse('mouseMove',15)
    mouse('mouseUp',15)
    await new Promise(resolve=>setTimeout(resolve,150))
    if(await js(`by('${id}').textContent`)!==before)throw Error('Short drag changed '+id)
    win.webContents.sendInputEvent({type:'mouseMove',x,y})
    win.webContents.sendInputEvent({type:'mouseWheel',x,y,deltaX:0,deltaY:-direction*100,canScroll:true})
    await wait(`ready && !!$('#quick-menu:popover-open .current') && ${expected}`)
    if(!await js(`(()=>{
      const [label,previous]=by('${id}').children
      if(!${animate})return !previous&&!label.getAnimations().length
      const offset=(node,i)=>parseFloat(node?.getAnimations()[0]?.effect.getKeyframes()[i].translate.split(' ')[1])
      return offset(label,0)*${direction}<0 && offset(previous,1)*${direction}>0
    })()`))throw Error('Incorrect wheel label motion for '+id)
    if(!await js(`(()=>{
      const row=quickMenu.querySelector('.current')
      const moving=quickMenu.getAnimations().some(a=>a.transitionProperty==='--wheel-offset')
      const slot=getComputedStyle(quickMenu,'::before')
      const center=quickMenu.getBoundingClientRect().top+parseFloat(getComputedStyle(quickMenu).borderTopWidth)+parseFloat(slot.top)+parseFloat(slot.height)/2
      return center<=${y}+1 && moving===${animate} && !$('#tooltip:popover-open,#quick-menu .provider') && row.firstChild.textContent===by('${id}').firstChild.textContent
    })()`))throw Error('Wheel slider mismatch for '+id)
    await wait("!quickMenu.getAnimations().length")
    await checkPickerWindow(id,y,true)
    const hover=await js(`(()=>{const r=quickMenu.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+10)}})()`)
    const leave=()=>win.webContents.sendInputEvent({type:'mouseMove',x:10,y:100})
    leave()
    win.webContents.sendInputEvent({type:'mouseMove',...hover})
    await new Promise(resolve=>setTimeout(resolve,650))
    if(!await js("!!$('#quick-menu:popover-open')"))throw Error('Wheel picker closed while hovered: '+id)
    leave()
    await wait("!$('#quick-menu:popover-open') && !quickMenu.offsetHeight")
  }
  async function checkPickerWindow(id,y,wheel=false){
    await wait(`(()=>{
      const menu=quickMenu.getBoundingClientRect(),track=quickMenu.firstChild
      const rows=Array.from(track.children,row=>row.getBoundingClientRect())
      const visible=rows.filter(r=>r.top>=menu.top&&r.bottom<=menu.bottom)
      const row=track.querySelector('.current').getBoundingClientRect()
      const expected={model:Math.min(models.length,features.pickerRows('modelRows')),effort:by('effort-track').querySelectorAll('button').length,
        assistant:Math.min(assistantUI.quick().options.length,features.pickerRows('assistantRows'))}
      if(visible.length!==expected['${id}'])return false
      if('${id}'==='assistant'){
        const divider=by('profile').getBoundingClientRect().top+parseFloat(getComputedStyle(by('profile'),'::before').top)
        if(menu.bottom>divider+.1)return false
      }
      const thumb=getComputedStyle(${wheel?'quickMenu':'track'},'::before')
      const center=${wheel?
        "menu.top+parseFloat(getComputedStyle(quickMenu).borderTopWidth)+parseFloat(thumb.top)+parseFloat(thumb.height)/2":
        "rows[0].top+parseFloat(thumb.height)/2+new DOMMatrix(thumb.transform).m42"}
      return menu.top>=5&&menu.bottom<=innerHeight-5&&
        row.top>=menu.top&&row.bottom<=menu.bottom&&Math.abs(center-row.top-row.height/2)<1&&
        Math.abs(visible.at(-1).bottom-row.height/2-${y})<1
    })()`)
  }
  async function quickPick(id,index,cancel=false){
    // Pointer capture is cancelled by a window blur during a synthetic long press.
    if(!win.isFocused())win.focus()
    win.webContents.focus()
    await wait("document.hasFocus()")
    const [x,y,height]=await js(`(()=>{const r=by('${id}').getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2),innerHeight]})()`)
    const mouse=(type,y)=>win.webContents.sendInputEvent({type,x,y,button:'left',clickCount:1,modifiers:type==='mouseUp'?[]:['leftButtonDown']})
    mouse('mouseDown',y)
    let end=y
    try{
      await wait("!!$('#quick-menu:popover-open .current')")
      await wait("!quickMenu.getAnimations().length")
      await checkPickerWindow(id,y)
      const from=await js("Array.from(quickMenu.firstChild.children).indexOf(quickMenu.querySelector('.current'))")
      const step=await js("quickMenu.querySelector('.current').getBoundingClientRect().height")
      if(id==='assistant'&&!await js(`(()=>{
        const rect=selector=>$(selector).getBoundingClientRect()
        const row=rect('#assistant'),picker=rect('#quick-menu')
        return Math.abs(row.left-picker.left)<.1 && Math.abs(row.width-picker.width)<.1 &&
          Math.abs(row.height-${step})<.1 &&
          Math.abs(rect('#quick-menu .current .avatar').left-rect('#assistant .avatar').left)<.1 &&
          Math.abs(rect('#quick-menu .current span:last-child').left-rect('#assistant-label').left)<.1
      })()`))throw Error('Assistant quick picker does not match the sidebar row')
      const target=Math.round(y+(index-from)*step)
      const pinned=target+step/2>height-6
      // Cross the first boundary inside the window. Dwell only for further rows.
      end=pinned?(target>=height?height-4:Math.round(y+step/2+2)):target
      mouse('mouseMove',end)
      await wait(`quickMenu.firstChild.children[${index}]?.classList.contains('current')`)
      await checkPickerWindow(id,y)
      if(cancel){
        for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode:'Escape'})
        await wait("!$('#quick-menu:popover-open')")
      }
    }finally{mouse('mouseUp',end)}
    await wait("!$('#quick-menu:popover-open,#model-menu:popover-open,#effort-menu:popover-open') && ready")
  }
  const panel=async (run,selector)=>{
    if(!process.env.PI_LAYOUT_DIR)return
    await new Promise(resolve=>setTimeout(resolve,300))
    const ok=await run(`(()=>{
      const dialog=document.querySelector('${selector}')
      const rect=s=>dialog.querySelector(s).getBoundingClientRect()
      const close=rect('header button:last-child svg')
      const primary=rect('footer .primary')
      const title=rect('.confirm-icon')
      const {left,right}=dialog.getBoundingClientRect()
      return Math.abs(close.right-primary.right)<=1 &&
        Math.abs((title.left-left)-(right-primary.right))<=1 &&
        dialog.scrollWidth<=dialog.clientWidth+1
    })()`)
    if(!ok)throw Error('Panel edges mismatch: '+selector)
  }
  const waitClosed=async()=>{
    for(let i=0;i<50&&win.contentView.children.length;i++)await new Promise(r=>setTimeout(r,40))
    if(win.contentView.children.length)throw Error('Picker still open')
  }
  const picker=async condition=>{
    for(let i=0;i<80;i++){
      const view=win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/picker.html'))
      if(view&&!view.webContents.isLoading()&&await view.webContents.executeJavaScript(condition)){
        return code=>view.webContents.executeJavaScript(code)
      }
      await new Promise(r=>setTimeout(r,75))
    }
    throw Error('Picker timeout '+condition)
  }
  async function dropIntoPicker(paths){
    await picker("box.open && !loading && !box.getAnimations().length")
    const view=win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/picker.html'))
    const debug=view.webContents.debugger
    debug.attach('1.3')
    try{
      const {width,height}=view.getBounds()
      for(const type of ['dragEnter','dragOver','drop']){
        await debug.sendCommand('Input.dispatchDragEvent',{type,x:width/2,y:height/2,
          data:{items:[],files:paths,dragOperationsMask:1}})
      }
    }finally{debug.detach()}
  }
  const wait=async (condition,retry)=>{
    for(let i=0;i<100;i++){
      if(await js(condition))return
      if(retry&&i%5===4)await retry()
      await new Promise(r=>setTimeout(r,100))
    }
    throw Error('timeout '+condition)
  }
  const checkSettingsColumns=(minSwitches,arrows=0)=>wait(`(()=>{
    const d=$('.provider-dialog[open]')||modal
    const right=d.querySelector('header').getBoundingClientRect().right
    const aligned=(selector,min,offset)=>{
      const nodes=[...d.querySelectorAll(selector)].filter(n=>n.getClientRects().length)
      return nodes.length>=min&&nodes.every(n=>Math.abs(right-n.getBoundingClientRect().right-offset)<1)
    }
    return aligned('[role=switch] .toggle',${minSwitches},0)&&aligned('.settings-disclosure>svg:last-of-type',${arrows},0)
  })()`)
  const checkDrawerValue=(key,text)=>wait(`(()=>{
    const value=by('value-${key}'),v=value.getBoundingClientRect()
    const arrow=value.previousElementSibling.getBoundingClientRect()
    const toggle=modal.querySelector('.settings-drawer .toggle').getBoundingClientRect()
    return value.textContent==='${text}'&&value.scrollWidth<=value.clientWidth&&
      Math.abs(v.width-44)<1&&Math.abs(v.left-arrow.right-8)<1&&Math.abs(v.right-toggle.right)<1&&
      Math.abs(v.top+v.height/2-arrow.top-arrow.height/2)<1
  })()`)
  try{
    const frame=await firstFrame
    if(!frame||frame.error)throw frame?.error||Error('Missing startup frame')
    const expected=startDark?'#191919':'#faf9f5'
    const pixel=frame.image.crop({x:420,y:100,width:1,height:1}).toBitmap()
    const color='#'+Buffer.from(pixel.subarray(0,3)).reverse().toString('hex')
    console.log('Startup background:',frame.background,'first capture:',color)
    if(process.env.PI_LAYOUT_DIR){
      fs.mkdirSync(process.env.PI_LAYOUT_DIR,{recursive:true})
      fs.writeFileSync(path.join(process.env.PI_LAYOUT_DIR,'startup.png'),frame.image.resize({width:960}).toPNG())
    }
    if(color!==expected||frame.background.toLowerCase()!==expected||
       await js("document.body.classList.contains('dark')")!==startDark)throw Error('Startup theme mismatch')
    await wait('ready && model.provider==="fixture"')
    if(process.argv.includes('--smoke-version')){
      await js('settings();manageUpdates();void 0')
      await wait("updateState.phase==='current'")
      const version=require('../package.json').version
      const readout=await js("by('update-version').innerText")
      if(await js('updateState.version')!==version||!readout.includes('v'+version))throw Error('Incorrect app version')
      console.log('PASS version',JSON.stringify({packaged:app.isPackaged,version,readout,runtime:process.versions.electron}))
      app.exit(0);return
    }
    const reduced=await js("matchMedia('(prefers-reduced-motion: reduce)').matches")
    if(await js("document.body.classList.contains('motion')")===reduced)throw Error('Motion preference mismatch')
    await wait("!document.getAnimations().length")
    const composerMotion=await js(`(async()=>{
      const area=by('input-area'),box=by('box'),initial=box.getBoundingClientRect()
      const enabled=document.body.classList.contains('motion')
      const moving=()=>area.getAnimations().some(a=>a.transitionProperty==='height')
      const frame=()=>new Promise(requestAnimationFrame)
      const resize=async text=>{
        input.value=text
        await frame()
        await frame()
        const rect=box.getBoundingClientRect()
        return moving()===enabled && Math.abs(rect.bottom-initial.bottom)<.1 && Math.abs(rect.width-initial.width)<.1
      }
      try{
        if(!await resize('一\\n二\\n三'))return false
        await Promise.all(area.getAnimations().map(a=>a.finished))
        if(area.offsetHeight!==input.offsetHeight||box.offsetHeight!==Math.round(initial.height)+48)return false
        if(!await resize(''))return false
        await frame()
        if(!await resize('长文本'.repeat(100)))return false
        document.body.classList.remove('motion')
        return !moving()&&area.offsetHeight===input.offsetHeight
      }finally{
        input.value=''
        await frame()
        await frame()
        motion.sync()
      }
    })()`)
    if(!composerMotion)throw Error('Composer resize, reversal or reduced motion mismatch')
    console.log('PASS composer resize, reversal and motion settings')
    const checkExit=async(selector,open)=>{
      await js(open)
      await wait(`$('${selector}')?.offsetHeight>0 && !document.getAnimations().length`)
      const result=await js(`(async()=>{
        const panel=$('${selector}'),w=panel.offsetWidth,h=panel.offsetHeight
        if(panel.popover)panel.hidePopover()
        else panel.close()
        const immediate=panel.offsetHeight
        let frames=0
        while(panel.offsetHeight&&frames<120){
          if(panel.offsetWidth!==w||panel.offsetHeight!==h)return 'layout changed'
          frames++
          await new Promise(requestAnimationFrame)
        }
        return panel.offsetHeight?'exit stalled':{immediate,frames}
      })()`)
      if(typeof result==='string'||(reduced?result.immediate:result.frames<2))
        throw Error('Exit transition '+selector+' '+JSON.stringify(result))
    }
    await checkExit('dialog[open]','settings()')
    await js("settings('alerts');by('reminder-desktop').click();by('reminder-game').click();by('reminder-sound').click()")
    await wait("document.querySelectorAll('.reminder-settings [aria-checked=false]').length===3")
    for(const key of ['desktop','sound','game'])await js(`document.querySelector('[aria-controls="options-${key}"]').click()`)
    await js(`for(const value of ['preview','summary','sound','duo'])document.querySelector('.reminder-settings button[value="'+value+'"]').click()`)
    await wait("call('reminderSettings').then(p=>p.content==='preview'&&p.duringGame==='summary'&&p.foreground==='sound'&&p.tone==='duo')")
    await reload()
    await wait("ready && !!model")
    await js("settings('alerts')")
    if(!await js("document.querySelectorAll('.reminder-settings [aria-checked=false]').length===3 && by('summary-sound').textContent.includes('双音提示')"))throw Error('Lost reminder settings')
    const audioFile=path.join(app.getPath('userData'),'test.wav')
    const wav=Buffer.alloc(1644)
    wav.write('RIFF');wav.writeUInt32LE(1636,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16)
    wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28)
    wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(1600,40)
    fs.writeFileSync(audioFile,wav)
    await js("document.querySelector('[aria-controls=options-sound]').click();by('reminder-file').click()")
    const audioPicker=await picker("box.open && config.kind==='sound' && !loading")
    await audioPicker(`selected.add(${JSON.stringify(audioFile)});update();accept.click()`)
    await waitClosed()
    await wait("by('reminder-file').textContent==='test.wav' && !by('reminder-error').textContent")
    await js("by('close').click()")
    for(const [key,value] of Object.entries(require('./reminders.cjs').preferences())){
      if(key!=='lastVolume')await js(`call('setReminder',${JSON.stringify({key,value})})`)
    }
    console.log('PASS reminder switches, policy selection, persistence and custom audio')
    await js("settings('account');by('account-summary').click();by('avatar-upload').click()")
    const avatarPicker=await picker("box.open && config.kind==='avatar' && !loading")
    const avatarFile=path.join(app.getPath('userData'),'avatar.png')
    fs.writeFileSync(avatarFile,(await win.webContents.capturePage({x:0,y:0,width:120,height:80})).toPNG())
    await dropIntoPicker([avatarFile])
    await picker(`!loading && selected.has(${JSON.stringify(avatarFile)}) && entries.querySelector('.located')?.dataset.tip==='avatar.png'`)
    await avatarPicker('accept.click()')
    await waitClosed()
    await wait("by('avatar-crop').open && !$('#avatar-preview img')")
    await wait("!by('avatar-crop').getAnimations().length")
    const [cx,cy]=await js(`(()=>{
      const rect=by('crop-stage').getBoundingClientRect()
      return [Math.round(rect.x+rect.width/2),Math.round(rect.y+rect.height/2)]
    })()`)
    win.webContents.sendInputEvent({type:'mouseWheel',x:cx,y:cy,deltaY:120,deltaX:0,canScroll:true})
    await wait("by('crop-percent').textContent!=='100%'")
    await js("by('crop-reset').click()")
    await wait("by('crop-percent').textContent==='100%'")
    const expectedAvatar=await js("by('crop-preview').toDataURL('image/webp',.9)")
    await js("by('crop-apply').click()")
    await wait("$('#avatar-preview img')?.naturalWidth===192 && !$('#profile img')")
    if(await js("$('#avatar-preview img').src")!==expectedAvatar)throw Error('Avatar crop changed after confirmation')
    await js("by('save-display-name').click()")
    await wait("$('#profile img')?.naturalWidth===192")
    fs.unlinkSync(avatarFile)
    await reload()
    await wait("ready && $('#profile img')?.naturalWidth===192")
    await js("settings('account');by('account-summary').click();by('avatar-remove').click();by('save-display-name').click()")
    await wait("!!by('account-summary') && $('#profile .avatar').textContent===avatarLetter(info.user)")
    await js("by('close').click()")
    console.log('PASS local avatar preview, persistence and removal')
    await checkExit('dialog[open]',"manageLibrary('chat')")
    await checkExit('#effort-menu',"by('effort').click()")
    await checkExit('#model-menu',"by('model').click()")
    const modelCount=await js("models.length")
    try{
      await js("models.push(...Array.from({length:5},(_,i)=>({...model,id:'extra-'+i,name:'Extra '+i})))")
      await quickPick('model',1,true)
    }finally{await js(`models.length=${modelCount}`)}
    await quickPick('model',await js("models.findIndex(m=>m.id==='alternate')"))
    await wait("model.id==='alternate'")
    await quickPick('model',await js("models.findIndex(m=>m.id==='fixture')"))
    await wait("model.id==='fixture'")
    const currentIndex=await js("models.findIndex(m=>m.id==='fixture')")
    const direction=currentIndex===0?1:-1
    await wheelOneStep('model',direction,`model.id===models[${currentIndex+direction}].id`)
    await wheelOneStep('model',-direction,"model.id==='fixture'")
    await checkExit('.provider-dialog',"(async()=>{settings();await manageProviders();by('provider-new').click();by('provider-add').click()})()")
    await checkExit('dialog[open]','void 0')
    console.log('PASS stable exit layout for settings, library, model menu, provider and model editors')
    if(process.env.PI_LAYOUT_DIR)await require('./layout.cjs')(win,process.env.PI_LAYOUT_DIR)
    win.webContents.sendInputEvent({type:'mouseMove',x:360,y:200})
    await js(`window.tipFades=[]
      document.addEventListener('transitionrun',e=>{
        if(e.target.id==='tooltip'&&e.propertyName==='opacity')
          tipFades.push(e.target.matches(':popover-open')?'in':'out')
      },true)`)
    for(let i=0;i<3;i++){
      const point=await modePoint(i)
      const hover=async()=>{
        // Chromium can coalesce two consecutive moves into one. Commit the exit
        // before re-entering, including when reduced motion skips exit frames.
        win.focus()
        win.webContents.focus()
        win.webContents.sendInputEvent({type:'mouseMove',x:360,y:200})
        await js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))")
        win.webContents.sendInputEvent({type:'mouseMove',...point})
      }
      await hover()
      // Retry missed pointer moves only. Moving away during the 140 ms fade
      // restarts a correctly opened tooltip and adds a spurious exit/entry.
      const opened=`$('#tooltip:popover-open')?.textContent===modes[${i}][0]`
      await wait(opened,async()=>{if(!await js(opened))await hover()})
      await wait(`(()=>{
        const b=modeButtons[${i}],tip=$('#tooltip:popover-open')
        return b.querySelector('svg') && !b.textContent && tip?.textContent===modes[${i}][0] && getComputedStyle(tip).opacity==='1'
      })()`)
      if(i===1&&process.env.PI_LAYOUT_DIR){
        const preview=await win.webContents.capturePage({x:0,y:0,width:252,height:108})
        fs.writeFileSync(path.join(process.env.PI_LAYOUT_DIR,'mode-hover.png'),preview.toPNG())
      }
    }
    win.webContents.sendInputEvent({type:'mouseMove',x:360,y:200})
    await wait("!$('#tooltip:popover-open') && !by('tooltip').getClientRects().length")
    const fades=await js("tipFades.join(',')")
    if(fades!==(reduced?'':'in,out,in,out,in,out'))throw Error('Unexpected tooltip transitions: '+fades)
    await checkTip('#hide','收起侧栏 Ctrl+B')
    await js('theme(true)')
    await checkTip('#mode button:nth-of-type(2)','查阅')
    if(process.env.PI_LAYOUT_DIR){
      const shot=await win.webContents.capturePage({x:0,y:0,width:252,height:108})
      fs.writeFileSync(path.join(process.env.PI_LAYOUT_DIR,'dark-tip.png'),shot.toPNG())
    }
    await js('theme(false)')
    await checkTip('#hide','收起侧栏 Ctrl+B')
    if(process.env.PI_LAYOUT_DIR){
      const preview=await win.webContents.capturePage({x:0,y:0,width:252,height:108})
      fs.writeFileSync(path.join(process.env.PI_LAYOUT_DIR,'sidebar-tip.png'),preview.toPNG())
    }
    await checkTip('#add','添加附件')
    await checkTip('#send','发送 Enter')
    await checkTip('#user',await js('info.user'))
    if(!await js("$('#tooltip').getBoundingClientRect().bottom<$('#user').getBoundingClientRect().top"))throw Error('Tooltip did not flip')
    win.webContents.sendInputEvent({type:'mouseMove',x:360,y:200})
    await wait(`(()=>{
      const rail=$('aside'),row=by('new').getBoundingClientRect()
      const right=rail.getBoundingClientRect().right-parseFloat(getComputedStyle(rail).borderRightWidth)
      return Math.abs(row.left-(right-row.right))<0.1 && Math.abs(row.left-5)<=0.5
    })()`)
    await wait(`(()=>{
      const avatar=$('#profile .avatar').getBoundingClientRect()
      const assistant=$('#assistant .avatar').getBoundingClientRect()
      const line=getComputedStyle(by('profile'),'::before')
      const profile=by('profile').getBoundingClientRect(),rail=$('aside')
      const above=profile.top+parseFloat(line.top)-by('assistant').getBoundingClientRect().bottom
      const below=-parseFloat(line.top)-parseFloat(line.height)
      const right=rail.getBoundingClientRect().right-parseFloat(getComputedStyle(rail).borderRightWidth)
      if([above,below,right-profile.right,innerHeight-profile.bottom].some(gap=>Math.abs(gap-profile.left)>.1))return false
      if(assistant.left+assistant.width/2!==avatar.left+avatar.width/2||
        by('assistant-label').getBoundingClientRect().left!==by('user').getBoundingClientRect().left||
        by('assistant').offsetWidth!==by('profile').offsetWidth||
        getComputedStyle(by('assistant')).borderRadius!==getComputedStyle(by('profile')).borderRadius)return false
      const icons=Array.from(document.querySelectorAll('nav svg'),svg=>svg.getBoundingClientRect())
      const labelsAligned=Array.from(document.querySelectorAll('nav button')).every(button=>{
        const range=document.createRange()
        range.selectNodeContents(button.firstElementChild.nextSibling)
        return range.getBoundingClientRect().left===by('user').getBoundingClientRect().left
      })
      return labelsAligned && avatar.left===innerHeight-avatar.bottom && icons.length>0 &&
        icons.every(icon=>icon.left+icon.width/2===avatar.left+avatar.width/2)
    })()`)
    await wait("by('hide').getBoundingClientRect().left===8 && by('hide').getBoundingClientRect().top===8")
    await js("by('hide').click()")
    await wait("$('aside').inert && Math.abs($('aside').getBoundingClientRect().right)<1")
    await wait("by('show').getBoundingClientRect().left===8 && by('show').getBoundingClientRect().top===8")
    await checkTip('#search-collapsed','搜索会话 Ctrl+K')
    await js("by('search-collapsed').click()")
    await wait("modal.open && modal.classList.contains('chat-search') && document.activeElement===by('filter') && $('aside').inert")
    await js("by('close').click()")
    await wait("!modal.open && !modal.getAnimations().length")
    await checkTip('#new-collapsed','新对话 Ctrl+N')
    const beforeCollapsedNew=await js('chat.id')
    const newPoint=await js(`(()=>{const r=by('new-collapsed').getBoundingClientRect()
      return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}
    })()`)
    for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...newPoint,button:'left',clickCount:1})
    await wait(`ready && chat.id!==${JSON.stringify(beforeCollapsedNew)} && $('aside').inert && document.activeElement===input`)
    await js("by('show').click();by('hide').click();by('show').click()")
    await wait("!$('aside').inert && $('aside').getBoundingClientRect().left===0 && !document.getAnimations().length")
    for(let i=0;i<5;i++){
      try{
        const preview=await win.webContents.capturePage()
        fs.writeFileSync(path.join(process.env.PI_TEST_OUTPUT||'.','preview.png'),preview.toPNG())
        break
      }catch(e){
        if(i===4||!String(e).includes('UnknownVizError'))throw e
        await new Promise(resolve=>setTimeout(resolve,250))
      }
    }
    for(const dark of [true,false]){
      await js('theme('+dark+')')
      const colors=await js("['body','#box','aside'].map(s=>getComputedStyle($(s)).backgroundColor)")
      const palette=dark?['rgb(25, 25, 25)','rgb(48, 48, 48)','rgb(31, 31, 31)']:
        ['rgb(250, 249, 245)','rgb(255, 254, 250)','rgb(240, 239, 234)']
      if(colors.some((c,i)=>c!==palette[i]))throw Error('Unexpected desktop colors: '+colors)
      const surfaces=await js(`(()=>{
        const bg=node=>getComputedStyle(node).backgroundColor
        const row=el('div','question'),block=el('div','code-block'),off=el('span','toggle')
        const sample=el('div','')
        sample.hidden=true;sample.append(row,block,off);document.body.append(sample)
        try{return [modal,by('model-menu'),by('effort-menu'),row,block,off,by('mode-thumb')].map(bg)}
        finally{sample.remove()}
      })()`)
      const expectedSurfaces=dark?[36,41,21,41,31,85,48].map(n=>'rgb('+[n,n,n].join(', ')+')'):
        [palette[1],palette[1],palette[2],palette[2],palette[2],'rgb(114, 111, 104)',palette[1]]
      if(surfaces.some((c,i)=>c!==expectedSurfaces[i]))throw Error('Unexpected interface colors: '+surfaces)
      if(await js("getComputedStyle(by('mode')).backgroundColor")!==(dark?'rgb(21, 21, 21)':'rgb(226, 225, 219)'))throw Error('Mode track color mismatch')
      if(!await js("getComputedStyle(by('greeting-mark').firstElementChild).fill==='rgb(217, 119, 87)' && by('greeting-mark').getBBox().width>235"))throw Error('Greeting icon mismatch')
    }
    const endpoint=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'models.json'))).providers.fixture.baseUrl
    const providersPage="settings('services');Array.from(by('list').querySelectorAll('button')).find(b=>b.textContent.startsWith('模型服务')).click()"
    const outside=async()=>{
      await wait("!document.getAnimations().length")
      for(const type of ['mouseMove','mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:80,y:150,button:'left',clickCount:1})
    }
    const unsaved=async action=>{
      await wait("by('unsaved').open")
      await js(`$('#unsaved [value=${action}]').click()`)
      await wait("!by('unsaved').open && !by('unsaved').offsetHeight")
    }
    await js(providersPage)
    await wait("by('provider-new') && !$('[data-provider]')")
    await js("by('provider-new').click();by('provider-name').value='Draft'")
    await outside()
    await unsaved('return')
    await wait("modal.open && by('provider-name').value==='Draft'")
    await js("by('close').click()")
    await unsaved('save')
    await wait("modal.open && by('provider-name').value==='Draft' && $('.provider-status').textContent.includes('地址')")
    await js("by('provider-add').click();by('provider-id').value='draft-model'")
    await outside()
    await unsaved('discard')
    await wait("!$('.provider-dialog') && !$('#provider-models button') && modal.open")
    await outside()
    await unsaved('discard')
    await wait("!modal.open")
    await js(providersPage)
    await wait("by('provider-new') && !$('[data-provider]')")
    await js("by('provider-new').click()")
    if(!await js(`(()=>{
      const url=by('provider-url'),toggle=by('provider-suffix')
      if(url.value||url.placeholder!=='https://api.openai.com'||toggle.ariaChecked!=='true')return false
      toggle.click()
      if(url.value||url.placeholder!=='https://api.openai.com/v1')return false
      url.value='https://example.org/proxy'
      $('#provider-protocol [value=gemini]').click()
      toggle.click()
      const ok=url.value==='https://example.org/proxy'&&toggle.textContent.includes('/v1beta')
        &&toggle.getBoundingClientRect().left>=url.getBoundingClientRect().right
      $('#provider-protocol [value=gpt]').click()
      url.value=''
      return ok
    })()`))throw Error('API suffix control or placeholder mismatch')
    await dragSlider('#provider-api .segments',1)
    await dragSlider('#provider-protocol .segments',2)
    await dragSlider('#provider-protocol .segments',0)
    await dragSlider('#provider-api .segments',0)
    await wait("!document.getAnimations().length")
    const fold=await js(`(()=>{
      const row=by('provider-api'),height=()=>row.offsetHeight
      const choose=value=>by('provider-protocol').querySelector('[value='+value+']').click()
      const full=height()
      choose('claude')
      const anim=row.getAnimations().find(a=>a.transitionProperty==='grid-template-rows')
      if(anim){
        anim.pause()
        anim.currentTime=anim.effect.getTiming().duration/3
      }
      const mid=height()
      choose('gpt')
      height()
      choose('gemini')
      return {full,mid,animated:!!anim}
    })()`)
    if(!fold.full||fold.animated===reduced||(reduced?fold.mid!==0:fold.mid<=0||fold.mid>=fold.full))
      throw Error('Protocol fold mismatch '+JSON.stringify(fold))
    await wait("by('provider-api').inert && !by('provider-api').offsetHeight")
    await js("$('#provider-protocol [value=gpt]').click()")
    await wait("!by('provider-api').inert && by('provider-api').offsetHeight==="+fold.full)
    await js(`by('provider-name').value='Local';by('provider-url').value='${endpoint}';by('provider-key').value='demo-secret';by('provider-fetch').click()`)
    await wait("$('.remote-models input')!=null")
    if(!await js("Array.from(document.querySelectorAll('.provider-dialog input[type=checkbox]')).every(b=>b.parentElement.getBoundingClientRect().right-b.getBoundingClientRect().right<12)"))throw Error('Expected right aligned checkboxes')
    await js("$('.provider-dialog input[type=checkbox]').click()")
    if(!await js("document.querySelectorAll('.remote-models input:checked').length===2"))throw Error('Select all failed')
    await js("$('.provider-dialog input[type=checkbox]').click()")
    await js("$('.remote-models input').click();$('.provider-dialog .primary').click()")
    await wait("!$('.provider-dialog')")
    await js("by('provider-add').click();by('provider-id').value='gpt-6.3-astra';by('provider-id').dispatchEvent(new Event('input'))")
    await wait("by('model-name').value==='GPT-6.3 Astra' && by('context-window').value==='1050000' && by('max-tokens').value==='128000'")
    await js("by('max-tokens').value=64000;by('max-tokens').dispatchEvent(new Event('input'));by('provider-id').value='proxy/gpt-6.3-astra';by('provider-id').dispatchEvent(new Event('input'))")
    await wait("$('.catalog-match small').textContent.includes('待确认') && by('context-window').value==='128000'")
    await js("$('.catalog-match button').click()")
    await wait("by('context-window').value==='1050000' && by('max-tokens').value==='64000' && by('provider-id').value==='proxy/gpt-6.3-astra' && $('.model-level [value=low]').ariaPressed==='true' && !$('.model-level [value=minimal]')")
    await js("by('model-advanced').previousElementSibling.click()")
    await wait("by('model-rule').textContent.includes('已确认相似模型') && by('model-rematch').offsetHeight>0")
    await wait("$('.model-level [value=off]').hidden")
    await checkSettingsColumns(1,1)
    await js("by('context-window').value=100000;by('model-rematch').click()")
    await wait("!by('model-rematch').hasAttribute('aria-busy') && by('context-window').value==='1050000' && by('max-tokens').value==='64000' && by('model-rule').textContent.includes('gpt-6.3-astra')")
    await js("by('provider-id').value='openai/gpt-5.5';by('provider-id').dispatchEvent(new Event('input'));by('model-rematch').click()")
    await wait("by('model-rule').textContent.includes('忽略厂商前缀') && by('model-name').value==='GPT-5.5' && by('max-tokens').value==='64000'")
    await wait("!$('.model-level [value=off]').hidden")
    await js("by('provider-id').value='';by('provider-id').dispatchEvent(new Event('input'))")
    await wait("by('model-rematch').disabled && by('model-rule').textContent.includes('等待输入')")
    await js("$('.provider-dialog').close()")
    await wait("!$('.provider-dialog')")
    console.log('PASS model catalog suggestions, manual overrides and Low')
    await js("by('provider-add').click();by('provider-id').value='custom-model';by('model-name').value='Custom'")
    const checkFold=async(selector,trigger,property)=>{
      const animated=await js(`(()=>{
        const node=$('${selector}')
        void node.offsetHeight
        ${trigger}
        return node.getAnimations({subtree:true}).some(a=>a.transitionProperty==='${property}')
      })()`)
      if(animated===reduced)throw Error('Unexpected fold motion '+selector)
    }
    await checkFold('#model-advanced',"by('model-advanced').previousElementSibling.click()",'grid-template-rows')
    await wait("by('model-advanced').offsetHeight>0 && !by('model-advanced').getAnimations({subtree:true}).length")
    await dragSlider('.model-api .segments',2)
    if(!await js(`(()=>{
      const buttons=[...document.querySelectorAll('.model-level button')]
      return buttons.length===6&&!$('.model-level input')&&buttons.every(b=>{
        const r=b.getBoundingClientRect(),s=b.firstChild.getBoundingClientRect()
        return b.offsetTop===buttons[0].offsetTop&&b.scrollWidth<=b.clientWidth&&
          Math.abs(r.left+r.right-s.left-s.right)<2&&Math.abs(r.top+r.bottom-s.top-s.bottom)<2
      })
    })()`))throw Error('Expected six centered effort buttons on one row')
    await js("document.querySelectorAll('.model-level [aria-pressed=true]').forEach(b=>b.click());$('.provider-dialog .primary').click()")
    await wait("$('.provider-dialog .provider-status')?.textContent.includes('至少选择')")
    await js("$('.model-level [value=medium]').click();$('.model-level [value=high]').click()")
    await js("$('.provider-dialog .primary').click()")
    await wait("!$('.provider-dialog')")
    await outside()
    await unsaved('save')
    await wait("ready && !modal.open && models.some(m=>m.id==='remote-model') && models.some(m=>m.id==='custom-model') && !models.some(m=>m.id==='ignored')")
    await js(providersPage)
    await wait("!!$('[data-provider]')")
    await checkSettingsColumns(2)
    await js("$('[data-provider]').click()")
    await checkSettingsColumns(3)
    await js("by('provider-suffix').click();by('provider-suffix').click();by('provider-name').value='Edited';by('provider-name').value='Local'")
    await outside()
    await wait("!modal.open && !by('unsaved').open")
    await js(providersPage)
    await wait("!!$('[data-provider]')")
    console.log('PASS outside click, unsaved return, discard, validation, save and reverted edits')
    if(fs.readFileSync(path.join(app.getPath('userData'),'providers.json'),'utf8').includes('demo-secret'))throw Error('Plaintext key')
    const custom=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'providers.json'),'utf8'))[0].models[1]
    if(custom.api!=='responses'||custom.supportedLevels.join()!=='medium,high'||custom.name!=='Custom')throw Error('Advanced model settings')
    await js("$('.provider-rows [role=switch]').click()")
    await wait("ready && !models.some(m=>m.id==='remote-model') && $('[data-provider]')")
    await js("$('[data-provider]').click();by('provider-remove').click();by('provider-remove').click()")
    await wait("ready && by('provider-new') && !$('[data-provider]')")
    await js("by('close').click()")
    const updates="settings('account');Array.from(by('list').querySelectorAll('button')).find(b=>b.textContent.startsWith('检查更新')).click()"
    await js(updates)
    await wait("by('update-message')?.textContent.includes('已是最新版本') && by('autoCheck').ariaChecked==='true' && by('autoUpdate').ariaChecked==='false'")
    if(await js('updateState.version')!==require('../package.json').version)throw Error('Incorrect app version')
    await checkSettingsColumns(2)
    await dragSlider('#update-frequency',2)
    for(const days of [0,1,7,3]){
      await js(`$('#update-frequency [data-days="${days}"]').click()`)
      await wait(`updateState.intervalDays===${days} && $('#update-frequency [aria-pressed=true]').dataset.days==='${days}'`)
    }
    await js("by('autoCheck').click();by('autoUpdate').click()")
    await wait("!updateState.autoCheck && updateState.autoUpdate && !$('#update-frequency button:enabled')")
    await wait("!$('#update-frequency').closest('.fold-region').offsetHeight")
    await js("by('back').click();by('close').click()")
    const manage="manageFeatures()"
    await js(manage)
    await wait("modal.open && by('feature-recent').ariaChecked==='true'")
    if(await js("!!$('#tips,#feature-tips')"))throw Error('Retired home shortcuts still present')
    const pickerCounts=(model,assistant)=>`features.pickerRows('modelRows')===${model}&&features.pickerRows('assistantRows')===${assistant}`
    await wait(pickerCounts(5,5)+" && !modal.getAnimations({subtree:true}).length")
    const pickerDrawer="by('options-picker-counts')"
    const togglePickerDrawer="by('value-picker-counts').click()"
    await wait(`${pickerDrawer}.inert && !${pickerDrawer}.offsetHeight && by('summary-picker-counts').textContent==='模型 / 助手同时显示的数量'`)
    await checkDrawerValue('picker-counts','5 / 5')
    await js(togglePickerDrawer)
    await wait(`!${pickerDrawer}.inert && ${pickerDrawer}.offsetHeight>0`)
    await wait("by('reset-modelRows').disabled && by('reset-assistantRows').disabled")
    await js("by('feature-modelRows').lastElementChild.click();by('feature-assistantRows').lastElementChild.click()")
    await checkDrawerValue('picker-counts','10 / 10')
    await js("by('feature-modelRows').firstElementChild.click();by('feature-assistantRows').firstElementChild.click()")
    await checkDrawerValue('picker-counts','1 / 1')
    await js("by('reset-features').click()")
    await checkDrawerValue('picker-counts','5 / 5')
    await dragSlider('#feature-modelRows',6,pickerCounts(5,5)+" && by('value-picker-counts').textContent==='7 / 5'")
    await wait(pickerCounts(7,5)+" && !by('reset-features').disabled")
    await js("by('feature-assistantRows').children[2].click()")
    await wait(pickerCounts(7,3)+" && by('value-picker-counts').textContent==='7 / 3'")
    await js("by('reset-modelRows').click()")
    await wait(pickerCounts(5,3)+" && by('reset-modelRows').disabled && !by('reset-assistantRows').disabled && by('value-picker-counts').textContent==='5 / 3'")
    await js("by('feature-modelRows').children[6].click();by('reset-assistantRows').click()")
    await wait(pickerCounts(7,5)+" && !by('reset-modelRows').disabled && by('reset-assistantRows').disabled && !by('options-picker-counts').inert")
    await js("by('feature-assistantRows').children[2].click()")
    await js(togglePickerDrawer)
    await wait(`${pickerDrawer}.inert && !${pickerDrawer}.offsetHeight`)
    if(process.env.PI_FEATURE_PREVIEW==='1'){
      await js('document.activeElement.blur()')
      await new Promise(r=>setTimeout(r,350))
      const rect=await js('JSON.parse(JSON.stringify(modal.getBoundingClientRect()))')
      const page=await win.webContents.capturePage({x:Math.floor(rect.x)-10,y:Math.floor(rect.y)-10,width:Math.ceil(rect.width)+20,height:Math.ceil(rect.height)+20})
      fs.writeFileSync('features-preview.png',page.toPNG())
    }
    // Each mode preference is acknowledged by the main process before the next click.
    for(const id of await js('features.catalog.map(f=>f.id)')){
      const feature="features.enabled('"+id+"')"
      const before=await js(feature)
      await js("by('feature-"+id+"').click()")
      await wait(feature+"!=="+before)
    }
    await wait("!document.body.classList.contains('motion') && !document.getAnimations().length")
    await js('tipFades.length=0')
    await checkTip('#close','关闭')
    win.webContents.sendInputEvent({type:'mouseMove',x:360,y:200})
    await wait("!$('#tooltip:popover-open') && !by('tooltip').getClientRects().length")
    if(await js('tipFades.length'))throw Error('Tooltip animated with motion disabled')
    await wait("by('history-list').hidden && by('add').hidden && document.body.matches(':not(.hide-copy):not(.hide-code-copy):not(.syntax):not(.line-numbers)')")
    await js("addFiles([new File(['abc'],'file.txt')])")
    if(!await js("!files.length && input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',cancelable:true}))"))throw Error('Disabled inputs still active')
    await reload()
    await wait("ready && model.provider==='fixture' && features.catalog.every(f=>features.enabled(f.id)!==f.defaultOn)")
    await wait(pickerCounts(7,3))
    if(!await js(`(()=>{
      const answer=el('div','answer')
      const source='~~~js\\nconst x=1\\n'+'x'.repeat(300)
      markdown(answer,source)
      const fold=answer.querySelector('.code-fold'),body=answer.querySelector('.code-body'),region=answer.querySelector('.code-region')
      if(region.inert||!body.classList.contains('wrapped'))return false
      markdown(answer,source+'\\nthird'.repeat(100))
      if(!region.inert||fold.ariaExpanded!=='false'||fold.parentElement.dataset.lines!=='102')return false
      fold.click()
      markdown(answer,source+'\\nthird\\nfourth\\n~~~')
      return !region.inert&&fold.ariaExpanded==='true'&&body.dataset.count==='4'
    })()`))throw Error('Code wrap or smart folding, persistence or manual override')
    await wait("!updateState.autoCheck && updateState.autoUpdate && updateState.intervalDays===3")
    await js(updates)
    await wait("by('autoCheck').ariaChecked==='false' && by('autoUpdate').ariaChecked==='true' && updateState.phase==='current'")
    await js("by('autoCheck').click();by('autoUpdate').click();by('update-action').click()")
    await wait("updateState.autoCheck && !updateState.autoUpdate && updateState.phase==='current' && $('#update-frequency [aria-pressed=true]:enabled').dataset.days==='3'")
    if(!await js("$('#update-frequency').closest('.fold-region').offsetHeight>0 && !$('#update-frequency').closest('.fold-region').getAnimations().length"))throw Error('Disabled frequency motion')
    await js("by('back').click();by('close').click()")
    console.log('PASS manual update check and independent update preferences across reload')
    await js(manage)
    await js("by('reset-features').click()")
    await wait(pickerCounts(5,5)+" && [...document.querySelectorAll('.picker-count [aria-pressed=true]')].map(b=>b.value).join()==='5,5'")
    await js("by('back').click()")
    await wait("by('heading').textContent==='设置' && !by('add').hidden && !by('history-list').hidden")
    await js("by('close').click();by('model').click()")
    await wait("$('#model-menu:popover-open') && !modal.open && !modelMenu.getAnimations().length && document.activeElement===modelFilter")
    if(!await js(`(()=>{
      const menu=modelMenu.getBoundingClientRect(),button=by('model').getBoundingClientRect()
      return Math.abs(menu.bottom+8-button.top)<1 && Math.abs(menu.right-button.right)<1 &&
        menu.top>=38 && !modelMenu.textContent.includes('配置模型服务') &&
        modelList.querySelectorAll('button').length===models.length && !!modelList.querySelector('[aria-current]')
    })()`))throw Error('Model menu anchor or contents mismatch')
    await js("modelFilter.value='alternate';modelFilter.dispatchEvent(new Event('input'))")
    await wait("modelList.querySelectorAll('button').length===1")
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'})
    win.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'})
    await wait("ready && model.id==='alternate' && !modal.open")
    await reload()
    await wait("ready && model.provider==='fixture' && model.id==='alternate'")
    await wait("by('effort').hidden&&by('effort').disabled&&!by('effort').offsetWidth&&!by('effort-track').childElementCount")
    const modelFile=path.join(app.getPath('userData'),'models.json')
    const config=fs.readFileSync(modelFile,'utf8')
    const limited=JSON.parse(config)
    limited.providers.fixture.models.pop()
    fs.writeFileSync(modelFile,JSON.stringify(limited))
    await js('openChat()')
    await wait("ready && model.id==='fixture' && by('notice').textContent.includes('不可用')")
    fs.writeFileSync(modelFile,config)
    await js('openChat()')
    await wait("ready && model.id==='alternate' && !by('notice').textContent")
    const streamOK=await js(`(async()=>{
      const answer=el('div','answer'),fade=motion.streamFade()
      const push=text=>{markdown(answer,text);fade(answer)}
      article.append(answer)
      try{
        push('**第一**')
        await new Promise(resolve=>setTimeout(resolve,340))
        push('**第一**句话👩‍💻')
        const spans=Array.from(answer.querySelectorAll('p>span'))
        if(document.body.classList.contains('motion')){
          if(spans.length!==1||spans[0].textContent!=='句话👩‍💻')return false
          const animation=spans[0].getAnimations()[0]
          if(!animation||animation.effect.getTiming().duration!==180)return false
        }else if(spans.length)return false
        push('**第一**句话👩‍💻。')
        if(answer.querySelector('strong span')||answer.textContent.trim()!=='第一句话👩‍💻。')return false
        push('**第一**句话👩‍💻。'+'**长文本** 与行内元素 '.repeat(100))
        if(answer.querySelectorAll('.stream-fade').length>12)return false
        await new Promise(resolve=>setTimeout(resolve,340))
        return !answer.querySelector('.stream-fade')
      }finally{answer.remove()}
    })()`)
    if(!streamOK)throw Error('Streaming text fade mismatch')
    await js(`(async()=>{
      const saved={live,stream,output}
      const answer=live=el('div','answer')
      article.append(answer)
      try{
        stream='~~~js\\nconst value = 1;'
        output=streamOutput(live)
        output.schedule()
        const pre=live.querySelector('pre'),wrap=live.querySelector('.code-wrap')
        if(!pre||pre.querySelector('.hljs-keyword'))throw Error('First chunk or deferred highlighting')
        wrap.click()
        for(const delta of ['\\n','const',' next',' = 2;','\\n~~~']){stream+=delta;output.schedule()}
        if(pre.textContent.includes('next'))throw Error('Deltas were not batched')
        output.finish()
        if(output||!wrap.isConnected||wrap.ariaPressed!=='true'||!pre.querySelector('.hljs-keyword')||
          pre.querySelectorAll('.line-start').length!==2||pre.textContent!=='const value = 1;\\nconst next = 2;\\n')
          throw Error('Final flush lost code, highlighting or wrap')
        stream='恢复的文字'
        output=streamOutput(live,true)
        if(live.querySelector('.stream-fade'))throw Error('Replayed restored text')
        stream+='，新文字'
        output.schedule()
        if(document.body.classList.contains('motion')&&live.querySelector('.stream-fade')?.textContent!=='，新文字')
          throw Error('Restored stream faded old content')
        stream+='，稍后显示'
        output.schedule()
        await new Promise(resolve=>setTimeout(resolve,100))
        if(live.textContent.trim()!==stream)throw Error('Missing timed flush')
        output.finish()
        stream='~~~js\\nfirst\\nsecond\\nthird'
        output=streamOutput(live)
        output.schedule()
        live.querySelector('.code-wrap').click()
        await new Promise(resolve=>setTimeout(resolve,340))
        if(live.querySelector('pre').textContent!=='first\\nsecond\\nthird\\n'||
          live.querySelectorAll('.line-start').length!==3)throw Error('Wrap during fade lost lines')
        output.finish()
      }finally{
        output?.cancel()
        answer.remove()
        ;({live,stream,output}=saved)
      }
    })()`)
    console.log('PASS bounded text fades, batched streaming, final flush, code wrap and resume')
    const syntaxOK=await js(`(()=>{
      const answer=el('div','answer'),fade=motion.streamFade()
      article.append(answer)
      try{
        const push=text=>{markdown(answer,text);fade(answer)}
        push('~~~py\\ndef greet(name):')
        if(answer.querySelector('.code-body').dataset.lines!=='1')return false
        push('~~~py\\ndef greet(name):\\n    return "你好" # greeting\\n~~~')
        if(answer.querySelector('.code-body').dataset.lines!=='1\\n2')return false
        if(!answer.querySelector('.hljs-keyword')||!answer.querySelector('.hljs-string')||
           !answer.querySelector('.hljs-comment')||answer.querySelector('pre').textContent!=='def greet(name):\\n    return "你好" # greeting\\n')return false
        markdown(answer,'~~~HTML\\n<img src="example">\\n~~~\\n\\n~~~ps1\\nWrite-Host "ok"\\n~~~\\n\\n~~~unknown\\nconst a = 42\\n~~~')
        const [html,ps,unknown]=answer.querySelectorAll('pre')
        return !html.querySelector('img')&&!!html.querySelector('.hljs-name')&&
          !!ps.querySelector('.hljs-string')&&!unknown.querySelector('span')
      }finally{answer.remove()}
    })()`)
    if(!syntaxOK)throw Error('Code syntax highlighting, language fallback or streaming mismatch')
    const watchSessionEntries=()=>js(`window.sessionEntries=[]
      window.recordEntry=e=>{
        if(e.propertyName==='height' && e.target.matches('.recent-row.session-motion:not([hidden])'))
          sessionEntries.push(e.target.parentElement.id||'project')
      }
      by('history-list').addEventListener('transitionrun',recordEntry)`)
    const checkSessionEntries=async expected=>{
      await wait("!by('history-list').getAnimations({subtree:true}).some(a=>a.transitionProperty==='height')")
      const entries=await js("by('history-list').removeEventListener('transitionrun',recordEntry);sessionEntries.sort().join(',')")
      if(entries!==(reduced?'':expected))throw Error('Session entries: '+entries+' expected '+expected)
    }
    await watchSessionEntries()
    const composerBefore=await js(`(()=>{
      input.value='test'
      const {left,top,right,bottom}=by('box').getBoundingClientRect()
      submit()
      return {left,top,right,bottom}
    })()`)
    const composerStable=`(()=>{
      const box=by('box'),rect=box.getBoundingClientRect()
      return Object.entries(${JSON.stringify(composerBefore)}).every(([edge,n])=>Math.abs(rect[edge]-n)<.1)
        && !box.getAnimations().some(a=>a.effect.getKeyframes().some(k=>k.translate))
    })()`
    if(!await js(composerStable))throw Error('Composer moved on first send')
    await wait("!busy && article.innerText.includes('Hello Pi')")
    await wait("call('history').then(rows=>$('.turn-duration')?.textContent===elapsedLabel(rows.at(-1).timestamp+rows.at(-1).durationMs-rows.find(m=>m.role==='user').timestamp))")
    await wait("!by('box').getAnimations().length && by('box').getBoundingClientRect().bottom<=innerHeight")
    if(!await js(composerStable))throw Error('Composer moved after first reply')
    await checkSessionEntries('recent')
    await wait("by('recent').childElementCount===1 && $('#recent .selected')?.textContent==='test'")
    await checkDrag('.answer p',true)
    await checkTip('.answer button','复制回答')
    // Exercise the real copy IPC without overwriting the user's clipboard.
    const {clipboard}=require('electron'),write=clipboard.writeText
    const code='  if (a < b && b > 0) {\n\t'+ 'x'.repeat(200)+'\n}\n\n'+'// 行\n'.repeat(80)
    const sample='行内 `text`\n\n~~~js\n'+code+'~~~\n\n~~~\nsecond\n~~~\n\n'+'段落\n\n'.repeat(80)
    let copied
    try{
      clipboard.writeText=value=>{copied=value}
      await js(`article.append(el('div','answer'));markdown(article.lastChild,${JSON.stringify(sample)})`)
      const ok=await js(`(()=>{
        const answer=article.lastChild,blocks=answer.querySelectorAll('.code-block')
        if(blocks.length!==2)return false
        const [block,second]=blocks,bar=block.querySelector('.code-toolbar'),button=bar.querySelector('.code-copy'),pre=block.querySelector('pre')
        const body=pre.parentElement,gutter=()=>pre.getBoundingClientRect().left-body.getBoundingClientRect().left
        const width=gutter()
        if(width<20||body.dataset.lines!==Array.from({length:84},(_,i)=>i+1).join('\\n')||
           second.querySelector('.code-body').dataset.lines!=='1'||messageRanges(answer,/84/g).length)return false
        const selection=getSelection()
        selection.selectAllChildren(body)
        const selected=selection.toString()
        selection.removeAllRanges()
        if(selected.trimEnd()!==${JSON.stringify(code.trimEnd())})return false
        document.body.classList.remove('line-numbers')
        const hidden=gutter()===0
        document.body.classList.add('line-numbers')
        if(!hidden||gutter()!==width)return false
        const keyword=pre.querySelector('.hljs-keyword')
        if(keyword?.textContent!=='if'||second.querySelector('.hljs-keyword'))return false
        const color=()=>getComputedStyle(keyword).color,initial=color()
        document.body.classList.toggle('dark')
        const alternate=color()
        document.body.classList.toggle('dark')
        document.body.classList.remove('syntax')
        const plain=color()
        document.body.classList.add('syntax')
        if(initial===alternate||initial===plain||plain!==getComputedStyle(pre).color)return false
        if(bar.ariaLabel!=='JavaScript'||second.querySelector('.code-toolbar').ariaLabel!=='纯文本'||
           messageRanges(answer,/JavaScript/g).length)return false
        const top=feed.getBoundingClientRect().top
        feed.scrollTop+=block.getBoundingClientRect().top-top+120
        pre.scrollLeft=100
        markdown(answer,${JSON.stringify(sample+'新增内容')})
        const r=button.getBoundingClientRect(),header=bar.getBoundingClientRect()
        if(Math.abs(header.top-top)>1||Math.abs(header.left-block.getBoundingClientRect().left)>1||
           !getComputedStyle(bar,'::before').content.includes('JavaScript'))return false
        if(!button.isConnected||!keyword.isConnected||button.ariaLabel!=='复制代码'||pre.scrollLeft<90||gutter()!==width||
           Math.abs(r.top-top-8)>1||Math.abs(block.getBoundingClientRect().right-r.right-8)>1)return false
        const wrap=bar.querySelector('.code-wrap')
        if(wrap.nextElementSibling!==button||wrap.ariaPressed!=='false')return false
        wrap.click()
        markdown(answer,${JSON.stringify(sample+'流式更新')})
        const starts=pre.querySelectorAll('.line-start'),height=parseFloat(getComputedStyle(pre).lineHeight)
        if(wrap.ariaPressed!=='true'||second.querySelector('.code-wrap').ariaPressed!=='false'||
           pre.scrollWidth>pre.clientWidth+1||starts.length!==84||
           starts[2].getBoundingClientRect().top-starts[1].getBoundingClientRect().top<1.9*height||
           starts[10].getBoundingClientRect().height>height+1)return false
        selection.selectAllChildren(body)
        const wrappedText=selection.toString()
        selection.removeAllRanges()
        if(wrappedText!==selected)return false
        const fold=bar.querySelector('.code-fold'),region=block.querySelector('.code-region')
        if(fold.nextElementSibling!==wrap||features.foldLines!==50||features.enabled('codeFold'))return false
        fold.click()
        if(!region.inert||bar.dataset.lines!=='84'||second.querySelector('.code-region').inert)return false
        button.click()
        locateMessage('a < b')
        if(region.inert||fold.ariaExpanded!=='true'||region.offsetHeight<100||region.getAnimations().length)return false
        CSS.highlights.delete('search-hit')
        wrap.click()
        if(pre.scrollWidth<=pre.clientWidth)return false
        feed.scrollTop+=block.getBoundingClientRect().bottom-top+8
        return bar.getBoundingClientRect().bottom<=top && second.querySelector('.code-toolbar').getBoundingClientRect().top>=top
      })()`)
      if(!ok)throw Error('Code copy button position or streaming continuity')
      await wait("$('.code-copy').ariaLabel==='已复制'")
      if(copied!==code.slice(0,-1))throw Error('Code copy lost whitespace or included other content')
      await js("article.lastChild.querySelectorAll('.code-copy')[1].click()")
      await wait("article.lastChild.querySelectorAll('.code-copy')[1].ariaLabel==='已复制'")
      if(copied!=='second')throw Error('Wrong code block copied')
      const foldMotion=await js(`(async()=>{
        const block=article.lastChild.querySelector('.code-block'),button=block.querySelector('.code-fold')
        const region=block.querySelector('.code-region'),body=block.querySelector('.code-body')
        const enabled=document.body.classList.contains('motion')
        block.scrollIntoView({block:'start'})
        const full=region.offsetHeight
        const moving=()=>region.getAnimations().some(a=>a.transitionProperty==='grid-template-rows')
        const settle=()=>Promise.allSettled([...region.getAnimations(),...body.getAnimations()].map(a=>a.finished))
        try{
          button.click()
          if(!region.inert||moving()!==enabled)return false
          await settle()
          if(region.offsetHeight||getComputedStyle(body).opacity!=='0')return false
          const bar=block.querySelector('.code-toolbar').getBoundingClientRect()
          const copy=block.querySelector('.code-copy').getBoundingClientRect()
          if(Math.abs(copy.top-bar.top-(bar.bottom-copy.bottom))>.1||
             Math.abs(copy.top-bar.top-(bar.right-copy.right))>.1)return false
          button.click()
          if(region.inert||moving()!==enabled)return false
          await settle()
          if(region.offsetHeight!==full||getComputedStyle(body).opacity!=='1')return false
          button.click()
          await new Promise(requestAnimationFrame)
          button.click()
          await settle()
          if(region.inert||region.offsetHeight!==full)return false
          button.click()
          document.body.classList.remove('motion')
          if(region.offsetHeight||moving()||body.getAnimations().length)return false
          button.click()
          return region.offsetHeight===full&&!moving()&&!body.getAnimations().length
        }finally{motion.sync()}
      })()`)
      if(!foldMotion)throw Error('Code fold motion, reversal or reduced motion mismatch')
    }finally{
      clipboard.writeText=write
      await js("article.lastChild.remove();bottom()")
    }
    console.log('PASS sticky code toolbar, wrap defaults, line numbers, copy, streaming and independent blocks')
    await js("chooseModel(models.find(m=>m.id==='fixture'))")
    await wait("ready && input.placeholder==='回复 Pi Local…'")
    await js("chooseModel(models.find(m=>m.id==='alternate'))")
    await wait("ready && input.placeholder==='回复 Second Local…'")
    await js('openChat()')
    await wait("ready && model.id==='alternate'")
    await js("by('model').click();modelList.querySelectorAll('button')[models.findIndex(m=>m.id==='fixture')].click()")
    await wait("ready && model.id==='fixture'")
    await js("by('effort').click()")
    await wait("Array.from(document.querySelectorAll('#effort-track button'),b=>b.value).join()==='max,xhigh,high,medium,low,off'")
    await dragSlider('#effort-track .segments.vertical',0)
    await wait("model.thinkingLevel==='max' && by('effort').textContent==='Max'")
    await js("by('effort-menu').hidePopover()")
    await quickPick('effort',1,true)
    if(!await js("model.thinkingLevel==='max'"))throw Error('Cancelled effort changed')
    await wheelOneStep('effort',-1,"model.thinkingLevel==='max'")
    await wheelOneStep('effort',1,"model.thinkingLevel==='xhigh'")
    await wheelOneStep('effort',-1,"model.thinkingLevel==='max'")
    await quickPick('effort',1)
    await wait("model.thinkingLevel==='xhigh'")
    await quickPick('effort',0)
    await wait("model.thinkingLevel==='max'")
    // Explicit mode defaults govern fresh chats. Existing sessions keep their own choices.
    await js("preferencesUI.save(0,{effort:'max'})")
    await reload()
    await wait("ready && model.thinkingLevel==='max'")
    await js("by('recent').querySelector('button').click()")
    await wait("ready && article.innerText.includes('Hello Pi') && model.id==='alternate'")
    await wait("!!$('.final-answer .finished-time') && !!$('.sent-time')")
    await wait("input.placeholder==='回复 Second Local…'")
    await watchSessionEntries()
    if(!await js("input.value='slow';submit();status.textContent==='Second Local 正在思考…'"))throw Error('Wrong assistant name')
    await wait("busy && stream.includes('Hello') && !live.querySelector('.message-actions,.turn-duration')")
    if(!await js("modeButtons.every(b=>!b.disabled)"))throw Error('Mode controls disabled while streaming')
    await js("by('send').click()")
    await wait('!busy && !article.querySelector(".tool-running")')
    await checkSessionEntries('')
    await checkDrag('#mode button',false,await js("modeButtons[0].offsetWidth"))
    await wait("ready && chat.mode===1 && modeButtons[1].ariaChecked==='true'")
    if(!await js("model.id==='fixture'"))throw Error('History changed the preferred model')
    const selectLocal=async id=>{
      await js(`by('model').click();modelList.querySelectorAll('button')[models.findIndex(m=>m.id==='${id}')].click()`)
      await wait(`ready && model.id==='${id}'`)
    }
    await selectLocal('alternate')
    await wait("!visibleChats().length && !by('recent').children.length")
    await js("input.value='review draft';addFiles([new File(['review'],'review.txt',{type:'text/plain'})])")
    await wait("files.length===1")
    await clickMode(2)
    await wait("ready && chat.mode===2 && !confirmation.open && !input.value && !files.length && !visibleChats().length")
    if(!await js("model.id==='fixture'"))throw Error('Review preference leaked into coding')
    await selectLocal('coding')
    await js("modeButtons[2].click()")
    if(await js('confirmation.open'))throw Error('Active mode reopened')
    await js("by('hide').click()")
    await clickMode(0)
    await wait("ready && chat.mode===0 && modeButtons[0].ariaChecked==='true' && !input.value && !files.length && chat.title==='test'")
    if(!await js("model.id==='alternate'"))throw Error('Chat session model lost on resume')
    await js("modeButtons[0].focus()")
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'})
    win.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'})
    await wait("ready && chat.mode===1 && document.activeElement===modeButtons[1] && input.value==='review draft' && files[0]?.name==='review.txt'")
    if(!await js("model.id==='alternate'"))throw Error('Review preference lost')
    await js("by('show').click()")
    await clickMode(2)
    await wait("ready && chat.mode===2 && !confirmation.open")
    if(!await js("model.id==='coding'"))throw Error('Coding preference lost')
    await js('theme(false)')
    const filterChats=value=>js(`by('filter').value=${JSON.stringify(value)};by('filter').dispatchEvent(new Event('input'))`)
    if(await js("call('search','Hello Pi').then(h=>h.length)"))throw Error('Cross-mode content leak')
    await clickMode(0)
    await wait("ready && chat.mode===0 && visibleChats().length===1")
    await js("input.value='draft'")
    await js("by('search').click()")
    await wait("modal.open && document.activeElement===by('filter') && !by('list').childElementCount")
    await filterChats('  Te  ')
    await wait("$('#list .row span>mark')?.textContent==='te' && by('list').querySelectorAll('button').length===1 && !$('#list [aria-label=删除会话]')")
    await filterChats('heLLo pI')
    await wait("$('.search-snippet mark')?.textContent==='Hello Pi' && by('list').querySelectorAll('.row').length===1")
    await filterChats('slow')
    await wait("$('.search-snippet mark')?.textContent==='slow'")
    await filterChats('.*[')
    await wait("by('list').textContent==='暂无结果'")
    await filterChats('不存在的会话')
    await wait("by('list').textContent==='暂无结果'")
    await filterChats('   ')
    await wait("!by('list').childElementCount")
    await filterChats('test')
    await wait("!!$('#list .row')")
    await filterChats('')
    await wait("!by('list').childElementCount")
    await js("by('close').click();manageLibrary('chat')")
    await wait("!modal.getAnimations({subtree:true}).length")
    const libraryButton=async label=>{
      await wait("!modal.getAnimations({subtree:true}).length")
      await js(`by('list').querySelector('[aria-label="${label}"]').click()`)
    }
    await libraryButton('删除会话')
    const popAction=async(label,accept=true)=>{
      await wait(`!confirmation.open && $('#popconfirm:popover-open .pop-actions button:last-child')?.textContent==='${label}'`)
      if(!await js("document.activeElement===$('#popconfirm .pop-actions button')"))throw Error('Popconfirm initial focus')
      // The entrance now moves and scales the box. Check its final anchor gap
      // after the transform settles, while still checking focus on first show.
      await wait("!!$('#popconfirm:popover-open')&&!by('popconfirm').getAnimations().length")
      if(!await js(`(()=>{
        const r=by('popconfirm').getBoundingClientRect()
        const anchor=$('[aria-haspopup][aria-expanded=true]').getBoundingClientRect()
        const gap=anchor.bottom+16+r.height<=innerHeight?r.top-anchor.bottom:anchor.top-r.bottom
        const left=Math.max(8,Math.min(anchor.left+(anchor.width-r.width)/2,innerWidth-r.width-8))
        return Math.abs(gap-8)<1 && Math.abs(r.left-left)<1 &&
          r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight &&
          document.activeElement===$('#popconfirm .pop-actions button')
      })()`))throw Error('Popconfirm position or focus')
      await js(`$('#popconfirm .pop-actions button:${accept?'last':'first'}-child').click()`)
      await wait("!by('popconfirm')")
    }
    await wait("modal.open && by('pop-title').textContent==='test'")
    for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode:'Escape'})
    await wait("!by('popconfirm') && modal.open")
    await libraryButton('删除会话')
    await popAction('删除',false)
    await wait("modal.open && info.library.chats.length===1")
    await libraryButton('删除会话')
    await popAction('删除')
    await wait("!libraryPending && !info.library.chats.length")
    await wait("!input.value&&!files.length")
    await js("by('close').click();input.value='draft';settings('interaction');remindersUI.render(by('list'));by('value-attachment').click()")
    await wait("by('attachment-limit')?.value==='5' && !by('options-attachment').inert && by('heading').textContent==='设置'")
    await wait("by('attachment-summary').textContent==='每条消息的附件总大小上限'")
    await checkDrawerValue('attachment','5 MB')
    await js(`(()=>{
      const reference=by('options-desktop').querySelector('.segments')
      const track=getComputedStyle(reference).backgroundColor
      const thumb=getComputedStyle(reference,'::before')
      for(const slider of [by('mode'),by('attachment-limit-range'),by('reminder-volume')]){
        const marker=getComputedStyle(slider.querySelector('#mode-thumb,.number-thumb'))
        const background=getComputedStyle(slider).backgroundColor
        if(background!==track || marker.backgroundColor!==thumb.backgroundColor ||
           marker.boxShadow!==thumb.boxShadow || background===thumb.backgroundColor)throw Error('Inconsistent slider colors: '+slider.id)
      }
    })()`)
    await wait(`(()=>{
      const aligned=(selector,edge)=>{
        const positions=[...modal.querySelectorAll(selector)].map(node=>node.getBoundingClientRect()[edge])
        return positions.length>1 && Math.max(...positions)-Math.min(...positions)<1
      }
      return aligned('#reset-attachment-limit svg,.settings-drawer .toggle','right')
        && aligned('.settings-drawer em,.attachment-size,.tone-options','left')
        && aligned('.settings-drawer [aria-expanded]>svg:last-of-type','right')
        && [...modal.querySelectorAll('.settings-drawer [role=switch]')].every(toggle=>
          toggle.previousElementSibling.lastElementChild.getBoundingClientRect().right < toggle.getBoundingClientRect().left)
        && by('list').scrollWidth===by('list').clientWidth
    })()`)
    await js("by('attachment-limit-range').dispatchEvent(new KeyboardEvent('keydown',{key:'End'}))")
    await wait("by('attachment-limit').value==='100' && info.attachmentLimit.mb===100")
    await checkDrawerValue('attachment','100 MB')
    await js("by('attachment-limit').value=32;by('attachment-limit').dispatchEvent(new Event('input'))")
    await wait("by('attachment-limit-range').ariaValueNow==='32' && by('value-attachment').textContent==='32 MB' && info.attachmentLimit.mb===100")
    await js("by('reset-attachment-limit').click()")
    await wait("by('attachment-limit-range').ariaValueNow==='5' && by('attachment-limit').value==='5' && info.attachmentLimit.mb===5")
    // The blur below needs a focused renderer after settings and model windows close.
    win.focus();win.webContents.focus()
    await js("by('attachment-limit').focus();by('attachment-limit').value='1.5';by('attachment-limit').dispatchEvent(new Event('input'))")
    await wait("$('#options-attachment .provider-status').textContent.includes('整数')")
    await js("by('attachment-limit').value=2;by('attachment-limit').blur()")
    await wait("by('value-attachment').textContent==='2 MB' && info.attachmentLimit.mb===2")
    await js("by('close').click();addFiles([new File([new Uint8Array(2097152)],'limit.txt'),new File(['x'],'extra.txt')])")
    await wait("files.length===1 && by('notice').textContent.includes('2 MB')")
    await js("settings('interaction');by('attachment-summary').click();by('attachment-limit').focus();by('attachment-limit').value=1;by('attachment-limit').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))")
    await wait("by('value-attachment').textContent==='1 MB' && info.attachmentLimit.mb===1")
    await js("by('close').click();submit()")
    await wait("!busy && files.length===1 && by('notice').textContent.includes('1 MB')")
    await js("files=[];attachments();note();by('add').click();by('attachment-browse').click()")
    const cancelled=await picker("box.open && current && !loading")
    if(!await cancelled("message.textContent.includes('1 MB')"))throw Error('Attachment limit missing from picker')
    const large=path.join(app.getPath('userData'),'large.txt')
    fs.writeFileSync(large,Buffer.alloc(1048577))
    if(!await cancelled(`window.pick('accept',[${JSON.stringify(large)}]).then(r=>r.error.includes('1 MB'))`))throw Error('Picker limit not enforced')
    await cancelled("get('cancel').click()")
    await waitClosed()
    await wait("files.length===0 && input.value==='draft'")
    await js("settings('interaction');by('attachment-summary').click();by('reset-attachment-limit').click()")
    await wait("by('value-attachment').textContent==='5 MB' && info.attachmentLimit.mb===5")
    await js("by('attachment-summary').click()")
    await wait("by('options-attachment').inert && !by('options-attachment').offsetHeight")
    await js("by('close').click()")
    console.log('PASS attachment limits, combined size, existing drafts, picker and reset')
    await js("theme(true);by('add').click();by('attachment-browse').click()")
    const file=await picker("box.open && current && !loading")
    if(!await file("document.body.classList.contains('dark')"))throw Error('Picker theme mismatch')
    await panel(file,'#picker')
    const pickerView=win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/picker.html'))
    if(process.env.PI_LAYOUT_DIR){
      const point=await file(`(()=>{
        const r=entries.getBoundingClientRect()
        return {x:Math.round(r.right-6),y:Math.round(r.top+24)}
      })()`)
      pickerView.webContents.sendInputEvent({type:'mouseMove',...point})
      await picker("entries.classList.contains('bar-active') && !box.classList.contains('bar-active')")
      pickerView.webContents.sendInputEvent({type:'mouseWheel',...point,deltaX:0,deltaY:-72,canScroll:true})
      await picker("entries.scrollTop>0")
      await file('entries.scrollTop=0')
    }
    await checkTip('#places button',await file('config.start'),pickerView.webContents)
    await file("get('places').children[1].dataset.tip='目录/'.repeat(60)")
    await checkTip('#places button:nth-child(2)','目录/'.repeat(60),pickerView.webContents)
    if(!await file("get('tooltip').getBoundingClientRect().height>30"))throw Error('Long tooltip did not wrap')
    await file("for(const b of entries.children)if(['README.md','package.json'].includes(b.dataset.tip))b.click()")
    if(!await file("selected.size===2"))throw Error('Multi-select failed')
    await file("accept.click()")
    await wait("files.length===2 && files.every(f=>f.size>0)")
    await js('theme(false)')
    await clickMode(1)
    await wait("ready && chat.mode===1 && !by('folder') && by('new-project').offsetWidth>0")
    async function clickHeadingPlus(id){
      win.webContents.sendInputEvent({type:'mouseMove',x:360,y:200})
      await wait("[...document.querySelectorAll('.history-heading button:not(.history-toggle)')].every(b=>getComputedStyle(b).opacity==='0')")
      const point=await js(`(()=>{
        const b=by('${id}'),r=b.getBoundingClientRect()
        return {left:Math.round(b.parentElement.getBoundingClientRect().left+30),x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}
      })()`)
      win.webContents.sendInputEvent({type:'mouseMove',x:point.left,y:point.y})
      await wait(`getComputedStyle(by('${id}')).opacity==='1' && getComputedStyle(by('${id}')).pointerEvents==='auto'`)
      for(const type of ['mouseMove','mouseDown','mouseUp']){
        win.webContents.sendInputEvent({type,x:point.x,y:point.y,button:'left',clickCount:1})
      }
      win.webContents.sendInputEvent({type:'mouseMove',x:360,y:200})
    }
    await js("files=[];attachments();input.value='项目草稿'")
    await clickHeadingPlus('new-project')
    await wait("by('project-dialog').open && document.activeElement===by('project-name') && by('project-create').disabled")
    await js("by('project-source').click()")
    const folder=await picker("box.open && current && folderOnly && !loading")
    await panel(folder,'#picker')
    await folder("address.value='invalid';get('address').requestSubmit()")
    await picker("!loading && message.classList.contains('error') && address.value===current.dir")
    await folder("Array.from(entries.children).find(b=>b.dataset.tip==='desktop').click()")
    await picker("!loading && current.dir.endsWith('desktop')")
    await folder("get('up').click()")
    await picker("!loading && current.dir===config.start")
    await dropIntoPicker([path.join(__dirname,'ui.js')])
    await picker("!loading && current.dir.endsWith('desktop') && !droppedFolder")
    await dropIntoPicker([__dirname])
    await picker("!loading && current.dir===config.start && droppedFolder?.endsWith('desktop')")
    await folder("get('places').firstChild.click()")
    await picker("!loading && !droppedFolder && current.dir===config.start")
    await folder("accept.click()")
    await wait("by('project-error').textContent.includes('默认工作区') && by('project-create').disabled")
    await js("by('project-cancel').click()")
    const originalId=await js('chat.id')
    const watchProjectMotion=()=>js(`window.projectTransitions=[]
      window.recordProjectMotion=e=>{
        if(e.propertyName==='height' && e.target.matches('.project-group.session-motion'))
          projectTransitions.push(e.target.hidden?(e.target.inert?'out':'interactive'):'in')
      }
      by('project-groups').addEventListener('transitionrun',recordProjectMotion)`)
    const checkProjectMotion=async expected=>{
      await wait("!by('project-groups').getAnimations({subtree:true}).some(a=>a.transitionProperty==='height')")
      const seen=await js("by('project-groups').removeEventListener('transitionrun',recordProjectMotion);projectTransitions.join(',')")
      if(seen!==(reduced?'':expected))throw Error('Unexpected project transitions: '+seen+' expected '+expected)
    }
    async function addDesktopProject(approve,title='桌面项目'){
      await watchProjectMotion()
      await js("by('new-project').click();by('project-source').click()")
      const choose=await picker("box.open && current && folderOnly && !loading")
      await choose("Array.from(entries.children).find(b=>b.dataset.tip==='desktop').click()")
      await picker("!loading && current.dir.endsWith('desktop')")
      await choose("accept.click()")
      await wait("by('project-name').value==='desktop' && !by('project-create').disabled && by('project-path').textContent.endsWith('desktop')")
      await js(`by('project-name').value='${title}';by('project-create').click()`)
      const trust=await picker("config?.kind==='project' && confirmation.open && document.activeElement===get('confirm-cancel')")
      if(!await trust("get('confirm-path').textContent===config.start && config.start.endsWith('desktop')"))throw Error('Project path mismatch')
      await panel(trust,'#confirmation')
      if(approve){
        await trust("get('confirm-enter').click()")
        await wait(`ready && chat.folder.endsWith('desktop') && info.library.folders.length===2 && $('.project-toggle span').textContent==='${title}' && !by('project-dialog').open`)
        if(title==='桌面项目'&&!await js("!input.value&&!files.length&&personal.load({mode:1,folder:info.root})?.text==='项目草稿'"))throw Error('Project draft not isolated')
        await js("input.value='';update()")
      }else{
        await trust('confirmation.requestClose()')
        await waitClosed()
        if(await js("chat.id")!==originalId)throw Error('Project changed on cancel')
        if(await js("call('info').then(i=>i.library.folders.length)")!==1)throw Error('Cancelled project saved')
        await wait("by('project-dialog').open && by('project-name').value==='桌面项目' && !by('project-create').disabled")
        await js("by('project-cancel').click()")
      }
      await checkProjectMotion(approve?'in':'')
    }
    for(const approve of [false,true])await addDesktopProject(approve)
    await js("by('new-project').click();by('project-source').click()")
    const duplicate=await picker("box.open && folderOnly && !loading && current?.dir.endsWith('desktop')")
    await duplicate("accept.click()")
    await wait("by('project-error').textContent.includes('已在项目列表中') && by('project-create').disabled && info.library.folders.length===2")
    await js("by('project-close').click()")
    await js("theme(true);void call('link','https://example.org/path')")
    const link=await picker("confirmation.open && document.body.classList.contains('dark')")
    await panel(link,'#confirmation')
    if(!await link("document.getElementById('confirm-path').textContent==='https://example.org/path'"))throw Error('URL mismatch')
    await link("document.getElementById('confirm-cancel').click()")
    await waitClosed()
    await js("void call('link','https://example.org/confirm')")
    const approved=await picker("confirmation.open")
    await approved("document.getElementById('confirm-enter').click()")
    await waitClosed()
    await js('theme(false)')
    const savedMode=()=>JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'library.json'),'utf8')).lastWorkspace.mode
    const prefs=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'library.json'),'utf8')).lastModelByMode
    if([0,1,2].map(i=>prefs[i]?.id).join()!=='fixture,alternate,coding')throw Error('Mode model persistence')
    await reload()
    await wait("ready && chat.mode===1 && modeButtons[1].ariaChecked==='true'")
    await wait("chat.folder.endsWith('desktop') && $('.project-toggle span').textContent==='桌面项目'")
    const reviewFolder=await js("chat.folder")
    const prior=await js('chat.id')
    await js("by('new').click()")
    await wait(`ready && chat.mode===1 && chat.id!==${JSON.stringify(prior)}`)
    await js('modeButtons[2].click()')
    await wait("ready && chat.mode===2 && !confirmation.open")
    await wait("chat.folder===info.root && info.library.folders.length===1 && !$('.project-toggle')")
    if(await js(`call('pinProject',{folder:${JSON.stringify(reviewFolder)},pinned:true}).then(()=>true,()=>false)`))throw Error('Cross-mode project access')
    await addDesktopProject(true,'编程项目')
    if(savedMode()!==2)throw Error('Coding mode was not saved')
    await reload()
    await wait("ready && chat.mode===2 && modeButtons[2].ariaChecked==='true' && chat.folder.endsWith('desktop') && !confirmation.open")
    if(!await js("model.id==='coding'"))throw Error('Coding model lost after reload')
    const codeId=await js('chat.id')
    await js("by('new').click()")
    await wait(`ready && chat.mode===2 && chat.id!==${JSON.stringify(codeId)} && !confirmation.open`)
    await wait("chat.folder===info.library.folders[1]")
    await clickHeadingPlus('new-recent')
    await wait("ready && chat.mode===2 && chat.folder===info.root && !chat.title && !$('dialog[open]') && document.activeElement===input")
    await js("modeButtons[0].click()")
    await wait("ready && chat.mode===0")
    await reload()
    await wait("ready && chat.mode===0 && !confirmation.open")
    await wait("chat.folder===info.root && info.library.folders.length===1")
    if(!await js("by('projects-fold').hidden&&!by('new-project').offsetWidth&&by('assistant').offsetWidth>0"))throw Error('Chat project controls leaked')
    if(await js("call('chooseProjectFolder').then(()=>true,()=>false)"))throw Error('Chat project picker allowed')
    await js("by('new-recent').click()")
    await wait("ready && chat.folder===info.root")
    const libraryPage=label=>js(`settings('storage');Array.from(by('list').querySelectorAll('button')).find(b=>b.textContent.startsWith('${label}')).click()`)
    await libraryPage('回收站')
    await wait("modal.open && info.library.trash.length===1 && libraryTab==='trash'")
    await js("[...by('library-tools').querySelectorAll('button')].find(b=>b.textContent==='分层设置').click()")
    await wait("document.querySelectorAll('.pref-transfer[open] select').length===8")
    await js(`{
      const d=document.querySelector('.pref-transfer[open]')
      d.querySelector('details').open=true
      const field=d.querySelector('select[aria-label="长期记忆"]')
      field.value='7';field.dispatchEvent(new Event('change'))
      ;[...d.querySelectorAll('button')].find(b=>b.textContent==='保存').click()
    }`)
    await wait("!document.querySelector('.pref-transfer[open]')&&info.library.retentionRules.types.memory===7")
    await dragSlider('#library-tools .library-options',1)
    for(const days of [1,7,30,0]){
      await js(`document.querySelector('[data-days="${days}"]').click()`)
      await wait(`!libraryPending && info.library.retention===${days}`)
    }
    await libraryButton('还原')
    await wait("!libraryPending && info.library.chats.length===1 && !info.library.trash.length")
    await js("by('back').click();by('close').click()")
    await libraryPage('会话管理')
    if(await js("!!$('[data-tab=project]')"))throw Error('Project library visible in chat')
    await js("$('#library-tools [data-tab=chat]').focus()")
    for(const [keyCode,tab] of [['Right','archive'],['Left','chat']]){
      win.webContents.sendInputEvent({type:'keyDown',keyCode})
      win.webContents.sendInputEvent({type:'keyUp',keyCode})
      await wait(`libraryTab==='${tab}' && document.activeElement.dataset.tab==='${tab}'`)
    }
    await libraryButton('打开会话')
    await wait("ready && article.innerText.includes('Hello Pi')")
    const compactAction=async(label,accept=true,inMenu=false)=>{
      await wait("$('#popconfirm.compact:popover-open') && !by('popconfirm').getAnimations().length")
      if(!await js(`(()=>{
        const pop=by('popconfirm'),r=pop.getBoundingClientRect()
        const trigger=$('${inMenu?'#session-menu:popover-open button':'.archive-action'}[aria-expanded=true]')
        const a=trigger.getBoundingClientRect()
        const [yes,no]=(pop.querySelector('.compact-actions')||pop).children
        if('${label}'==='移除'){
          return pop.textContent.includes('项目别名')&&pop.textContent.includes('2 条会话（含 2 条已归档）')&&
            pop.textContent.includes('当前模式')&&pop.textContent.includes('保留磁盘文件')&&document.activeElement===no&&
            r.left>=7&&r.bottom<=innerHeight-7&&yes.getBoundingClientRect().right<=no.getBoundingClientRect().left
        }
        return pop.children.length===2 && pop.textContent==='${label}取消' && !pop.querySelector('svg') && document.activeElement===no &&
          Math.abs(r.left-a.left)<1 && Math.abs(r.top+r.height/2-a.top-a.height/2)<1 &&
          yes.getBoundingClientRect().right<=no.getBoundingClientRect().left && r.right>a.left+28
      })()`))throw Error('Compact confirmation layout')
      await js(`$('#popconfirm button:${accept?'first':'last'}-child').click()`)
      await wait("!by('popconfirm')")
      if(inMenu)await wait(accept?"!by('session-menu')":"!!$('#session-menu:popover-open')")
    }
    const watchSessionExits=()=>js(`window.sessionExits=[]
      window.recordSessionExit=e=>{
        const node=e.target
        if(e.propertyName==='height'&&node.matches('.session-motion[hidden]')){
          sessionExits.push(node.inert?(node.id||node.parentElement.id||'project'):'interactive')
        }
      }
      by('history-list').addEventListener('transitionrun',recordSessionExit)`)
    const checkSessionExits=async expected=>{
      const exits=await js("by('history-list').removeEventListener('transitionrun',recordSessionExit);sessionExits.sort().join(',')")
      if(exits!==(reduced?'':expected))throw Error('Session exits: '+exits+' expected '+expected)
    }
    await watchSessionExits()
    await js("input.value='draft';$('#recent .archive-action').click()")
    await compactAction('归档',false)
    await wait("by('unarchive').hidden && visibleChats().length===1")
    await js("$('#recent .archive-action').click()")
    await compactAction('归档')
    await wait("!by('unarchive').hidden && !by('recent').children.length && input.value==='draft' && article.innerText.includes('Hello Pi')")
    await checkSessionExits('recent')
    await js("by('search').click()")
    await filterChats('hello pi')
    await wait("by('list').textContent==='暂无结果'")
    await js("by('close').click();by('unarchive').click()")
    await wait("by('unarchive').hidden && by('recent').children.length===1")
    await libraryPage('会话管理')
    await js("document.querySelector('[data-tab=chat]').click()")
    await libraryButton('归档会话')
    await popAction('归档')
    await wait("!libraryPending && info.library.chats[0].archivedAt && !info.library.trash.length")
    await reload()
    await wait("ready && info.library.chats[0].archivedAt && !by('recent').children.length")
    await libraryPage('会话管理')
    await js("document.querySelector('[data-tab=archive]').click();by('filter').value='test';by('filter').oninput()")
    await wait("by('list').querySelectorAll('.library-row').length===1")
    if(process.env.PI_LAYOUT_DIR){
      await new Promise(r=>setTimeout(r,350))
      const rect=await js('JSON.parse(JSON.stringify(modal.getBoundingClientRect()))')
      const image=await win.webContents.capturePage({x:Math.floor(rect.x)-8,y:Math.floor(rect.y)-8,width:Math.ceil(rect.width)+16,height:Math.ceil(rect.height)+16})
      fs.writeFileSync(path.join(process.env.PI_LAYOUT_DIR,'archive.png'),image.toPNG())
    }
    await libraryButton('打开会话')
    await wait("ready && article.innerText.includes('Hello Pi') && !by('unarchive').hidden")
    await libraryPage('会话管理')
    await js("document.querySelector('[data-tab=archive]').click()")
    await libraryButton('取消归档')
    await wait("!libraryPending && by('unarchive').hidden && by('recent').children.length===1")
    await js("by('close').click()")
    await libraryPage('会话管理')
    await js("document.querySelector('[data-tab=chat]').click()")
    await libraryButton('删除会话')
    await popAction('删除')
    await wait("!libraryPending && !info.library.chats.length && !chat.title")
    await js("by('close').click()")
    await wait("!modal.open && !document.getAnimations().length")
    // Exercise project lifecycle in coding mode. Chat has no project operations.
    await clickMode(2)
    await wait("ready && chat.mode===2 && !!$('.project-toggle') && !by('assistant').offsetWidth")
    await js("input.value='recycle';submit()")
    await wait("!busy&&chat.title==='recycle'")
    await js("moveToTrash('chat',chat.id)")
    await wait("ready&&!info.library.chats.length&&info.library.trash.length===1")
    const beforeNew=await js("({id:chat.id,mode:chat.mode})")
    const projectPoint=await js(`(()=>{
      const r=$('.project-toggle').getBoundingClientRect()
      return {x:Math.round(r.left+50),y:Math.round(r.top+r.height/2)}
    })()`)
    win.webContents.sendInputEvent({type:'mouseMove',...projectPoint})
    await wait("getComputedStyle($('.project-new')).opacity==='1'")
    const plusPoint=await js(`(()=>{
      const r=$('.project-new').getBoundingClientRect()
      return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}
    })()`)
    for(const type of ['mouseMove','mouseDown','mouseUp']){
      win.webContents.sendInputEvent({type,...plusPoint,button:'left',clickCount:1})
    }
    await wait(`ready && chat.id!==${JSON.stringify(beforeNew.id)} && chat.mode===${beforeNew.mode} &&
      chat.folder===info.library.folders[1] && !chat.title && !$('.project-sessions').hidden && document.activeElement===input`)
    win.webContents.sendInputEvent({type:'mouseMove',x:360,y:200})
    await wait("getComputedStyle($('.project-new')).opacity==='0'")
    await watchSessionEntries()
    await js("input.value='项目会话';submit()")
    await wait("!busy && article.innerText.includes('Hello Pi')")
    await wait("$('#project-groups .recent-row button')?.textContent==='项目会话' && $('#recent .recent-row button')?.textContent==='项目会话'")
    await checkSessionEntries('project,recent')
    await wait("!$('.project-empty') && $('.project-sessions').offsetHeight===32 && by('recent').children.length===1")
    console.log('PASS new session motion, first project row and no replay on follow-ups')
    if(!await js("$('#project-groups').getBoundingClientRect().bottom<$('#recent').getBoundingClientRect().top"))throw Error('Project order')
    const checkFolderIcon=expanded=>wait(`$('.project-toggle').ariaExpanded==='${expanded}' &&
      $('.project-toggle').firstElementChild.isEqualNode(icon('${expanded?'folder-open':'folder'}'))`)
    await checkFolderIcon(true)
    await checkFold('.project-sessions',"$('.project-toggle').click()",'height')
    await checkFolderIcon(false)
    await js("recent()")
    await checkFolderIcon(false)
    await js("refreshLibrary()")
    await checkFolderIcon(false)
    await wait("$('.project-sessions').hidden && $('#recent .recent-row').offsetHeight>0")
    await checkFold('.project-sessions',"$('.project-toggle').click()",'height')
    await js("refreshLibrary()")
    await checkFolderIcon(true)
    await watchSessionExits()
    await js("$('#project-groups .archive-action').click()")
    await compactAction('归档')
    await wait("!by('unarchive').hidden && !$('#project-groups .recent-row') && !by('recent').children.length")
    await checkSessionExits('project,recent')
    await wait("$('.project-empty')?.offsetHeight===32 && !$('.project-empty').getAnimations().length")
    await libraryPage('项目与会话管理')
    await js("document.querySelector('[data-tab=project]').click()")
    await libraryButton('项目和会话移入回收站')
    await wait('confirmation.open')
    await js("by('confirm-enter').click()")
    await wait("!libraryPending && info.library.folders.length===1 && info.library.trash.length===2 && chat.folder===info.root && !info.library.chats.length")
    await wait("by('project-groups').hidden")
    await js("by('library-tools').lastElementChild.click()")
    if(process.env.PI_LAYOUT_DIR){
      await new Promise(r=>setTimeout(r,350))
      const rect=await js('JSON.parse(JSON.stringify(modal.getBoundingClientRect()))')
      const image=await win.webContents.capturePage({x:Math.floor(rect.x)-8,y:Math.floor(rect.y)-8,width:Math.ceil(rect.width)+16,height:Math.ceil(rect.height)+16})
      fs.writeFileSync(path.join(process.env.PI_LAYOUT_DIR,'trash.png'),image.toPNG())
    }
    await libraryButton('还原')
    await wait("!libraryPending && info.library.folders.length===2 && info.library.trash.length===1 && info.library.chats[0]?.title==='项目会话'")
    if(!await js("!!info.library.chats[0].archivedAt && !by('recent').children.length"))throw Error('Archive lost after project restore')
    await js("by('empty-trash').click()")
    await wait('confirmation.open')
    await js("by('confirm-enter').click()")
    await wait("!libraryPending && !info.library.trash.length && by('empty-trash').disabled")
    await js("manageLibrary('archive')")
    await libraryButton('取消归档')
    await wait("!libraryPending && by('recent').children.length===1")
    const chooseMenu=label=>js(`[...by('session-menu').querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(label)}).click()`)
    await js("by('close').click();$('#recent .recent-row button span').textContent='长标题'.repeat(40);$('#recent .archive-action').focus()")
    await wait(`(()=>{
      const a=$('#recent .archive-action'),b=$('#recent .recent-row button'),pin=$('#recent .pin-action')
      const edges=b.getBoundingClientRect(),action=a.getBoundingClientRect()
      const gap=edges.right-action.right
      return by('history-list').scrollWidth===by('history-list').clientWidth &&
        !$('#history-list [aria-label="删除会话"]') && getComputedStyle(a).opacity==='1' &&
        gap>0 && Math.abs(action.top-edges.top-gap)<.1 && Math.abs(edges.bottom-action.bottom-gap)<.1 &&
        getComputedStyle(pin).opacity==='1' && pin.getBoundingClientRect().right<=a.getBoundingClientRect().left &&
        edges.right-parseFloat(getComputedStyle(b).paddingRight)<=pin.getBoundingClientRect().left
    })()`)
    await js("$('#recent .pin-action').click()")
    await wait("!by('pinned-group').hidden && !by('pinned-group').getAnimations({subtree:true}).length")
    await watchSessionExits()
    await context('#project-groups .recent-row')
    await chooseMenu('删除')
    await compactAction('删除',false,true)
    await js("by('session-menu').hidePopover()")
    await wait("!confirmation.open && visibleChats().length===1")
    await context()
    await chooseMenu('删除')
    await compactAction('删除',true,true)
    await wait("info.library.trash.length===1 && !by('recent').children.length")
    await checkSessionExits('pinned-group,project,recent')
    await wait("by('pinned-group').hidden && !by('pinned').children.length && !$('#project-groups .recent-row') && !!$('.project-empty')")
    console.log('PASS sidebar archive and delete transitions, cancellation, pinned group and project placeholder')
    await js("input.value='右键菜单测试';submit()")
    await wait("!busy && $('#recent .recent-row') && article.innerText.includes('Hello Pi')")
    const sourceId=await js('chat.id')
    async function context(selector='#recent .recent-row'){
      const point=await js(`(()=>{
        const r=$('${selector}').getBoundingClientRect()
        return {x:Math.round(r.left+60),y:Math.round(r.top+16)}
      })()`)
      for(const type of ['mouseMove','mouseDown','mouseUp']){
        win.webContents.sendInputEvent({...point,type,button:'right',clickCount:1})
      }
      const project=selector==='.project-toggle'
      await wait(`$('#session-menu:popover-open')?.children.length===${project?12:10} && !by('session-menu').getAnimations().length`)
      if(!await js(`(()=>{
        const m=by('session-menu'),r=m.getBoundingClientRect()
        return [${project?'2,7,9':'4,7'}].every(i=>m.children[i].tagName==='HR') &&
          Math.abs(r.left-${point.x}-2)<1 && r.bottom<=innerHeight &&
          (Math.abs(r.top-${point.y}-2)<1 || r.bottom<=${point.y})
      })()`))throw Error('Session menu placement')
    }
    await context()
    if(process.env.PI_LAYOUT_DIR)fs.writeFileSync(path.join(process.env.PI_LAYOUT_DIR,'session-menu.png'),(await win.webContents.capturePage()).toPNG())
    await chooseMenu('重命名')
    await js("$('#session-menu input').value='新标题';$('#session-menu form').requestSubmit()")
    await wait("chat.title==='新标题' && by('title').textContent==='新标题'")
    await context()
    await js(`window.pinTransitions=[]
      window.recordPin=e=>{
        if(e.propertyName==='height' && e.target.matches('.session-motion'))
          pinTransitions.push((e.target.id||'row')+(e.target.hidden?'-out':'-in'))
      }
      by('pinned-group').addEventListener('transitionrun',recordPin)`)
    const settlePins=()=>wait("!by('pinned-group').getAnimations({subtree:true}).length")
    await chooseMenu('置顶')
    await wait("!!info.library.chats[0].pinnedAt && !by('pinned-group').hidden && by('pinned').children.length===1 && by('recent').children.length===1 && $('#recent .pin-action').ariaLabel==='取消置顶'")
    await settlePins()
    await context('#pinned .recent-row')
    await chooseMenu('移至项目')
    await js("$('#session-menu button:last-child').click()")
    await wait("ready && chat.folder===info.library.folders[1] && article.innerText.includes('右键菜单测试')")
    await wait(`['#pinned','#project-groups','#recent'].every(group=>{
      const rows=document.querySelectorAll(group+' .recent-row')
      return rows.length===1 && rows[0].querySelector('.selected span')?.textContent==='新标题' &&
        rows[0].querySelector('.pin-action').ariaLabel==='取消置顶'
    })`)
    await context('#pinned .recent-row')
    await watchSessionEntries()
    await chooseMenu('创建聊天分支')
    await wait(`ready && chat.id!==${JSON.stringify(sourceId)} && chat.title==='新标题 · 分支' && article.innerText.includes('Hello Pi')`)
    await checkSessionEntries('project,recent')
    await js("input.value='仅分支：请检查项目里的搜索功能，确认搜索结果可以高亮关键词。保留 <b> 和 a+b。'+'\\n测试行'.repeat(55);submit()")
    await wait("!busy && article.querySelectorAll('.question').length===2 && $('#pinned .recent-row button span').textContent==='新标题'")
    for(const id of ['pinned-fold','projects-fold','recent-fold']){
      const trigger=`$('[aria-controls=${id}]').click()`
      await checkFold('#'+id,trigger,'grid-template-rows')
      await wait(`by('${id}').inert && !by('${id}').offsetHeight && $('[aria-controls=${id}]').ariaExpanded==='false'`)
      await js('recent()')
      if(!await js(`by('${id}').inert && historyToggles.filter(b=>b.ariaExpanded==='true').length===2`))throw Error('Sidebar group state lost')
      await checkFold('#'+id,trigger,'grid-template-rows')
      await wait(`!by('${id}').inert && by('${id}').offsetHeight>0 && !by('${id}').getAnimations({subtree:true}).length`)
    }
    console.log('PASS independent sidebar group folding and motion')
    await js("by('search').click()")
    await filterChats('编程项目')
    await wait("by('list').querySelectorAll('.row em mark').length===2")
    await filterChats('仅分支')
    await wait("by('list').querySelectorAll('.row').length===1 && $('.search-snippet mark')?.textContent==='仅分支'")
    await filterChats('a+b')
    await wait("$('.search-snippet mark')?.textContent==='a+b' && $('.search-snippet').textContent.includes('<b>') && !$('.search-snippet b')")
    await filterChats('搜索')
    await wait("by('list').querySelectorAll('.search-snippet mark').length===2")
    if(process.env.PI_LAYOUT_DIR){
      const rect=await js("JSON.parse(JSON.stringify(modal.getBoundingClientRect()))")
      const image=await win.webContents.capturePage({x:Math.floor(rect.x)-8,y:Math.floor(rect.y)-8,width:Math.ceil(rect.width)+16,height:Math.ceil(rect.height)+16})
      fs.writeFileSync(path.join(process.env.PI_LAYOUT_DIR,'search.png'),image.toPNG())
    }
    await js("$('#list .row button').click()")
    await wait("modal.open&&!!$('#finder-reader .finder-match')")
    await js("$('#finder-reader .finder-heading button').click()")
    await wait(`(()=>{
      const hits=CSS.highlights.get('search-hit')
      if(hits?.size!==2||modal.open)return false
      const rect=[...hits][0].getBoundingClientRect(),viewport=feed.getBoundingClientRect()
      return [...hits].every(r=>r.toString()==='搜索') && rect.top>=viewport.top && rect.bottom<=viewport.bottom &&
        feed.scrollHeight-feed.clientHeight-feed.scrollTop>300
    })()`)
    await js("by('search').click()")
    await filterChats('hello pi')
    await wait("by('list').querySelectorAll('.search-snippet mark').length===2")
    await js("$('#list .row button').click()")
    await wait("modal.open&&!!$('#finder-reader .finder-match')")
    await js("$('#finder-reader .finder-heading button').click()")
    await wait(`(()=>{
      const range=CSS.highlights.get('search-hit')?.values().next().value
      return range?.toString()==='Hello Pi' && article.querySelectorAll('.answer')[1].contains(range.startContainer)
    })()`)
    await js(`openChat(${JSON.stringify(sourceId)})`)
    await wait("ready && !CSS.highlights.has('search-hit')")
    await js("by('search').click()")
    await filterChats('仅分支')
    await wait("$('.search-snippet mark')?.textContent==='仅分支'")
    await js("$('#list .row button').click()")
    await wait("modal.open&&!!$('#finder-reader .finder-match')")
    await js("$('#finder-reader .finder-heading button').click()")
    await wait("ready && chat.title==='新标题 · 分支' && CSS.highlights.get('search-hit')?.values().next().value.toString()==='仅分支' && feed.scrollTop<100")
    await js("by('search').click()")
    await filterChats('右键菜单测试')
    await wait("by('list').querySelectorAll('.search-snippet mark').length===2")
    await filterChats('新标题')
    await wait("$('#list .row span>mark')?.textContent==='新标题'")
    await js("by('list').querySelectorAll('.row button')[1].dispatchEvent(new MouseEvent('dblclick'))")
    await wait("!modal.open && ready && chat.title==='新标题 · 分支' && !CSS.highlights.has('search-hit')")
    await js("$('.project-sessions .pin-action').focus()")
    await wait(`(()=>{
      const pin=$('.project-sessions .pin-action'),archive=$('.project-sessions .archive-action')
      const title=pin.previousElementSibling,edge=pin.getBoundingClientRect()
      return $('#recent .pin-action').getBoundingClientRect().left===edge.left &&
        $('#recent .pin-action').ariaLabel===pin.ariaLabel && pin.ariaLabel==='置顶' && getComputedStyle(pin).opacity==='1' &&
        edge.right<=archive.getBoundingClientRect().left &&
        title.getBoundingClientRect().right-parseFloat(getComputedStyle(title).paddingRight)<=edge.left
    })()`)
    await js("$('.project-sessions .pin-action').click()")
    await wait(`['#pinned','.project-sessions','#recent'].every(group=>{
      const rows=document.querySelectorAll(group+' .recent-row')
      return rows.length===2 && rows[0].querySelector('button span').textContent==='新标题 · 分支' &&
        [...rows].every(row=>row.querySelector('.pin-action').ariaLabel==='取消置顶')
    })`)
    await settlePins()
    await js("$('#recent .pin-action').click()")
    await wait("by('pinned').children.length===1 && $('#pinned .recent-row button span').textContent==='新标题' && $('.project-sessions .pin-action').ariaLabel==='置顶'")
    await js("$('#pinned .pin-action').click()")
    await wait("by('pinned-group').hidden && !by('pinned').children.length && by('recent').children.length===2")
    const transitions=await js("by('pinned-group').removeEventListener('transitionrun',recordPin);pinTransitions.join(',')")
    if(transitions!==(reduced?'':'pinned-group-in,row-in,row-out,pinned-group-out'))throw Error('Pin transitions: '+transitions)
    const instantPins=await js(`(async()=>{
      const group=by('pinned-group'),list=by('pinned'),c=visibleChats()[0]
      const enabled=features.enabled('motion')
      try{
        features.set('motion',false);motion.sync()
        await toggleSessionPin(c)
        if(group.hidden||list.childElementCount!==1||group.getAnimations({subtree:true}).length)return false
        await toggleSessionPin(visibleChats()[0])
        return group.hidden&&!list.childElementCount&&!group.getAnimations({subtree:true}).length
      }finally{features.set('motion',enabled);motion.sync()}
    })()`)
    if(!instantPins)throw Error('Pin changes did not settle with motion disabled')
    console.log('PASS session pin and unpin motion and instant updates')
    await wait("$('.project-sessions .recent-row button span').textContent==='新标题 · 分支' && $('#recent .recent-row button span').textContent==='新标题 · 分支'")
    const pinPoint=await js(`(()=>{
      const r=$('#recent .recent-row:last-child .pin-action').getBoundingClientRect()
      return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}
    })()`)
    win.webContents.sendInputEvent({type:'mouseMove',...pinPoint})
    await wait("getComputedStyle($('#recent .recent-row:last-child .pin-action')).opacity==='1'")
    for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...pinPoint,button:'left',clickCount:1})
    await wait(`$('#pinned .recent-row button span')?.textContent==='新标题' && chat.title==='新标题 · 分支' &&
      ['#recent','.project-sessions'].every(group=>
        $(group+' .recent-row:first-child button span').textContent==='新标题 · 分支' &&
        $(group+' .recent-row:last-child .pin-action').ariaLabel==='取消置顶')`)
    console.log('PASS pinned shortcuts preserve recent and project rows, order and shared pin state')
    await settlePins()
    await context('#pinned .recent-row')
    await chooseMenu('归档')
    await compactAction('归档',false,true)
    await chooseMenu('删除')
    await compactAction('删除',false,true)
    await chooseMenu('在新窗口中打开')
    const {BrowserWindow}=require('electron')
    let other
    for(let i=0;i<100;i++){
      other=BrowserWindow.getAllWindows().find(w=>w!==win)
      if(other&&await other.webContents.executeJavaScript("typeof ready!=='undefined' && ready"))break
      await new Promise(r=>setTimeout(r,100))
    }
    if(!other||!await other.webContents.executeJavaScript(`chat.id===${JSON.stringify(sourceId)} && article.innerText.includes('Hello Pi') && !article.innerText.includes('仅分支')`))throw Error('Independent window history')
    const branchId=await js('chat.id')
    await js(`openChat(${JSON.stringify(sourceId)})`)
    await js("input.value='保留草稿'")
    await other.webContents.executeJavaScript("input.value='同步到原窗口';submit()")
    await wait("ready && article.innerText.includes('同步到原窗口') && input.value==='保留草稿'")
    other.close()
    await js(`openChat(${JSON.stringify(branchId)})`)
    await js("by('recent').style.paddingTop=(innerHeight-380)+'px';by('history-list').scrollTop=9999")
    await new Promise(resolve=>setTimeout(resolve,150))
    await context('#recent .recent-row:last-child')
    await js("by('session-menu').hidePopover();by('recent').style.paddingTop=''")
    await js("input.value='继续分支';submit()")
    await wait("!busy && article.querySelectorAll('.question').length===3")
    const projectMenu=()=>context('.project-toggle')
    await projectMenu()
    await chooseMenu('重命名')
    await js("$('#session-menu input').value='项目别名';$('#session-menu form').requestSubmit()")
    await wait("$('.project-toggle span').textContent==='项目别名' && chat.folder.endsWith('desktop')")
    await projectMenu()
    await chooseMenu('置顶')
    await wait("!!projectPin(chat.folder)")
    await projectMenu()
    await chooseMenu('取消置顶')
    await wait("!projectPin(chat.folder)")
    await projectMenu()
    await chooseMenu('置顶')
    await wait("!!projectPin(chat.folder)")
    await projectMenu()
    await chooseMenu('在资源管理器中打开')
    await wait("!by('session-menu')")
    await projectMenu()
    await chooseMenu('归档聊天')
    await compactAction('归档',false,true)
    await wait("visibleChats().length===2")
    await chooseMenu('归档聊天')
    await compactAction('归档',true,true)
    await wait("!visibleChats().length && !!$('.project-empty') && !by('unarchive').hidden && by('pinned-group').hidden")
    await projectMenu()
    await wait("[...by('session-menu').children].find(b=>b.textContent==='归档聊天')?.disabled")
    await watchProjectMotion()
    await chooseMenu('移除项目')
    await compactAction('移除',false,true)
    await chooseMenu('项目和会话移入回收站')
    await compactAction('移除',true,true)
    await wait("by('project-groups').hidden && chat.folder===info.root && info.library.trash[0].chats.length===2")
    await checkProjectMotion('out')
    if(await js("by('project-groups').childElementCount"))throw Error('Removed project still mounted')
    console.log('PASS project creation, removal and cancellation motion')
    await js("call('restore',info.library.trash[0].id).then(refreshLibrary)")
    await wait("$('.project-toggle span')?.textContent==='项目别名' && !!projectPin(info.library.folders[1]) && !visibleChats().length")
    await clickMode(1)
    await wait("ready && chat.mode===1 && !info.library.chats.length && chat.folder.endsWith('desktop') && $('.project-toggle span').textContent==='项目别名' && !projectPin(chat.folder)")
    await js("input.value='review-only';submit()")
    await wait("!busy && visibleChats().length===1")
    const instructions=()=>lastRequest.messages.filter(m=>['system','developer'].includes(m.role)).map(m=>m.content)
    const progressInstruction=require('./work-progress.cjs').instruction
    if(instructions().length!==1||instructions()[0]!==require('./system-prompts.cjs').defaults[1].text+'\n'+progressInstruction||
      lastRequest.tools?.some(t=>!['read','grep','find','ls'].includes(t.function.name)))throw Error('Review prompt or tool leak')
    const reviewId=await js('chat.id')
    await clickMode(2)
    await wait("ready && chat.mode===2 && !visibleChats().length && !article.textContent")
    await wait("chat.folder===info.root && $('.project-toggle span').textContent==='项目别名'")
    await js("$('.project-new').click()")
    await wait("ready && chat.folder.endsWith('desktop')")
    await js("input.value='code-only';submit()")
    await wait("!busy && visibleChats().length===1")
    if(!instructions()[0]?.includes('coding assistant running inside pi')||!lastRequest.tools?.some(t=>t.function.name==='write'))
      throw Error('Missing Pi coding prompt or tools')
    if(await js(`call('pin',{id:'${reviewId}',pinned:true}).then(()=>true,()=>false)`))throw Error('Cross-mode pin allowed')
    await js("call('archiveProject',chat.folder).then(refreshLibrary)")
    await wait("!visibleChats().length && info.library.chats.length===3")
    await clickMode(1)
    await wait(`ready && chat.id==='${reviewId}' && visibleChats().length===1 && article.textContent.includes('review-only') && !article.textContent.includes('code-only')`)
    await clickMode(0)
    await wait("ready && chat.mode===0 && !info.library.chats.length && !visibleChats().length")
    await js("openChat()")
    await wait('ready && !chat.title')
    for(const text of ['first','later']){
      await js(`input.value='${text}';submit()`)
      await wait("!busy && !!$('.answer button')")
    }
    const originalChat=await js('chat.id')
    function chatMatches(persona=''){
      const expected=[persona,progressInstruction,require('./browser/tool.cjs').prompt,
        '当前网页策略 auto。agent 策略使用 agent 并填写完整任务，direct 策略直接调用网页操作。'].filter(Boolean).join('\n')
      return instructions().length===1&&instructions()[0]===expected&&
        lastRequest.tools?.length===1&&lastRequest.tools[0].function.name==='browser_use'
    }
    if(!chatMatches())throw Error('Unexpected default chat prompt or tools')
    for(const label of ['创建分支','编辑回答','编辑消息','重新发送','重新生成']){
      await js(`article.querySelector('[aria-label="${label}"]').click()`)
      if(label.startsWith('编辑'))await js(`(()=>{
        const field=$('.message-editor textarea')
        field.value='edited';field.oninput();field.form.requestSubmit()
      })()`)
      await wait(`ready && !busy && chat.id${label==='创建分支'?'!==':'==='}'${originalChat}' && !!$('.answer button') && article.querySelectorAll('.question').length===1`)
      if(!await js(`article.querySelectorAll('.question').length===1 &&
        $('.question').textContent==='${label==='编辑消息'?'edited':'first'}' &&
        $('.answer p').textContent==='${label==='编辑回答'?'edited':'Hello Pi'}'`))throw Error('Wrong branch for '+label)
      if(label==='创建分支')await js(`openChat('${originalChat}')`)
      else{
        const previous=label==='编辑消息'?'上一版问题':'上一版回答'
        await js(`article.querySelector('[aria-label="${previous}"]').click()`)
        await wait("ready&&!busy")
        while(await js("!!$('.message-versions button[aria-label=上一版回答]:enabled')")){
          await js("$('.message-versions button[aria-label=上一版回答]:enabled').click()")
          await wait("ready&&!busy")
        }
      }
      await wait("ready && article.querySelectorAll('.question').length===2")
    }
    await js("settings();manageSystemPrompts()")
    await js("by('prompt-enabled').click();by('prompt-save').click()")
    await wait("document.activeElement===by('prompt-text') && !!$('.provider-status').textContent")
    await js(`by('prompt-text').value='chat-only';by('prompt-text').dispatchEvent(new Event('input'))
      by('prompt-modes').selectOption('1');by('prompt-enabled').click()
      by('prompt-modes').selectOption('0');by('back').click()`)
    await wait("by('unsaved').open && by('prompt-text').value==='chat-only'")
    await js("by('unsaved').close('save')")
    await wait("by('heading').textContent==='设置'")
    await js("modal.close();input.value='after change';submit()")
    await wait("!busy")
    if(!chatMatches('chat-only'))throw Error('Chat prompt not updated in existing session')
    await js("settings();manageSystemPrompts()")
    await js("by('prompt-reset').click();by('prompt-save').click()")
    await wait("by('heading').textContent==='设置'")
    if(await js("call('systemPrompts').then(p=>p.entries[1].enabled)"))throw Error('Reset affected another mode')
    await js("modal.close();input.value='after reset';submit()")
    await wait("!busy")
    if(!chatMatches())throw Error('Old chat prompt still present after reset')
    const draftOwnerA=await js("chat.id")
    await js("input.value='draft-A';by('assistant').click()")
    await wait("$('#assistant-menu:popover-open') && !$('#assistant svg.lucide-pencil')")
    await wait(`(()=>{
      const r=s=>$(s).getBoundingClientRect()
      const menu=r('#assistant-menu'),row=r('.assistant-choice'),edit=r('.assistant-choice button:last-child')
      const upload=r('#assistant-import'),gap=row.right-edit.right
      return Math.abs(row.left-menu.left-(menu.right-row.right))<.1 &&
        Math.abs(edit.top-row.top-gap)<.1 && Math.abs(row.bottom-edit.bottom-gap)<.1 &&
        Math.abs(menu.right-upload.right-(menu.bottom-upload.bottom))<.1
    })()`)
    await js("by('assistant-create').click()")
    await wait("!!$('.assistant-editor[open]')")
    await js("$('.assistant-options summary').click()")
    await checkSettingsColumns(2,1)
    await js("$('.assistant-options summary').click()")
    await js(`by('assistant-name').value='润色';by('assistant-name').oninput()
      $('.assistant-emojis button').click()
      by('assistant-prompt').value='editor';by('assistant-prompt').oninput()
      by('assistant-save').click()`)
    await wait("ready && !assistantUI.switching && assistantUI.current()?.name==='润色' && !input.value && !visibleChats().length")
    await js("input.value='for-editor';submit()")
    await wait("!busy && visibleChats().length===1")
    if(!chatMatches('editor')||lastRequest.messages.length!==2)throw Error('Assistant isolation')
    const draftOwnerB=await js("chat.id")
    await js("input.value='draft-B'")
    await quickPick('assistant',0,true)
    await wait("assistantUI.current()?.name==='润色' && input.value==='draft-B'")
    await quickPick('assistant',0)
    await wait("ready && !assistantUI.switching && !assistantUI.current() && !chat.title && !input.value")
    await js("openChat("+JSON.stringify(draftOwnerA)+")")
    await wait("ready && !assistantUI.current() && input.value==='draft-A'")
    await js(`(async()=>{
      for(const name of ['翻译','阅读','写作','学习'])await call('saveAssistant',{entry:{name}})
      await refreshLibrary()
    })()`)
    await quickPick('assistant',1,true)
    const assistantY=await js("(()=>{const r=by('assistant').getBoundingClientRect();return r.top+r.height/2})()")
    await js("by('assistant').dispatchEvent(new WheelEvent('wheel',{deltaY:80,cancelable:true}))")
    await wait("ready && !assistantUI.switching && assistantUI.current()?.name==='润色' && !chat.title && !input.value")
    await wait("!quickMenu.getAnimations().length")
    await checkPickerWindow('assistant',assistantY,true)
    await js("closeWheelPick();openChat("+JSON.stringify(draftOwnerB)+")")
    await wait("ready && assistantUI.current()?.name==='润色' && input.value==='draft-B' && chat.title==='for-editor'")
    await js("by('assistant').click()")
    await wait("!!$('#assistant-menu:popover-open')")
    await js("$('.assistant-choice [aria-current]').nextElementSibling.click()")
    await wait("!!$('.assistant-editor[open]')")
    await js("by('assistant-prompt').value='changed';by('assistant-prompt').oninput();by('assistant-save').click()")
    await wait("!!$('#assistant-menu:popover-open')")
    await js("assistantUI.close();submit()")
    await wait("!busy")
    if(!chatMatches('changed'))throw Error('Stale assistant prompt')
    await js("call('browser',{op:'new',persistent:false})")
    await wait("!$('#pi-browser').hidden")
    await js("$('#pi-browser [data-op=settings]').click()")
    await wait("!!$('.wb-settings .wb-library summary')?.getClientRects().length && $('.wb-center').hidden")
    await js("$('#pi-browser [data-op=jobs]').click()")
    await wait("!$('.wb-center').hidden")
    await js("$('#pi-browser [data-op=settings]').click()")
    await wait("!!$('.wb-settings .wb-library summary')?.getClientRects().length")
    await js("call('browser',{op:'close'})")
    for(const replay of [{message:'retry message',images:[],annotationIds:[]},{message:'browser summary',images:[],webReport:['fixture']}]){
      await js('submit('+JSON.stringify(replay)+')')
      await wait("!busy && !submitting")
    }
    console.log('PASS browser settings, retry and automatic summary submission')
    console.log('PASS assistant editor, click, long press, wheel, isolation, drafts and history')
    console.log('PASS mode-specific system prompts, tools, validation, unsaved drafts and per-mode reset')
    console.log('PASS message editing, replay, regeneration and branching without changing the original')
    console.log('PASS isolated mode lists, drafts, attachments, search, archive and restored context')
    console.log('PASS project context menu, display name, pin, bulk archive, remove and restore')
    console.log('PASS session menu, rename, pin, move with history, branch isolation and new window')
    console.log('PASS archive, unarchive, search, project and session management, restore, retention and empty trash')
    console.log('PASS model memory, fallback, history, saved modes, new chat, project trust and cancellation')
    console.log('PASS delete, file selection, folder navigation and external link confirmation')
    console.log('PASS motion, sidebar, switches, persistence, reset, RPC stream, model, restore, abort. Reduced motion:',reduced)
    app.exit(0)
  }catch(e){
    console.error(e,await js("document.body.innerText.slice(-800)"))
    console.error('Focus and hover',await js("({focus:document.hasFocus(),active:document.activeElement.id,hover:[...document.querySelectorAll(':hover')].map(n=>n.id||n.tagName),tip:by('tooltip')?.textContent,popovers:[...document.querySelectorAll(':popover-open,dialog[open]')].map(n=>n.id)})"))
    fs.writeFileSync(path.join(app.getPath('userData'),'smoke-failure.png'),(await win.webContents.capturePage()).toPNG())
    app.exit(1)
  }
}
