// PI_STYLE_CHECK=1 electron scripts/review.cjs --smoke
const assert=require('node:assert/strict')
const workspaceActions=require('./test-workspace-actions.cjs')
module.exports=async({win,wc,js,act,wait,close,sleep,library})=>{
  const key=async keyCode=>{
    for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode})
    await sleep(80)
  }
  const click=(x,y)=>{
    for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,button:'left',x,y,clickCount:1})
  }
  const reduced=process.argv.includes('--force-prefers-reduced-motion')
  const dialogCheck=async (mode,animated)=>{
    await act("by('studio').focus();studio.open('mcp')")
    await wait("!!$('.studio[open] input[type=password]')||!!$('.studio[open] summary')")
    await sleep(290)
    await act(`window.dTest=$('.studio[open]');window.secret=document.createElement('input')
      secret.type='password';secret.value='fixture';dTest.append(secret);secret.focus()
      window.closedState=null
      dTest.addEventListener('close',()=>{
        const s=getComputedStyle(dTest)
        window.closedState={connected:dTest.isConnected,locked:dTest.inert,cleared:!secret.value,
          layout:[s.display,s.flexDirection,s.overflow,s.maxHeight],focus:document.activeElement.id,
          transitions:dTest.getAnimations({subtree:true}).filter(a=>a.effect.target===dTest).map(a=>[a.transitionProperty,a.effect.getTiming().duration,a.effect.pseudoElement])}
      },{once:true})`)
    await sleep(100)
    if(mode==='Esc')await key('Escape')
    else if(mode==='outside')click(12,100)
    else await act("dTest.querySelector('header button').click()")
    await wait('!!closedState')
    const result=await js('closedState')
    console.log(mode,animated,JSON.stringify(result))
    assert.equal(result.cleared,true)
    assert.equal(result.locked,true)
    assert.equal(result.focus,'studio')
    if(animated){
      assert.ok(result.connected)
      assert.deepEqual(result.layout.slice(0,3),['flex','column','hidden'])
      assert.ok(result.transitions.some(([p,t])=>p==='opacity'&&t===110))
      assert.ok(result.transitions.some(([p,t])=>p==='opacity'&&t===125))
    }else assert.equal(result.connected,false)
    await wait('!dTest.isConnected')
  }
  assert.equal(await js("document.body.classList.contains('motion')"),!reduced)
  for(const mode of ['button','Esc','outside'])await dialogCheck(mode,!reduced)
  await act("studio.open('mcp');window.prev=$('.studio[open]');prev.close();studio.open('models')")
  await wait("!!$('.studio[open] details')")
  await sleep(300)
  assert.ok(await js("!prev.isConnected&&document.querySelectorAll('.studio').length===1"))
  await act("window.disc=$('.studio summary');disc.focus()")
  await key('Space')
  await sleep(320)
  const disclosure=await js(`(()=>{
    const arrow=getComputedStyle(disc.lastElementChild),panel=disc.nextElementSibling
    const toggle=panel.querySelector('[role=switch] .toggle')
    const edge=n=>n.getBoundingClientRect().right
    return {open:disc.parentNode.open,marker:getComputedStyle(disc).listStyleType,
      size:arrow.width,time:arrow.transitionDuration,
      padding:[getComputedStyle(panel).paddingTop,getComputedStyle(panel).paddingBottom],
      delta:Math.abs(edge(toggle)-edge(panel.querySelector('input[type=password]'))),
      duplicate:!!panel.querySelector('input[type=number]:not([placeholder=""])')}
  })()`)
  console.log('advanced',disclosure)
  assert.ok(disclosure.open&&!disclosure.duplicate&&disclosure.delta<1)
  assert.equal(disclosure.marker,'none')
  assert.equal(disclosure.size,'15px')
  assert.equal(disclosure.time,reduced?'0s':'0.205s')
  assert.deepEqual(disclosure.padding,['12px','12px'])
  await act("disc.nextElementSibling.querySelector('[role=switch]').click();disc.click();disc.click();disc.click()")
  await sleep(300)
  assert.ok(await js("!disc.parentNode.open&&disc.parentNode.offsetHeight===disc.offsetHeight"))
  await close()
  await act("insights.dashboard()")
  await wait("!!$('.usage-table')")
  await act("window.groupTest=$('.usage-scope select');groupTest.focus()")
  const firstHeight=await wc.executeJavaScript("groupTest.showPicker();parseFloat(getComputedStyle(groupTest,'::picker(select)').height)",true)
  await wait("groupTest.matches(':open')")
  await sleep(285)
  const fullHeight=await js("parseFloat(getComputedStyle(groupTest,'::picker(select)').height)")
  assert.ok(reduced?firstHeight===fullHeight:firstHeight===36&&fullHeight>firstHeight,JSON.stringify({firstHeight,fullHeight}))
  const picker=await js(`(()=>{
    const s=getComputedStyle(groupTest,'::picker(select)')
    return [getComputedStyle(groupTest).appearance,s.borderRadius,getComputedStyle(groupTest.options[0]).borderRadius,s.transitionDuration,s.transitionProperty]
  })()`)
  console.log('picker',picker)
  assert.deepEqual(picker.slice(0,3),['base-select','8px','6px'])
  if(!reduced){
    assert.equal(picker[3],'0.14s, 0.195s, 0.235s')
    assert.equal(picker[4],'opacity, transform, height')
  }else assert.equal(picker[3],'0s')
  await key('Down');await key('Escape')
  assert.ok(await js("document.activeElement===groupTest&&groupTest.selectedIndex===0&&groupTest.closest('dialog').open"))
  await wc.executeJavaScript("groupTest.showPicker()",true)
  await key('Down');await key('Enter')
  assert.ok(await js("groupTest.value==='provider'&&document.activeElement===groupTest&&$('.usage-scope select:last-child selectedcontent').textContent==='全部提供商'"))
  await close()
  await act("features.set('motion',false);motion.sync()")
  await dialogCheck('button',false)
  await act("features.set('motion',true);motion.sync();studio.open('models')")
  await wait("!!$('.studio details')")
  await act("$('.studio details').open=true")
  await sleep(340)
  for(const [w,h] of [[760,550],[960,640],[1240,820],[1440,900],[1920,1080]]){
    win.setSize(w,h)
    await sleep(240)
    for(const dark of [false,true]){
      await act('theme('+dark+')')
      const value=await js(`(()=>{
        const bad=[...document.querySelectorAll('dialog[open],.studio-body,.studio-item,.studio-row,.segments,main>header,#box,.studio summary')].filter(n=>{
          const r=n.getBoundingClientRect()
          return r.width&&(r.left< -1||r.right>innerWidth+1||n.scrollWidth>n.clientWidth+2||n.open&&(r.top< -1||r.bottom>innerHeight+1))
        })
        const dialog=$('.studio[open]'),button=dialog.querySelector('header button')
        const box=dialog.getBoundingClientRect(),rect=button.getBoundingClientRect(),style=getComputedStyle(dialog)
        const offsets=[rect.top-box.top-parseFloat(style.borderTopWidth),box.right-rect.right-parseFloat(style.borderRightWidth)]
        if(rect.width!==34||rect.height!==34||button.querySelector('svg').clientWidth!==18||offsets.some(v=>Math.abs(v-16)>.6))bad.push(button)
        const issues=bad.map(n=>[n.id||n.className||n.ariaLabel,n.offsetWidth,n.offsetHeight,n===button?offsets:null])
        return [devicePixelRatio,innerWidth,innerHeight,document.body.classList.contains('dark'),issues.concat((${workspaceActions})())]
      })()`)
      console.log('matrix',value)
      assert.equal(value[3],dark)
      // Windows includes the invisible resize border in the renderer's bounds.
      const [outerW,outerH]=win.getSize(),[innerW,innerH]=win.getContentSize()
      assert.ok(Math.abs(outerW-w)<4&&Math.abs(outerH-h)<4)
      assert.ok(Math.abs(value[1]-innerW)<4&&Math.abs(value[2]-innerH)<4)
      assert.deepEqual(value[4],[])
    }
  }
  await close()
  win.setSize(960,640)
  await sleep(360)
  library.resources={'assistant:default':{mcp:[],skills:[{id:'demo',title:'测试技能'.repeat(45),body:'sample',on:true}]}}
  await act("input.focus();input.value='/';input.dispatchEvent(new Event('input'))")
  await wait("!!$('.skill-menu:popover-open')")
  await sleep(300)
  const menu=await js(`(()=>{
    const menu=$('.skill-menu'),s=getComputedStyle(menu)
    return [s.borderRadius,getComputedStyle(menu.firstChild).borderRadius,s.paddingLeft,s.getPropertyValue('--menu-pad'),s.transitionDuration]
  })()`)
  console.log('menu',menu)
  assert.deepEqual(menu.slice(0,2),['8px','6px'])
  // Chromium rounds computed lengths while custom properties retain full precision.
  assert.ok(menu.slice(2,4).every(value=>value.endsWith('px')))
  assert.ok(Math.abs(parseFloat(menu[2])-parseFloat(menu[3]))<.00001)
  assert.equal(menu[4],reduced?'0s':'0.14s, 0.195s, 0.205s, 0.14s')
  wc.debugger.attach()
  try{
    for(const deviceScaleFactor of [1.25,2,1]){
      await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:800,height:585,deviceScaleFactor,mobile:false})
      await sleep(150)
      wc.sendInputEvent({type:'mouseMove',x:700,y:40})
      await sleep(35)
      const point=await js("(()=>{const b=$('.skill-menu button').getBoundingClientRect();return {x:Math.ceil(b.left+12),y:Math.ceil(b.top+10)}})()")
      wc.sendInputEvent({type:'mouseMove',...point})
      await sleep(250)
      const state=await js(`(()=>{
        const m=$('.skill-menu'),r=m.getBoundingClientRect(),b=by('box').getBoundingClientRect()
        return [devicePixelRatio,r.left-b.left,b.top-r.bottom,parseFloat(getComputedStyle(m).paddingLeft),m.scrollWidth-m.clientWidth,parseFloat(getComputedStyle(m).getPropertyValue('--scrollbar')),matchMedia('(resolution: '+devicePixelRatio+'dppx)').matches]
      })()`)
      console.log('emulated display change',state)
      assert.ok(Math.abs(state[0]-deviceScaleFactor)<1e-6)
      assert.equal(state[3],state[5])
      assert.ok(Math.abs(state[1])<1&&Math.abs(state[2]-8)<1&&state[4]<2)
      assert.ok(Math.abs(state[3]*deviceScaleFactor-Math.round(6*deviceScaleFactor))<.01)
    }
  }finally{
    await wc.debugger.sendCommand('Emulation.clearDeviceMetricsOverride')
    wc.debugger.detach()
  }
  await act("$('.skill-menu').hidePopover()")
  console.log('PASS style matrix and motion')
}
