// Run in the isolated review client. Record independent failures in one pass.
const assert=require('node:assert/strict')
module.exports=async({win,wc,js,act,wait,close,sleep})=>{
  const issues=[]
  function check(name,ok,data){
    console.log(ok?'PASS':'FAIL',name,JSON.stringify(data))
    if(!ok)issues.push(name)
  }
  const key=async keyCode=>{
    for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode})
    await sleep(60)
  }
  const pointer=(type,x,y)=>wc.sendInputEvent({type,x,y,...(type==='mouseMove'?{}:{button:'left',clickCount:1})})
  async function click(node,dx=0,edge=0){
    const [x,y]=await js(`(()=>{const r=(${node}).getBoundingClientRect();return [Math.round(r.left+r.width*(.5+${edge})),Math.round(r.top+r.height/2)]})()`)
    pointer('mouseMove',x,y)
    pointer('mouseDown',x,y)
    if(dx)pointer('mouseMove',x+dx,y)
    pointer('mouseUp',x+dx,y)
    await sleep(70)
  }
  wc.debugger.attach('1.3')
  await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true})
  win.focus();wc.focus()
  await wait('document.hasFocus()')
  await act(`modeButtons[0].focus();window.trace=[]
    for(const name of ['focusin','focusout','keydown','scroll','toggle','pointerout','pointerover'])document.addEventListener(name,e=>{
      trace.push([name,e.key,e.target.ariaLabel||e.target.id||e.target.className,e.target.matches?.(':focus-visible'),e.newState])
    },true)`)
  const tabTo=async(name,id,text)=>{
    await key('Tab')
    const state=await js("[document.activeElement.id,$('#tooltip:popover-open')?.textContent,document.activeElement.ariaLabel]")
    check(name+' tooltip',state[0]===id&&!!state[1]&&state[1]===(text??state[2]),state)
  }
  await act("by('profile').focus()")
  // Conversations with messages have a directory button before the summary.
  if(await js("by('directory').getClientRects().length>0"))await tabTo('Directory','directory','对话目录与收藏')
  await tabTo('Summary','summary-toggle','会话摘要')
  await tabTo('Workspace','web-toggle')
  await act("by('add').focus()")
  await tabTo('Tab','studio','工作工具')
  await act('modeButtons[0].focus()')
  for(const [k,i] of [['End',2],['Home',0],['Right',1],['Left',0]]){
    await key(k)
    await wait('ready&&!opening&&chat.mode==='+i)
    await sleep(65)
    const state=await js(`[modeButtons.indexOf(document.activeElement),$('#tooltip:popover-open')?.textContent,modes[${i}][0]]`)
    console.log(k,JSON.stringify(await js('trace.splice(0)')))
    check('mode '+k,state[0]===i&&state[1]===state[2],state)
  }
  await act("settings();manageFeatures();by('options-compact').previousElementSibling.querySelector('button').click();by('options-compact').querySelector('[value=ask]').click()")
  await sleep(370)
  const edges=await js(`(()=>{
    const n=by('options-compact'),r=n.querySelector('.segments').getBoundingClientRect()
    const field=n.querySelector('input'),txt=document.createRange()
    txt.selectNodeContents(field.parentElement.firstChild)
    return [txt.getBoundingClientRect().left-r.left,r.right-field.getBoundingClientRect().right]
  })()`)
  check('threshold',edges.every(v=>Math.abs(v)<.1),edges)
  await close()
  await act(`window.counts=[0,0];window.testTrack=numberSlider({id:'test-precision',min:1,max:100,value:60,allowOverflow:true,unit:'',oninput(){counts[0]++},onchange(){counts[1]++}})
    testTrack.style.cssText+=';position:fixed;top:160px;left:100px;width:256px;z-index:20';document.body.append(testTrack)`)
  for(const n of [60,63,37,150,1,100]){
    await act('testTrack.setValue('+n+');counts=[0,0]')
    await sleep(250)
    await click('testTrack.firstChild')
    await click('testTrack.firstChild',3,-.32)
    const state=await js('[testTrack.ariaValueNow,...counts]')
    check('thumb '+n,state.join()===[n,0,0].join(),state)
  }
  await act("testTrack.setValue(150);counts=[0,0];testTrack.addEventListener('pointerdown',e=>window.testPointer=e.pointerId,{once:true})")
  await sleep(250)
  const origin=await js("(()=>{const r=testTrack.firstChild.getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]})()")
  pointer('mouseDown',...origin)
  pointer('mouseMove',origin[0]-72,origin[1])
  await wait("testTrack.classList.contains('dragging')&&Number(testTrack.ariaValueNow)<100")
  await act("testTrack.dispatchEvent(new PointerEvent('pointercancel',{pointerId:testPointer}))")
  pointer('mouseUp',origin[0]-72,origin[1])
  await sleep(255)
  check('cancel overflow drag',await js("testTrack.ariaValueNow==='150'&&counts[1]===0"),await js('[testTrack.ariaValueNow,...counts]'))
  await click('testTrack.children[1]')
  check('visible tick',await js("testTrack.ariaValueNow==='1'"),await js('testTrack.ariaValueNow'))
  await sleep(240)
  await click('testTrack.firstChild',4)
  check('drag threshold',await js('testTrack.ariaValueNow>1'),await js('testTrack.ariaValueNow'))
  await act("testTrack.remove()")
  for(const [keyName,id,n] of [['attachment','attachment-limit-range',63],['attachment','attachment-limit-range',37],['code-fold','code-fold-lines-range',150],['sound','reminder-volume',60]]){
    const open=async()=>{
      const section=keyName==='sound'?"settings('alerts')":keyName==='attachment'?"settings('interaction')":'settings();manageFeatures()'
      await act(section+";by('options-"+keyName+"').previousElementSibling.querySelector('button').click()")
      await sleep(350)
      await act("window.rangeTest=by('"+id+"');rangeTest.scrollIntoView({block:'center'})")
      await sleep(90)
    }
    await open()
    if(keyName==='sound'){
      await act('rangeTest.focus()')
      await key('Home')
      await wait("by('reminder-sound').ariaChecked==='false'&&by('summary-sound').textContent.includes('· 0%')")
      await key('End')
      for(const v of [90,80,70,60]){
        await key('PageDown')
        await wait("by('summary-sound').textContent.includes('· "+v+"%')")
      }
      assert.equal(await js("by('reminder-sound').ariaChecked"),'true')
    }else{
      if(keyName==='code-fold'&&await js("by('code-fold-lines').disabled"))
        await act("by('options-code-fold').previousElementSibling.querySelector('[role=switch]').click()")
      await act("window.num=rangeTest.nextElementSibling;num.focus();num.value="+n+";num.oninput();num.onchange?.();num.blur()")
      console.log('saved',await js('[document.hasFocus(),num.id,num.value,info.attachmentLimit.mb,features.foldLines]'))
      await wait((keyName==='code-fold'?'features.foldLines':'info.attachmentLimit.mb')+'==='+n)
    }
    await sleep(270)
    await click('rangeTest.firstChild')
    await click('rangeTest.firstChild',3,.30)
    await close()
    await open()
    const state=await js("[rangeTest.ariaValueNow,rangeTest.firstChild.textContent,rangeTest.nextElementSibling.value]")
    check('reopen '+id+' '+n,state.every(v=>parseInt(v)===n),state)
    await close()
  }
  await act("studio.open('models')")
  await wait("!!$('.studio .form-select')")
  await sleep(360)
  await act(`window.picker=$('.studio .form-select')
    window.detail=el('details','run-detail')
    detail.append(el('summary','','工具详情'),el('pre','','示例'))
    $('.studio-body').prepend(detail)
    window.trackFrames=(n,p)=>{
      const data=[]
      const sample=()=>{const s=getComputedStyle(n,p)
        data.push([s.marginTop,s.marginBottom,s.rotate,s.transitionDuration,s.transformOrigin,s.width,s.height])
        if(data.length<90)requestAnimationFrame(sample)
      }
      sample()
      return data
    }`)
  for(const motion of [true,false]){
    await act("features.set('motion',"+motion+");motion.sync();window.f1=trackFrames(picker.firstChild,'::after');window.f2=trackFrames(detail.firstChild,'::after')")
    await sleep(60)
    await act('detail.open=true')
    await wc.executeJavaScript('picker.focus();picker.showPicker()',true)
    await wait("picker.matches(':open')")
    await sleep(80)
    assert.ok(await js("picker.matches(':open')&&document.activeElement.tagName==='OPTION'"))
    await key('Escape')
    await act('detail.open=false')
    await sleep(290)
    assert.ok(await js("!picker.matches(':open')&&getComputedStyle(picker.firstChild,'::after').rotate==='0deg'&&getComputedStyle(detail.firstChild,'::after').rotate==='0deg'"))
    const enabled=await js("document.body.classList.contains('motion')")
    for(const f of ['f1','f2']){
      const data=await js(f+'.slice()'),offsets=[...new Set(data.map(a=>a.slice(0,2).join()))],angles=[...new Set(data.map(a=>a[2]))]
      const center=data.every(a=>a[4]==='7.5px 7.5px'&&a[5]==='15px'&&a[6]==='15px')
      check('arrow '+f+' motion='+enabled,center&&offsets.length===1&&angles.length>=(enabled?3:2)&&data[0][3]===(enabled?'0.205s':'0s'),{offsets,angles,frames:data.length,ms:data[0][3],origin:data[0][4]})
    }
  }
  await close()
  for(const version of [true,false]){
    const metrics=await js(`(()=>{
      const v=${version},d=insights.dialog('双栏测量','change-dialog'),cols=el('section',v?'compare-answers':'compare-results')
      const ports=[],answers=[]
      for(let i=0;i<2;i++){
        const col=el(v?'div':'section',v?'':'studio-stack compare-column'),answer=comparisonAnswer('示例'),port=v?el('div','version-viewport'):answer
        if(v)port.append(answer)
        col.append(port);cols.append(col);ports.push(port);answers.push(answer)
      }
      d.append(cols);d.showModal();d.style.animation='none';d.style.transition='none'
      const read=()=>{
        const divider=cols.lastChild.getBoundingClientRect().left
        const line=parseFloat(getComputedStyle(cols.lastChild).borderLeftWidth)
        return [divider-answers[0].firstChild.getBoundingClientRect().right,answers[1].firstChild.getBoundingClientRect().left-divider-line,...ports.map(n=>n.scrollHeight>n.clientHeight)]
      }
      const rows=[read()]
      for(const a of answers){a.append(el('div','', '内容 '.repeat(3000)));rows.push(read())}
      ports[0].scrollTop=80;ports[0].classList.add('bar-active')
      rows.push(read(),ports.map(n=>n.scrollTop))
      d.close();return rows
    })()`)
    check(version?'versions':'models',metrics.slice(0,4).every((row,i)=>row.slice(0,2).every(n=>Math.abs(n-12)<.1)&&row[2]===(i>0)&&row[3]===(i>1))&&metrics[4][0]>0&&metrics[4][1]===0,metrics)
    await sleep(200)
  }
  wc.debugger.detach()
  assert.deepEqual(issues,[])
}
