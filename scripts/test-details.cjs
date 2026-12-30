const assert=require('node:assert/strict')
module.exports=async({win,wc,js,act,wait,close,sleep,library})=>{
  const key=async keyCode=>{
    for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode})
    await sleep(90)
  }
  const mouse=(type,x,y)=>wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),...(type==='mouseMove'?{}:{button:'left',clickCount:1})})
  const sample=async(name,code)=>{const data=await js('(()=>{'+code+'})()');console.log(name,JSON.stringify(data));return data}
  library.resources={'assistant:default':{mcp:[{id:'a',url:'https://example.org/mcp',on:true}],skills:[{id:'b',title:'样例',body:'测试',on:true}]}}
  await act("studio.open('mcp')")
  await wait("!!$('.studio [role=switch]')")
  await sleep(350)
  const coords=await sample('scroll before/after',`
    const area=$('.studio-body'), pad=el('div','')
    pad.style.minHeight='1200px'
    const pos=()=>['.studio .segments','.studio-item','.studio-access [role=switch]','.studio input'].map(k=>$(k).getBoundingClientRect().right)
    const a=pos(),fits=area.scrollHeight<=area.clientHeight
    area.firstChild.append(pad)
    const b=pos(),long=area.scrollHeight>area.clientHeight
    pad.remove()
    return {a,b,fits,long,dpr:devicePixelRatio}`)
  const number=await sample('volume 60',`
    const n=numberSlider({id:'probe',min:0,max:100,value:60,unit:'%',oninput(){}})
    $('.studio-body').prepend(n)
    const result=[n.firstChild.textContent,...[...n.querySelectorAll('.number-tick')].map(t=>getComputedStyle(t).opacity)]
    n.remove()
    return result`)
  assert.ok(Math.abs(coords.a[0]-coords.a[1])<.1)
  const values=await sample('ticks',`
    const state=[]
    for(const min of [0,1]){
      const s=numberSlider({id:'test',min,max:100,value:min,unit:'',allowOverflow:true,oninput(){}})
      $('.studio-body').prepend(s)
      for(const value of [min,min+1,12,24,25,26,37,49,50,51,60,67,74,75,76,88,99,100,150]){
        s.setValue(value)
        const i=value<=25?(value-min)/(25-min):Math.min(4,value/25)
        if(s.firstChild.textContent!==String(value)||s.ariaValueNow!==String(value))return 'thumb '+value
        const visible=[...s.querySelectorAll('.number-tick')].filter(t=>!t.classList.contains('covered')).map(t=>+t.textContent)
        if(visible.some(v=>Math.abs((v===min?0:v/25)-i)<.8))return 'collision '+value
        if([min,25,50,75,100].includes(value)&&visible.length!==4)return 'missing '+value
        if(value===60)state.push(visible)
      }
      s.remove()
    }
    return state`)
  assert.deepEqual(values,[[0,25,100],[1,25,100]])
  await act("window.vol=numberSlider({id:'probe',min:0,max:100,value:60,unit:'%',oninput(){}});$('.studio-body').prepend(vol);vol.focus()")
  for(const [code,n] of [['Home',0],['PageUp',10],['Right',11],['End',100],['Left',99],['PageDown',89]]){
    await key(code)
    assert.equal(await js('vol.ariaValueNow'),String(n))
  }
  await act('vol.setValue(50)')
  await sleep(265)
  const [x,y]=await js("(()=>{const r=vol.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
  mouse('mouseDown',x,y);mouse('mouseMove',x+55,y)
  await wait("vol.classList.contains('dragging')")
  assert.ok(await js("Number(vol.ariaValueNow)>50&&getComputedStyle(vol.firstChild).transitionDuration==='0s'"))
  await act("vol.dispatchEvent(new PointerEvent('pointercancel',{pointerId:1,bubbles:true}))")
  mouse('mouseUp',x+55,y)
  assert.equal(await js('vol.ariaValueNow'),'50')
  await act('vol.remove()')
  await close()
  const approval=await sample('select',`
    changeUI.event({type:'approval',folder:'demo',path:'preview.txt',preview:'content'})
    return [...$('.approval').children].map(n=>getComputedStyle(n).userSelect)`)
  win.focus()
  wc.focus()
  await wait("document.hasFocus()")
  const target=await js("(()=>{const n=$('.approval bdi'),r=n.getBoundingClientRect();return [r.x+1,r.y+r.height/2]})()")
  mouse('mouseDown',...target)
  wc.sendInputEvent({type:'mouseMove',x:Math.round(target[0]+150),y:Math.round(target[1]),modifiers:['leftButtonDown']})
  mouse('mouseUp',target[0]+150,target[1])
  await sleep(120)
  const selection=await sample('drag selection',`return [String(getSelection()),!!$('.approval button:not(:disabled)'),getComputedStyle($('.approval button')).userSelect]`)
  assert.ok(selection[0].includes('review.txt')&&selection[1]&&selection[2]==='none')
  const copied=await wc.executeJavaScript(`(()=>{
    let text=''
    document.addEventListener('copy',e=>{text=String(getSelection());e.preventDefault()},{once:true})
    document.execCommand('copy')
    return text
  })()`,true)
  assert.equal(copied,selection[0])
  console.log('PASS approval selection and intercepted copy without authorizing')
  await act("$('.approval').remove();window.aResult=ask('clearUsage','样例')")
  await sleep(280)
  const danger=await sample('clear',`return [getComputedStyle(by('confirm-enter')).backgroundColor,getComputedStyle(document.body).getPropertyValue('--danger')]`)
  const rapid=await sample('reopen',`
    const old=confirmation
    window.oldDialog=old
    old.close('cancel')
    window.bResult=ask('link','https://example.org')
    return [old.isConnected,old.inert,document.querySelectorAll('#confirm-enter').length,document.activeElement.id]`)
  const animated=await js("document.body.classList.contains('motion')")
  const frame=await sample('retiring',`return [oldDialog.isConnected,oldDialog.inert,oldDialog.getAnimations({subtree:true}).filter(a=>a.transitionProperty==='opacity').map(a=>a.effect.getTiming().duration)]`)
  if(animated)assert.ok(frame[0]&&frame[1]&&frame[2].includes(110)&&frame[2].includes(125))
  await sleep(250)
  await key('Escape')
  await sleep(200)
  assert.ok(coords.fits&&coords.long)
  assert.deepEqual(coords.a,coords.b)
  assert.deepEqual(number,['60','1','1','0','0','1'])
  assert.deepEqual(approval.slice(1,4),['text','text','text'])
  assert.deepEqual(rapid,[true,true,1,'confirm-cancel'])
  assert.ok(await js("!oldDialog.isConnected&&!confirmation.open"))
  assert.deepEqual(await js('Promise.all([aResult,bResult])'),[false,false])
  const clicks=(x,y)=>{mouse('mouseDown',x,y);mouse('mouseUp',x,y)}
  await js("insights.dashboard()")
  await sleep(330)
  const usage=await sample('usage edge',`
    const r=$('.usage-report'),content=r.firstChild,t=$('.usage-scope')
    const rect=()=>content.getBoundingClientRect().right
    const before=rect(),limit=t.getBoundingClientRect().right
    const h=r.style.height
    r.style.height='60px'
    const after=rect()
    r.style.height=h
    return [before,after,limit]`)
  assert.ok(usage.every(x=>Math.abs(x-usage[0])<.1))
  await act("window.fieldTest=$('.usage-scope select');fieldTest.onchange=null;fieldTest.focus()")
  const optionWidth=async count=>{
    await act("fieldTest.setItems(Array.from({length:"+count+"},(_,i)=>[i,'条目 '+i]),0)")
    await wc.executeJavaScript("fieldTest.showPicker()",true)
    await sleep(240)
    return sample('picker '+count,`
      const n=fieldTest.querySelector('.form-options'),r=n.getBoundingClientRect()
      return [n.firstChild.getBoundingClientRect().width,n.scrollHeight>n.clientHeight,r.x,r.y,r.width,r.height]`)
  }
  const short=await optionWidth(3)
  await key('Escape');await sleep(180)
  const long=await optionWidth(55)
  assert.ok(short[0]>0&&Math.abs(short[0]-long[0])<.1&&!short[1]&&long[1])
  const bar=async selector=>{
    const point=await js("(()=>{const r=$('"+selector+"').getBoundingClientRect();return [r.right-2,r.top+12]})()")
    const read=()=>sample('bar',`const n=$('${selector}'),s=getComputedStyle(n);return [s.getPropertyValue('--bar-alpha'),s.getPropertyValue('--bar-width'),s.transitionDuration,n.scrollTop]`)
    mouse('mouseMove',...point);await sleep(260)
    const hover=await read()
    assert.equal(hover[0],'1')
    if(animated)assert.ok(hover[2].includes('0.205s')&&hover[2].includes('0.14s'))
    mouse('mouseDown',...point)
    wc.sendInputEvent({type:'mouseMove',x:Math.round(point[0]-25),y:Math.round(point[1]+75),modifiers:['leftButtonDown']})
    await sleep(760)
    const held=await read()
    mouse('mouseUp',point[0]-25,point[1]+75)
    mouse('mouseMove',point[0]-44,point[1]+77)
    assert.ok(held[0]==='1'&&held[3]>0)
    await sleep(820)
    assert.equal((await read())[0],'0')
  }
  await bar('.form-select:open .form-options')
  const fieldState=()=>sample('select focus',`return [fieldTest.value,fieldTest.matches(':open'),document.activeElement.tagName,document.activeElement.className,document.activeElement.textContent.slice(0,10)]`)
  await fieldState();await key('End');await fieldState();await key('Enter');await fieldState()
  assert.ok(await js("fieldTest.value==='54'&&document.activeElement===fieldTest"))
  await close()
  await act("input.value='/';input.dispatchEvent(new Event('input'))")
  await wait("!!$('.skill-menu:popover-open')")
  await sleep(300)
  const menu=await sample('skills before/after',`
    const n=$('.skill-menu:popover-open .slash-options'),width=()=>n.firstChild.getBoundingClientRect().width
    const before=width()
    for(let i=0;i<60;i++)n.append(n.firstChild.cloneNode(true))
    return [before,width()]`)
  assert.ok(Math.abs(menu[0]-menu[1])<.1)
  await bar('.skill-menu:popover-open .slash-options')
  await close()
  console.log('PASS scrollports, keyboard, focus and scrollbar motion')
  await act("studio.open('mcp')")
  const ready=()=>wait("!!$('.studio[open] .remove-resource')&&$('.studio-body').ariaBusy==='false'")
  const openPop=async()=>{
    await ready()
    await act("$('.remove-resource').click()")
    await wait("!!$('#popconfirm:popover-open')")
    assert.equal(await js("by('popconfirm').textContent"),'移除取消')
  }
  const goTab=async page=>{
    await act("$('.studio .segments').selectOption('"+page+"')")
    await wait("$('.studio-body').firstChild.dataset.page==='"+page+"'&&$('.studio-body').ariaBusy==='false'")
    await sleep(260)
  }
  await ready();await sleep(300)
  for(const kind of ['mcp','skills']){
    await goTab(kind)
    await openPop()
    await act("$('#popconfirm button:first-child').dispatchEvent(new MouseEvent('click',{bubbles:true,detail:2}))")
    await act("$('#popconfirm button:last-child').click()")
    await openPop()
    await key('Escape')
    await wait("!by('popconfirm')&&$('.studio').open")
    await openPop()
    const point=await js("(()=>{const r=$('.studio header').getBoundingClientRect();return [r.x+22,r.y+14]})()")
    clicks(...point)
    await wait("!by('popconfirm')")
    await openPop()
    await goTab('sync')
    assert.equal(await js("!!by('popconfirm')"),false)
    await goTab(kind)
    assert.equal(library.resources['assistant:default'][kind].length,1)
    await openPop()
    await sleep(290)
    await act("window.approveBtn=$('#popconfirm button:first-child');approveBtn.click();approveBtn.click()")
    await wait("$('.studio').open&&!$('.studio .remove-resource')&&$('.studio-body').ariaBusy==='false'")
    assert.equal(library.resources['assistant:default'][kind].length,0)
  }
  await close()
  console.log('PASS cancel, double click, escape, outside, tab change, confirmed scoped removal')
  for(const dark of [false,true]){
    await act("theme("+dark+");window.requestResult=ask('clearUsage','isolated sample')")
    await sleep(290)
    const point=await js("(()=>{window.testBtn=by('confirm-enter');const r=testBtn.getBoundingClientRect();return {x:Math.round(r.left+12),y:Math.round(r.top+12)}})()")
    const color=()=>js(`(()=>{
      const s=getComputedStyle(testBtn),c=document.createElement('canvas').getContext('2d')
      const brightness=value=>{
        c.fillStyle=value;c.fillRect(0,0,1,1)
        const [r,g,b]=Array.from(c.getImageData(0,0,1,1).data,v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
        return .2126*r+.7152*g+.0722*b+.05
      }
      const ratio=brightness(s.color)/brightness(s.backgroundColor)
      return [s.backgroundColor,Math.max(ratio,1/ratio)]
    })()`)
    win.focus()
    wc.focus()
    await wait("document.hasFocus()")
    const states=[await color()]
    wc.sendInputEvent({type:'mouseMove',...point})
    await sleep(190);states.push(await color())
    wc.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point})
    await wait("testBtn.matches(':active')")
    await sleep(100);states.push(await color())
    wc.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:point.x-100,y:point.y})
    wc.sendInputEvent({type:'mouseMove',x:25,y:120})
    console.log('contrast normal/hover/pressed',states)
    assert.ok(states.every(s=>s[1]>=4.5))
    assert.equal(new Set(states.map(s=>s[0])).size,3)
    win.focus()
    wc.focus()
    await wait("document.hasFocus()")
    await act("testBtn.focus()")
    for(const modifiers of [['shift'],[]]){
      for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'Tab',modifiers})
      await sleep(60)
    }
    assert.ok(await js("document.activeElement===testBtn"))
    assert.notEqual(await js("getComputedStyle(testBtn).outlineStyle"),'none')
    await act("testBtn.disabled=true")

    assert.equal(states[0][0],dark?'rgb(255, 150, 135)':'rgb(183, 67, 54)')
    assert.equal(await js("getComputedStyle(testBtn).opacity"),'0.5')
    clicks(40,120)
    await wait('!confirmation.open')
    assert.equal(await js('requestResult'),false)
    await sleep(170)
  }
  for(const kind of ['purge','retention','deleteWorkflow','clearMessages','removeProject','eraseNote','link']){
    await act("window.decision=ask('"+kind+"','样例')")
    assert.equal(await js("confirmation.dataset.tone==='danger'"),kind!=='link')
    await act("by('confirm-cancel').click()")
    assert.equal(await js('decision'),false)
  }
  await act("features.set('motion',false);motion.sync();window.firstChoice=ask('purge','样例');by('confirm-enter').click();window.secondChoice=ask('link','样例');by('confirm-cancel').click()")
  assert.deepEqual(await js('Promise.all([firstChoice,secondChoice])'),[true,false])
  await wait("!$('.confirmation')")
  console.log('PASS danger colors, pointer and focus states, semantic actions, outside and rapid results')

}
