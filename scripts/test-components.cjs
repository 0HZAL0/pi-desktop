// Electron + isolated local fixture only. PI_COMPONENT_CHECK=1 scripts/review.cjs --smoke
const assert=require('node:assert/strict')
module.exports=async({win,wc,js,act,wait,close,sleep,gate,db,library})=>{
  const hold=key=>gate[key]={started:Promise.withResolvers(),done:Promise.withResolvers()}
  const sample=async(label,expr)=>{const r=await js(expr);console.log(label,JSON.stringify(r));return r}
  // Allow the models and sync pages to have distinct heights instead of hitting the same viewport cap.
  win.setSize(1240,1140)
  await sleep(250)
  await act("theme(true);studio.open('models')")
  await wait("!!$('.studio .primary')")
  await sleep(300)
  const first=await sample('tool',`(()=>{
    const b=$('.studio header button'),s=getComputedStyle($('.studio .primary'))
    return [b.offsetWidth,b.querySelector('svg').clientWidth,s.backgroundColor,s.color]
  })()`)
  const delayed=hold('web')
  await act(`window.trace=[];window.traceActive=true
    window.watchTab=()=>{
      if(!traceActive)return
      const d=$('.studio[open]'),body=d.querySelector('.studio-body')
      trace.push([Math.round(performance.now()),d.offsetHeight,body.innerText.trim().length,
        d.querySelector('header').offsetTop, d.querySelector('.segments').offsetTop])
      if(traceActive)requestAnimationFrame(watchTab)
    }
    watchTab();$('.studio .segments').selectOption('web')`)
  await delayed.started.promise
  await sleep(180)
  const interim=await sample('delayed',"[trace[0],trace.at(-1)]")
  await act("$('.studio .segments').selectOption('sync')")
  await sleep(320)
  delayed.done.resolve()
  await sleep(110)
  await act('traceActive=false')
  const trace=await sample('frames','trace')
  assert.ok(await js("$('.studio-body').innerText.includes('双向同步偏好')"))
  await close()
  await act("modelEditor({protocol:'gpt',models:[]},-1,()=>{})")
  await sleep(280)
  const reopen=await sample('rapid reopen',`(()=>{
    const old=$('.provider-dialog[open]');old.close()
    modelEditor({protocol:'gpt',models:[{id:'alternate'}]},0,()=>{})
    return [old.isConnected,old.inert,$('.provider-dialog[open] #provider-id').value]
  })()`)
  await close()
  const geometry=await sample('task dimensions',`[0,1,12,105,0].map(n=>{
    navigation.event({type:'tasks',tasks:Array.from({length:n},(_,id)=>({id})),unread:{},limit:3})
    return [n,by('summary-toggle').offsetWidth,by('studio').offsetLeft,by('title').offsetWidth,by('task-list').offsetWidth]
  })`)
  assert.deepEqual(first.slice(0,2),[34,18])
  assert.equal(interim[1][1],interim[0][1])
  assert.ok(trace.every(f=>f[2]&&f[3]===trace[0][3]&&f[4]===trace[0][4]))
  assert.deepEqual(reopen,[true,true,'alternate'])
  assert.ok(geometry.every(g=>g[1]===32&&g[2]===geometry[0][2]&&g[3]===geometry[0][3]&&g[4]===0))
  const motionOn=await js("document.body.classList.contains('motion')")
  if(motionOn)assert.ok(new Set(trace.map(f=>f[1])).size>5,'no intermediate heights')
  else assert.equal(new Set(trace.map(f=>f[1])).size,2)
  const hdr=await js("by('task-list').ariaLabel")
  assert.ok(hdr.includes('后台任务'))
  for(const n of [1,105,0]){
    await act("navigation.event({type:'tasks',tasks:Array.from({length:"+n+"},(_,id)=>({id})),unread:{},limit:3})")
    await sleep(190)
    const badge=await sample('badge',`(()=>{
      const b=by('task-list'),k=b.lastElementChild,s=getComputedStyle(k)
      const summary=by('summary-toggle')
      return [s.opacity,s.transitionDuration,b.ariaLabel,k.textContent,summary.offsetWidth,summary.offsetHeight,summary.classList.contains('has-activity')]
    })()`)
    assert.equal(badge[0],n?'1':'0')
    assert.equal(badge[1],motionOn?(n?'0.14s':'0.105s'):'0s')
    if(n){
      assert.ok(badge[2].includes(String(n)))
      assert.equal(badge[3],n>99?'99+':String(n))
    }
    assert.deepEqual(badge.slice(4),[32,32,n>0])
  }
  await act("studio.open('web')")
  await wait("!!$('.studio .studio-access')")
  for(const tab of ['mcp','skills','memory','models','tasks','sync','web']){
    await act("$('.studio .segments').selectOption('"+tab+"')")
    await wait("$('.studio-body').ariaBusy==='false'")
    assert.equal(await js("$('.studio-body').firstElementChild.dataset.page"),tab)
    assert.ok(await js("!!$('.studio-body').innerText.trim()&&!$('.studio-error').innerText"))
  }
  const fail=hold('mcp')
  await act("$('.studio .segments').selectOption('mcp')")
  await fail.started.promise
  fail.done.reject(Error('模拟载入失败'))
  await wait("$('.studio-body').innerText.includes('重新加载')")
  await act("$('.studio-body button').click()")
  await wait("!!$('.studio summary')")
  const paused=hold('web')
  await act("$('.studio .segments').selectOption('web')")
  await paused.started.promise
  await act("$('.studio').close();studio.open('sync')")
  paused.done.resolve()
  await sleep(320)
  assert.ok(await js("document.querySelectorAll('.studio').length===1&&$('.studio-body').innerText.includes('双向同步偏好')"))
  await close()
  await act("features.set('motion',false);motion.sync();studio.open('models')")
  await wait("!!$('.studio .primary')")
  await act("$('.studio .segments').selectOption('sync')")
  await wait("$('.studio-body').ariaBusy==='false'")
  assert.equal(await js("$('.studio').getAnimations({subtree:true}).length"),0)
  await close()
  await act("features.set('motion',true);motion.sync()")
  for(const fn of ["chooseRemote(['demo'],new Set(),'gpt',()=>{})","assistantEditor()","assistantEditor({id:'local-sample',name:'样例'},false)"]){
    await act(fn)
    await sleep(250)
    await act("window.retiring=$('.provider-dialog[open]');retiring.close();"+fn)
    await sleep(250)
    assert.ok(await js("!retiring.isConnected&&document.querySelectorAll('.provider-dialog').length===1&&!!$('.provider-dialog[open]:not([inert])')"))
    await close()
  }
  await act("assistantEditor();by('assistant-name').value='模拟编辑';by('assistant-name').oninput();$('.assistant-editor').requestClose()")
  await wait("by('unsaved').open")
  await act("by('unsaved').close('return')")
  await sleep(200)
  assert.ok(await js("$('.assistant-editor').open&&by('assistant-name').value==='模拟编辑'"))
  await close()
  console.log('PASS tabs, delay, reversal, stale response, failure, retry, disabled motion, editor reopen and unsaved return')
  for(const dark of [false,true]){
    await act("theme("+dark+");changeUI.event({type:'approval',tool:'edit',preview:'sample'});studio.open('models')")
    await wait("!!$('.studio .primary')")
    await sleep(280)
    const normal=await sample('action colors',`['.approval .primary','.studio .primary'].map(sel=>{
      const s=getComputedStyle($(sel));return [s.color,s.backgroundColor]
    })`)
    assert.deepEqual(normal[0],normal[1])
    const point=await js("(()=>{window.testBtn=$('.studio .primary');const r=testBtn.getBoundingClientRect();return {x:Math.round(r.left+12),y:Math.round(r.top+12)}})()")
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
    const states=[await color()]
    wc.sendInputEvent({type:'mouseMove',...point})
    await sleep(190);states.push(await color())
    wc.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point})
    await sleep(190);states.push(await color())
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
    assert.equal(await js("getComputedStyle(testBtn).opacity"),'0.5')
    await close()
    await act("$('.approval').remove()")
  }
  console.log('PASS primary contrast, hover, press, focus and disabled')
  const read=db.read
  const base=read()[0]
  const zeros={...base,stamp:Date.now(),input:0,output:0,cacheRead:0,cacheWrite:0,cost:0}
  const empty={...zeros,input:null,cost:null,output:null,cacheRead:null,cacheWrite:null}
  for(const [records,token,amount,notes] of [
    [[zeros],'0','0',0],[[empty],'未知','未知',2],[[zeros,empty],'≥ 0','≥ ',2],
    [[{...zeros,input:123456789012345,cost:123456789.123456},empty],'≥ 123','≥ ',2]
  ]){
    db.read=()=>records
    await js("insights.dashboard()")
    await sleep(280)
    const stats=await sample('cards',`[...document.querySelectorAll('.usage-cards>div')].map(c=>[c.querySelector('strong').textContent,c.querySelectorAll('small').length,c.scrollWidth-c.clientWidth,c.querySelector('strong').offsetTop])`)
    assert.ok(stats[0][0].includes(token)&&stats[2][0].includes(amount))
    assert.equal(stats.reduce((a,b)=>a+b[1],0),notes)
    assert.ok(stats.every(x=>x[2]<=1&&x[3]===stats[0][3]))
    await close()
  }
  db.read=read
  const source=['# A','## B','### C','#### D','##### E','###### F','**正文**','<input type="text">','[sample](javascript:alert(1))','- 进展','| 任务 | 状态 |\n| --- | --- |\n| 样例 | 完成 |'].join('\n\n')
  const probe=await sample('comparison',`(()=>{
    const p=comparisonAnswer(${JSON.stringify(source)})
    document.body.append(p)
    const result=['h1','h2','h3','h4','h5','h6','p'].map(tag=>parseFloat(getComputedStyle(p.querySelector(tag)).fontSize))
    result.push(!!p.querySelector('li')&&!!p.querySelector('strong')&&!!p.querySelector('table'),!!p.querySelector('input,script,a[href^="javascript:"],.message-actions'))
    p.remove()
    return result
  })()`)
  assert.deepEqual(probe,[22,20,18,17,16,15,15,true,false])
  console.log('PASS comparison typography, formatting, isolation and unsafe markup')
  console.log('PASS zero, unknown, missing and long metrics')
  const original=await js('chat.id')
  await act("$('.answer button[aria-label=编辑回答]').click();$('.message-editor textarea').value='## 修订版';$('.message-editor textarea').oninput();$('.message-editor').requestSubmit()")
  await wait("!opening && ready && article.innerText.includes('修订版')")
  assert.equal(await js('chat.id'),original)
  await act("$('button[aria-label=比较回答版本]').click()")
  await wait("!!$('.compare-answers')")
  assert.ok(await js("$('.version-actions button:last-child').disabled"))
  await act("document.querySelectorAll('.version-actions button:last-child')[1].click()")
  await wait("!opening && ready && article.innerText.includes('Hello')")
  assert.equal(await js('chat.id'),original)
  console.log('PASS selected answer version opened in the same chat')
}
