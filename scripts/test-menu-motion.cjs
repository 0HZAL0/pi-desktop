// Run through the isolated Electron fixture in review.cjs (PI_MENU_CHECK=1).
const {app}=require('electron')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
module.exports=async({js,act,wait,sleep,library,gate})=>{
  const base=app.getPath('userData')
  assert.match(path.basename(base),/^pi-test-/)
  const reduced=process.argv.includes('--force-prefers-reduced-motion')
  assert.equal(await js("document.body.classList.contains('motion')"),!reduced)
  await act(`window.menuTimings=node=>Object.fromEntries(node.getAnimations()
    .filter(a=>['opacity','transform','display','overlay','translate','scale'].includes(a.transitionProperty))
    .map(a=>[a.transitionProperty,a.effect.getTiming().duration]))`)
  const check=async(selector,open,enabled=!reduced)=>{
    const entry=await js(`(()=>{
      ${open}
      const m=$('${selector}')
      if(!m?.offsetWidth)return null
      window.menuTest=m
      const frames=m.getAnimations().find(a=>a.transitionProperty==='transform')?.effect.getKeyframes()
      const from=new DOMMatrix(frames?.[0].transform)
      // Chromium serializes CSS transition keyframes in device pixels.
      return {timings:menuTimings(m),scale:from.a,y:from.f/devicePixelRatio}
    })()`)
    assert.ok(entry,selector+' did not open')
    assert.deepEqual(entry.timings,enabled?{opacity:140,transform:195}:{},selector)
    if(enabled){
      assert.ok(Math.abs(entry.scale-.975)<.001,selector+' initial scale')
      assert.ok(Math.abs(entry.y-8)<.01,selector+' initial offset '+entry.y)
    }
    const expand=await js(`new Promise(resolve=>requestAnimationFrame(()=>{
      const a=menuTest.getAnimations().find(a=>a.effect.getKeyframes()[0].height)
      if(!a)return resolve(null)
      const [first,last]=a.effect.getKeyframes()
      resolve([a.effect.getTiming().duration,menuTest.id==='context-card'?last.height==='auto':parseFloat(first.height)<parseFloat(last.height)])
    }))`)
    if(!enabled||['#cite-selection','#popconfirm'].includes(selector))assert.equal(expand,null,selector)
    else assert.deepEqual(expand,[235,true],selector+' expansion')
    await wait("!menuTest.getAnimations().length")
    const exit=await js(`(()=>{
      const m=menuTest,r=m.getBoundingClientRect()
      const before=[m.offsetWidth,m.offsetHeight,getComputedStyle(m).flexDirection]
      if(m.popover)m.hidePopover()
      else m.hidden=true
      return {before,after:[m.offsetWidth,m.offsetHeight,getComputedStyle(m).flexDirection],
        timings:menuTimings(m),pointer:getComputedStyle(m).pointerEvents,
        fits:r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1}
    })()`)
    assert.ok(exit.fits,selector+' bounds')
    if(enabled){
      assert.deepEqual(exit.after,exit.before,selector+' layout on exit')
      assert.equal(exit.pointer,'none',selector+' exit hit test')
      assert.equal(exit.timings.opacity,105,selector)
      assert.equal(exit.timings.transform,110,selector)
    }else assert.equal(exit.after[0],0,selector+' instant exit')
    await wait('!menuTest.offsetWidth')
    console.log('PASS',selector,entry.timings)
  }
  await check('#model-menu',"by('model').click()")
  await check('#effort-menu',"by('effort-menu').showPopover({source:by('effort')})")
  await check('#assistant-menu',"by('assistant').click()")
  await check('#attachment-menu',"by('add').click()")
  if(!reduced){
    const frames=await js(`(async()=>{
      const menu=by('attachment-menu'),frame=()=>new Promise(requestAnimationFrame)
      by('add').click()
      await frame()
      const size=menu.getAnimations().find(a=>a.effect.getKeyframes()[0].height)
      const [first,last]=size.effect.getKeyframes().map(f=>parseFloat(f.height))
      for(const a of menu.getAnimations())if(a.transitionProperty)a.finish()
      await frame()
      size.currentTime=35
      const middle=menu.offsetHeight
      const footer=menu.querySelector('small').offsetHeight
      const firstRow=menu.querySelector('button').offsetHeight
      menu.hidePopover()
      await frame()
      await frame()
      const closing=menu.offsetHeight
      by('add').click()
      await frame()
      const reopened=menu.getAnimations().filter(a=>a.effect.getKeyframes()[0].height)
      return {first,middle,last,footer,firstRow,closing,fresh:reopened.length===1&&reopened[0]!==size}
    })()`)
    assert.ok(frames.first>=frames.footer+frames.firstRow&&frames.first<frames.middle&&frames.middle<frames.last,JSON.stringify(frames))
    assert.ok(Math.abs(frames.closing-frames.middle)<=1&&frames.fresh,JSON.stringify(frames))
    await wait("!by('attachment-menu').getAnimations().length")
    await act("by('attachment-menu').hidePopover()")
    await wait("!by('attachment-menu').offsetWidth")
    console.log('PASS attachment shell, midway close and immediate reopen',frames)
  }
  await check('#context-card',"by('context-ring').click()")
  if(!reduced)for(const quick of [false,true]){
    const sample=await js(`(async()=>{
      const m=by('context-card'),ring=by('context-ring'),q=m.querySelector('details')
      ring.click()
      q.open=${quick}
      await new Promise(requestAnimationFrame)
      const size=m.getAnimations().find(a=>a.effect.getKeyframes()[0].height)
      const row=m.firstElementChild,read=()=>[m.offsetHeight,row.offsetWidth]
      size.pause()
      size.currentTime=0
      const start=read(),shell=row.offsetHeight+2*row.offsetTop+m.offsetHeight-m.clientHeight
      size.currentTime=45
      const middle=read()
      // Let ::details-content finish while the outer card is paused mid-flight.
      if(q.open)await new Promise(resolve=>setTimeout(resolve,300))
      const expanded=q.offsetHeight>q.querySelector('summary').offsetHeight+20
      size.currentTime=size.effect.getTiming().duration-1
      const penultimate=read()
      size.finish()
      const end=read()
      m.hidePopover()
      return {shell,start,middle,expanded,penultimate,end}
    })()`)
    const {shell,start,middle,penultimate,end}=sample
    assert.equal(sample.expanded,quick,JSON.stringify(sample))
    assert.ok(Math.abs(start[0]-shell)<=2&&start[0]<middle[0]&&middle[0]<end[0],JSON.stringify(sample))
    assert.ok(Math.abs(penultimate[0]-end[0])<=1,JSON.stringify(sample))
    assert.ok([start,middle,penultimate].every(frame=>frame[1]===end[1]),JSON.stringify(sample))
    console.log('PASS stable meter rows and final height',quick,sample)
    await wait("!by('context-card').offsetWidth")
    await act("by('context-card').querySelector('details').open=false")
  }
  const track=await js(`(()=>{
    const h={trigger:by('model'),wheel:true}
    startQuickPick(h)
    return {entry:menuTimings(quickMenu),track:menuTimings(h.track),
      expand:quickMenu.getAnimations().find(a=>a.animationName==='quick-expand')?.effect.getTiming().duration,
      pointer:getComputedStyle(quickMenu).pointerEvents,step:h.step}
  })()`)
  assert.deepEqual(track,{entry:reduced?{}:{opacity:140},track:reduced?{}:{translate:195,scale:195},expand:reduced?undefined:235,pointer:'none',step:32})
  await act("quickMenu.hidePopover()")
  await wait("!quickMenu.offsetWidth")
  console.log('PASS wheel geometry and content entrance')
  await check('#cite-selection',"by('cite-selection').hidden=false")
  const context="$('#recent .recent-row').dispatchEvent(new MouseEvent('contextmenu',{clientX:innerWidth-10,clientY:innerHeight-10}))"
  await check('#session-menu',context)
  await check('#popconfirm',"confirmAction(by('model'),'archive','归档',async()=>{})")
  await check('#popconfirm',"confirmAction(by('model'),'delete','删除',async()=>{},'测试会话')")
  await act(context+";window.oldMenu=by('session-menu');"+context)
  assert.ok(await js("oldMenu.inert&&!oldMenu.id&&by('session-menu')!==oldMenu"))
  await wait("!oldMenu.isConnected&&!!$('#session-menu:popover-open')")
  await act("by('session-menu').hidePopover()")
  await wait("!$('.session-menu')")
  const root=path.join(base,'menu-motion')
  fs.mkdirSync(root)
  library.projectsByMode[2].folders.push(root)
  await js("openChat(null,2,"+JSON.stringify(root)+")")
  await wait("chat.mode===2&&ready")
  await check('#permission-menu',"by('permission').click()")
  await act("by('changes').dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}))")
  await wait("!!$('#tooltip:popover-open')")
  assert.ok(await js(`(()=>{
    const s=getComputedStyle(by('tooltip'))
    return s.pointerEvents==='none'&&s.transitionDuration.startsWith('${reduced?'0s':'0.14s, 0.195s'}')
  })()`))
  await act("by('changes').dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse'}))")
  await wait("!by('tooltip').offsetWidth")
  console.log('PASS passive tooltip motion')
  await check('#workspace-menu',"by('workspace-name').click()")
  await check('.skill-menu',"input.focus();input.value='/';input.dispatchEvent(new Event('input'))")
  await act("input.value='';input.dispatchEvent(new Event('input'))")

  const submenu=gate.next=Promise.withResolvers()
  await act(`chat.title='临时会话'
    input.focus();input.value='/rewind';input.dispatchEvent(new Event('input'))
    $('.skill-menu [data-command=rewind]').click()`)
  await wait("!!$('.skill-menu .slash-empty')")
  await sleep(230)
  assert.equal(gate.next,undefined)
  submenu.resolve([])
  await wait("$('.skill-menu').textContent.includes('没有可恢复的文件检查点')")
  assert.equal(await js("$('.skill-menu').getAnimations().some(a=>a.transitionProperty==='opacity')"),false)
  assert.ok(await js("document.activeElement===input"))
  await act("slashMenu.close();chat.title='';input.value='';input.dispatchEvent(new Event('input'))")
  console.log('PASS async submenu without replaying entrance or moving focus')

  const hold=async()=>{
    const pending=gate.next=Promise.withResolvers()
    await act("by('changes').click()")
    await wait("$('#changes-menu:popover-open .change-list')?.ariaBusy==='true'")
    assert.equal(await js("$('.change-list').offsetHeight"),0)
    await sleep(70)
    assert.equal(gate.next,undefined)
    return pending
  }
  const late=await hold()
  await act("by('changes').click()")
  const current=await hold()
  late.resolve([{time:1,files:[{name:'stale.txt'}]}])
  await sleep(50)
  assert.ok(await js("$('.change-list').ariaBusy==='true'&&!by('changes-menu').textContent.includes('stale.txt')"))
  await act(`window.menuLoaded=new Promise(resolve=>{
    const d=by('changes-menu'),list=d.querySelector('.change-list')
    const obs=new MutationObserver(()=>{
      if(!list.querySelector('button'))return
      obs.disconnect()
      const times=n=>n.getAnimations().filter(a=>!a.transitionProperty).map(a=>{
        const t=a.effect.getTiming()
        return [t.duration,t.delay]
      })
      resolve([times(d),times(list)])
    })
    obs.observe(list,{childList:true})
  })`)
  current.resolve([{time:1,files:Array.from({length:32},(_,i)=>({name:'log-'+i+'.txt',status:'修改'}))}])
  await wait("!!$('.change-list button')")
  assert.deepEqual(await js('menuLoaded'),reduced?[[],[]]:[[[235,0]],[]])
  await wait("!by('changes-menu').getAnimations({subtree:true}).length")
  assert.ok(await js("$('.change-list').scrollHeight>$('.change-list').clientHeight&&document.activeElement===$('.change-list button')"))
  await act("by('changes-menu').hidePopover()")
  await wait("!by('changes-menu').childElementCount")
  const failed=await hold()
  failed.reject(Error('测试读取失败'))
  await wait("!!$('.change-error')?.textContent&&$('.change-list').ariaBusy==='false'")
  await act("by('changes-menu').hidePopover()")
  await wait("!by('changes-menu').childElementCount")
  console.log('PASS delayed list, stale reply, rapid reopen, load failure and cleanup')

  // Even a same-turn result must expand, without a separate list fade.
  assert.deepEqual(await js(`(()=>{
    const d=by('changes-menu')
    by('changes').click()
    const finish=motion.measure(d)
    $('.change-list').append(el('p','','测试'))
    finish()
    const extra=d.getAnimations({subtree:true}).filter(a=>!a.transitionProperty).map(a=>a.effect.getTiming().duration)
    d.hidePopover()
    return extra
  })()`),reduced?[]:[235])
  await wait("!by('changes-menu').offsetWidth")
  await act("features.set('motion',false);motion.sync()")
  await check('#model-menu',"by('model').click()",false)
  console.log('PASS first-frame render and disabled motion')
}
