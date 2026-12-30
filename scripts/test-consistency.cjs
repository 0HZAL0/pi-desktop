const assert=require('node:assert/strict')
const {version}=require('../package.json')
module.exports=async({win,wc,js,act,wait,close,sleep,db,library})=>{
  wc.debugger.attach()
  await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true})
  const errors=[]
  const check=(name,ok,data)=>{console.log(ok?'PASS':'FAIL',name,JSON.stringify(data));if(!ok)errors.push(name)}
  const click=(x,y,clickCount=1)=>{
    for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,x,y,button:'left',clickCount})
  }
  const key=async keyCode=>{
    for(const type of (keyCode==='Enter'?['keyDown','char','keyUp']:['keyDown','keyUp']))wc.sendInputEvent({type,keyCode})
    await sleep(90)
  }
  if(process.env.PI_COMPARE_USAGE_CHECK){
    // Override the isolated ledger response only, preserving real local requests and IPC.
    const original=db.read
    const zero={input:0,output:0,cacheRead:0,cacheWrite:0,cost:0}
    const missing={input:30,output:12,cacheRead:null,cacheWrite:null,cost:null}
    const {combine,format}=require('../desktop/totals.js')
    assert.equal(format(combine([{value:42,missing:1},{value:0,missing:0}])),'≥ 42（缺 1 条）')
    assert.equal(format(combine([{value:0,missing:0},{value:0,missing:0}])),'0')
    assert.equal(format(combine([{value:null},{value:null}])),'未知')
    db.read=(...args)=>original(...args).map(row=>({...row,...(row.model==='fixture'?zero:missing),speed:row.model==='fixture'?0:6}))
    await act("studio.open('models')")
    await wait("!!$('.studio textarea')")
    await act("document.querySelectorAll('.studio select')[0].value='0';document.querySelectorAll('.studio select')[1].value='1';$('.studio textarea').value='请演示数组去重';$('.studio-body button.primary').click()")
    await wait("by('confirmation')?.open")
    await act("by('confirm-enter').click()")
    await wait("document.querySelectorAll('.compare-column').length===2")
    const labels=await js("Array.from(document.querySelectorAll('.compare-column'),n=>n.children[1].textContent)")
    console.log('compare rows',labels)
    assert.ok(labels.some(label=>label.startsWith('0 Token · 0.0 Token/s · 0 USD')))
    assert.ok(labels.some(label=>label.startsWith('≥ 42（缺 1 条） Token · 6.0 Token/s · 费用未知')))
    console.log('PASS cost, speed, mixed counters, zero and fallback summaries')
    db.read=original
    await close();wc.debugger.detach();return
  }
  if(process.env.PI_SIDEBAR_CHECK){
    const original=await js("chat.id")
    const hit=async(selector,offset=0)=>js(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return [Math.round(r.left+(${offset}||r.width/2)),Math.round(r.top+r.height/2)]})()`)
    const probe=async(selector,offset=0)=>{
      const xy=await hit(selector,offset)
      click(...xy)
      await sleep(140)
      const target=await js("document.elementFromPoint("+xy.join(',')+")?.closest('button')?.textContent")
      const focused=await js("document.activeElement.textContent")
      click(...xy,2)
      await sleep(90)
      const open=await js("!!$('#popconfirm:popover-open')")
      check(selector,open&&focused==='取消'&&['归档','删除','移除'].includes(target),{xy,target,focused,open})
      await key('Escape');await close()
    }
    const hover=await hit('#recent .recent-row')
    wc.sendInputEvent({type:'mouseMove',x:hover[0],y:hover[1]})
    await sleep(220)
    await probe('#recent .archive-action')
    const menu=async selector=>{
      const [x,y]=await hit(selector)
      for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,button:'right',clickCount:1,x,y})
      await wait("!!$('#session-menu:popover-open')");await sleep(240)
      await probe('#session-menu button:last-child',24)
    }
    await menu('#recent .recent-row')
    assert.ok(library.chats.some(c=>c.id===original&&!c.archivedAt))
    await js('switchMode(2)')
    await wait('ready&&chat.mode===2')
    const root=process.cwd(),folder=require('node:path').join(root,'desktop')
    library.projectsByMode[2]={...library.projectsByMode[2],folders:[root,folder],projectMeta:{[folder]:{title:'很长的项目名称'.repeat(16)}}}
    await js('refreshLibrary()');await sleep(360)
    await menu('.project-toggle')
    assert.ok(library.projectsByMode[2].folders.includes(folder))
    wc.debugger.detach()
    assert.deepEqual(errors,[])
    return
  }
  await act(`window.dangerProbe=button(null,'删除',()=>confirmAction(dangerProbe,dangerProbe.dataset.kind,'确定',async()=>{window.fired++}))
    dangerProbe.style.cssText='position:fixed;left:120px;top:260px;width:50px;height:34px;z-index:999'
    document.body.append(dangerProbe);window.fired=0`)
  for(const kind of ['delete','archive'])for(const detail of [1,2]){
    await act("dangerProbe.dataset.kind='"+kind+"';fired=0")
    click(145,277)
    await sleep(140)
    const focused=await js("document.activeElement.textContent==='取消'&&!!$('#popconfirm:popover-open')")
    click(145,277,detail)
    await sleep(60)
    check(kind+' second click '+detail,focused&&await js("!fired&&!!$('#popconfirm:popover-open')"),await js('fired'))
    await key('Escape')
    await sleep(160)
  }
  for(const cancel of ['outside','scroll','keyboard','detach','confirm','enter']){
    await act("document.body.append(dangerProbe);dangerProbe.dataset.kind='delete';fired=0")
    click(145,277);await sleep(310)
    assert.ok(await js("!!by('popconfirm')"))
    if(cancel==='scroll')await act("document.dispatchEvent(new Event('scroll'))")
    if(cancel==='outside')click(690,178)
    if(cancel==='keyboard')await key('Enter')
    if(cancel==='detach')await act("dangerProbe.remove();$('#popconfirm button').click();by('popconfirm')?.hidePopover()")
    if(cancel==='confirm')click(145,277)
    if(cancel==='enter'){await act("$('#popconfirm button').focus()");await key('Enter')}
    await sleep(175)
    const n=await js('fired')
    check('resolve once '+cancel,n===(['confirm','enter'].includes(cancel)?1:0)&&await js("!by('popconfirm')"),n)
  }
  await act("dangerProbe.remove()")
  await js("call('saveAssistant',{entry:{name:'写作助手',text:'检查确认框'}}).then(id=>call('assistant',id)).then(entry=>{assistantEditor(entry)})")
  await sleep(410)
  const point=s=>js("(()=>{const r=("+s+").getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()")
  const remove=await point("$('.assistant-extra button:last-child')")
  click(...remove)
  await wait("!!$('dialog[open] #confirm-path')")
  check('assistant',await js("by('confirm-path').innerText.includes('写作助手')&&$('.assistant-editor').open&&document.activeElement===by('confirm-cancel')"),remove)
  await key('Escape');await close()
  await act("settings();manageUpdates()")
  await wait("updateState.phase==='current'")
  const v=await js("[updateState.version,by('update-version').innerText,getComputedStyle(by('update-action')).backgroundColor]")
  check('version',v[0]===version&&v[1].includes('v'+version),v)
  await close()
  for(const dark of [false,true])for(const level of [false,true]){
    await act("theme("+dark+")")
    const open=level?"modelEditor({protocol:'gpt',api:'responses',models:[{id:'gpt-5.4',name:'GPT-5.4',supportedLevels:['low','high']}]},0,()=>{});by('model-advanced').previousElementSibling.click()":"settings();manageUpdates()"
    await act(open)
    await sleep(380)
    await act("window.bTest="+(level?"$('.model-level button[aria-pressed=true]')":"by('update-action')")+";bTest.scrollIntoView({block:'center'})")
    await sleep(300)
    const [x,y]=await point("bTest")
    const color=()=>js(`(()=>{
      const s=getComputedStyle(bTest),c=document.createElement('canvas').getContext('2d')
      const brightness=value=>{
        c.fillStyle=value;c.fillRect(0,0,1,1)
        const [r,g,b]=Array.from(c.getImageData(0,0,1,1).data,v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
        return .2126*r+.7152*g+.0722*b+.05
      }
      const ratio=brightness(s.color)/brightness(s.backgroundColor)
      return [s.backgroundColor,Math.max(ratio,1/ratio)]
    })()`)
    const states=[await color()]
    const rect=await js("(()=>{const r=bTest.getBoundingClientRect();return {x:Math.round(r.left+5),y:Math.round(r.top+r.height/2),width:2,height:2}})()")
    const pixel=(await wc.capturePage(rect)).toBitmap().subarray(0,3).reverse().toString('hex')
    wc.sendInputEvent({type:'mouseMove',x,y});await sleep(190);states.push(await color())
    wc.sendInputEvent({type:'mouseDown',button:'left',x,y,clickCount:1});await sleep(190);states.push(await color())
    wc.sendInputEvent({type:'mouseUp',button:'left',x:x-62,y,clickCount:1})
    wc.sendInputEvent({type:'mouseMove',x:20,y:30})
    await act("bTest.focus()")
    for(const modifiers of [['shift'],[]]){
      for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'Tab',modifiers})
      await sleep(50)
    }
    const focus=await js("document.activeElement===bTest&&parseFloat(getComputedStyle(bTest).outlineWidth)>=1.5")
    if(!focus)console.log('focus detail',await js("[document.activeElement.id,document.activeElement.className,bTest.isConnected,bTest.closest('dialog')?.open,getComputedStyle(bTest).outline]"))
    await act('bTest.disabled=true')
    await sleep(180)
    const disabled=await js("getComputedStyle(bTest).opacity")
    check('colors '+dark+' '+level,focus&&disabled==='0.5'&&pixel===(dark?'de805e':'b65030')&&new Set(states.map(a=>a[0])).size===3&&states.every(a=>a[1]>=4.5),{states,pixel,focus,disabled})
    await close()
  }
  win.setSize(760,550);await sleep(370)
  await act("by('context-ring').focus()")
  await key('Enter')
  await sleep(280)
  const card=await js("(()=>{const n=by('context-card'),s=getComputedStyle(n);return [s.borderRadius,s.transitionDuration,by('context-ring').getBoundingClientRect().top-n.getBoundingClientRect().bottom]})()")
  check('context geometry',card[0]==='8px'&&Math.abs(card[2]-8)<1,card)
  await key('Tab')
  const selected=await js("by('context-card').contains(document.activeElement)&&document.activeElement.textContent")
  await act("if(document.activeElement.matches('summary'))document.activeElement.parentElement.open=true")
  await act("insights.draw()")
  check('focus survives refresh',selected&&await js("by('context-card').contains(document.activeElement)&&document.activeElement.textContent")===selected,selected)
  assert.ok(await js("!document.activeElement.matches('summary')||document.activeElement.parentElement.open"))
  await act("$('#context-card .meter-actions>button').focus();insights.draw()")
  assert.ok(await js("document.activeElement===$('#context-card .meter-actions>button')"))
  await key('Escape')
  check('focus returns',await js("document.activeElement===by('context-ring')"),await js("document.activeElement.id"))
  await sleep(150)
  for(const enable of [true,false]){
    await act("features.set('motion',"+enable+");motion.sync()")
    const frames=await js(`(async()=>{
      const n=by('context-card'),b=by('context-ring'),frames=[]
      const sample=async()=>{for(let i=0;i<17;i++){await new Promise(requestAnimationFrame);frames.push(Number(getComputedStyle(n).opacity))}}
      b.click();await sample()
      n.querySelector('strong').textContent='1,234,567,890'.repeat(35)
      n.scrollTop=9999
      const r=n.getBoundingClientRect(),fits=r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&n.scrollWidth<=n.clientWidth+1&&n.scrollTop>0
      n.hidePopover();await sample()
      b.click();n.hidePopover();b.click()
      return {frames,fits,motion:document.body.classList.contains('motion')}
    })()`)
    const hasFade=a=>a.some(v=>v>0&&v<1)
    check('card frames '+enable,frames.fits&&[frames.frames.slice(0,17),frames.frames.slice(17)].every(a=>hasFade(a)===frames.motion)&&await js("!!$('#context-card:popover-open')"),frames)
    await close()
  }
  wc.debugger.detach()
  assert.deepEqual(errors,[])
}
