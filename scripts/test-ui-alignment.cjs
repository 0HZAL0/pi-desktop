// Exercise the actual Electron shell with the isolated smoke profile and loopback model.
const {app}=require('electron')
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('需要隔离测试环境')
require('../desktop/smoke.cjs').check=async win=>{
  const wc=win.webContents,js=code=>wc.executeJavaScript(code)
  const errors=[]
  wc.on('console-message',e=>{if(e.level==='error')errors.push(e.message)})
  const click=selector=>js("document.querySelector("+JSON.stringify(selector)+").click()")
  const until=async expression=>{
    for(let i=0;i<240;i++){
      if(await js(expression))return
      await wait(50)
    }
    throw Error('等待超时 '+expression)
  }
  // On Windows, setContentSize can include an invisible frame. Target the renderer's viewport.
  const size=async(w,h)=>{
    let [width,height]=win.getContentSize()
    for(let i=0;i<3;i++){
      const [x,y]=await js('[innerWidth,innerHeight]')
      if(Math.abs(x-w)<=1&&Math.abs(y-h)<=1)break
      win.setContentSize(width+=w-x,height+=h-y)
      await wait(180)
    }
    await wait(180)
  }
  const closeSettings=async()=>{
    await js('modal.close()')
    await until("!by('prefwrap')")
  }
  const tab=s=>js("by('pref-tabs').selectOption("+JSON.stringify(s)+")")
  const category=s=>js("[...by('prefrail').querySelectorAll('button')].find(b=>b.innerText==="+JSON.stringify(s)+").click()")
  const measure=selector=>js("("+String(sel=>{
    const b=document.querySelector(sel),r=b.getBoundingClientRect()
    return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2}
  })+")("+JSON.stringify(selector)+")")
  const near=(a,b,tolerance=1)=>assert.ok(Math.abs(a-b)<=tolerance,a+' ≠ '+b)
  const checkTools=async()=>{
    const add=await measure('#add'),send=await measure('#send')
    near(add.h,28);near(add.w,28);near(send.w,36);near(send.h,36)
    near(add.bottom,send.bottom,.1)
    near(add.cy-send.cy,4,.1)
    near(add.x,(await measure('#tools')).x,.1)
    const issues=await js("("+String(()=>{
      const center=n=>{const r=n.getBoundingClientRect();return r.top+r.height/2}
      const axis=center(by('add'))
      const items=document.querySelectorAll('#tools>button:not(#send),#tools>button:not(#send)>:is(svg,span,small):not([aria-hidden])')
      return [...items].filter(n=>n.offsetWidth!==0&&n.getClientRects().length&&Math.abs(center(n)-axis)>.5)
        .map(n=>[n.id||n.parentElement.id,n.tagName,center(n)-axis])
    })+")()")
    assert.deepEqual(issues,[],'所有可见工具和文字须与加号同轴')
  }
  try{
    await until("ready&&!!window.piWorkspace")
    await size(1240,820)
    await js("settings('interaction');void 0")
    await wait(440)
    const wrap=await measure('#prefwrap'),list=await measure('#list'),foot=await measure('#feature-footer')
    near(list.y-wrap.y-1,foot.y-list.bottom)
    assert.ok(await js("by('list').scrollHeight<=by('list').clientHeight+1"),'八行常规设置应一次显示完整')
    const animated=await js("document.body.classList.contains('motion')")
    for(const motion of [true,false]){
      await js("document.body.classList.toggle('motion',"+motion+");by('list').scrollTop=0")
      await click('[aria-controls=options-attachment]')
      await wait(360)
      const expanded=await measure('#options-attachment')
      assert.ok(expanded.h>0&&expanded.bottom<=list.bottom+1)
      assert.ok((await measure('[aria-controls=options-attachment]')).y>=list.y)
      await click('[aria-controls=options-attachment]')
      await wait(350)
    }
    await js("document.body.classList.toggle('motion',"+animated+")")
    for(const h of [560,616]){
      await size(980,h)
      await tab('general')
      await category('账户与更新')
      await js("by('prefrail').scrollTop=by('prefrail').scrollHeight")
      await tab('code')
      await wait(150)
      const rail=await measure('#prefrail'),selected=await measure('#prefrail [aria-current]')
      assert.ok(selected.y>=rail.y-1&&selected.bottom<=rail.bottom+1)
      assert.equal(await js("$('#prefrail [aria-current]').innerText"),'模型与生成')
    }
    console.log('PASS 03 04 08 设置首尾间距、展开及切换模式滚动')

    // Check both sides of the small-nav breakpoint, including wrapping labels.
    for(const [w,h,density] of [[851,636,'standard'],[776,558,'compact'],[850,636,'relaxed'],[777,584,'standard']]){
      await js("preferencesUI.save(-1,{density:'"+density+"'})")
      await size(w,h)
      for(const [scope,name] of [['code','上下文与压缩'],['general','交互与限制']]){
        await tab(scope)
        await category(name)
        const cut=await js("("+String(()=>{
          const v=by('list'),r=v.getBoundingClientRect(),clipped=[]
          for(const top of [0,v.scrollHeight]){
            v.scrollTop=top
            for(const el of v.querySelectorAll('.item>.segments,.item>.form-select,.settings-disclosure>svg:last-of-type,.item .toggle')){
              const c=el.getBoundingClientRect()
              if([r.top,r.bottom].some(y=>c.top<y-1&&c.bottom>y+1))clipped.push(el.parentElement.innerText)
            }
          }
          return clipped
        })+")()")
        assert.deepEqual(cut,[],[name,w,h,density,cut].join(' '))
      }
    }
    await tab('code')
    await category('上下文与压缩')
    await size(1240,820)
    const arrow=k=>measure('[aria-controls=options-'+k+']>svg:last-of-type')
    near((await arrow('window')).cx,(await arrow('compact')).cx)
    await tab('general')
    await category('快捷键')
    for(const w of [1240,850,848]){
      await size(w,636)
      const wrap=await measure('#prefwrap'),field=await measure('#list>.pref-filter')
      near(field.right,wrap.right)
      // At fractional DPI, innerWidth rounds a layout width such as 850.29 to 850.
      const narrow=await js("matchMedia('(max-width:850px)').matches")
      if(w!==850)assert.equal(narrow,w<850)
      if(!narrow)near(field.x,(await measure('#prefrail')).right+24)
      else{
        const select=await measure('#smallnav select')
        near(field.x,wrap.x)
        near(select.x,field.x)
        near(select.right,field.right)
      }
    }
    await closeSettings()
    await size(1240,820)
    for(const [command,name] of [['navigation.tasks()','task'],['insights.dashboard()','usage']]){
      await js('void '+command)
      const dialog='.'+name+'-dialog[open]'
      await until("!!$('"+dialog+">header+.segments')")
      await wait(320)
      near((await measure(dialog+'>header+.segments')).y-(await measure(dialog+'>header')).bottom,12)
      await js("$('"+dialog+"').close()")
    }
    console.log('PASS 09 10 11 展开箭头、搜索与分类控件边界、二级弹窗间距')

    await js("openChat(null,2,info.root)")
    await until("ready&&!opening&&chat.mode===2")
    await size(776,558)
    await click('#permission')
    await wait(420)
    const caption=await js('navigator.windowControlsOverlay?.getTitlebarAreaRect().bottom||38')
    const pop=await measure('#permission-menu')
    assert.ok(pop.h>0&&pop.y>=caption+7)
    near((await measure('#permission')).y-pop.bottom,8)
    await js("by('permission-menu').lastElementChild.scrollIntoView({block:'nearest'})")
    assert.ok((await measure('#permission-menu small')).bottom<=pop.bottom+1)
    await js("by('permission-menu').hidePopover()")
    console.log('PASS 07 权限菜单避开原生标题栏并能滚到底部')
    await size(1240,820)
    assert.deepEqual(await js('('+require('./test-workspace-actions.cjs')+')()'),[])
    for(const density of ['compact','relaxed','standard']){
      await js("preferencesUI.save(-1,{density:'"+density+"'})")
      await js("computerUI.plugin(true)")
      await wait(180)
      await checkTools()
      let right=0
      for(const id of ['add','studio','computer-tool','cu-settings','permission','changes','context-ring','model','effort','send']){
        const button=await measure('#'+id)
        assert.ok(button.w>0&&button.x>=right-1,id+' 与相邻按钮重叠或不可见')
        right=button.right
      }
    }
    console.log('PASS 01 02 原生窗口和应用按钮同轴、三种密度输入工具对齐')
    const toggle=await measure('#web-toggle')
    await js("input.value='核对分栏 slow';submit();void 0")
    await until("!!busy&&article.innerText.includes('Hello')")
    near((await measure('#web-toggle')).cx,toggle.cx,.1)
    await checkTools()
    await click('#web-toggle')
    await until("!!$('.start-grid')")
    near((await measure('#web-toggle')).cx,toggle.cx,.1)
    near((await measure('#web-toggle')).cy,toggle.cy,.1)
    await click('[data-launch=side]')
    await until("!!$('.side-compose')")
    await js("computerUI.plugin(true)")
    for(const w of [1240,1160,1120,1080,1050]){
      await size(w,820)
      await checkTools()
      near((await measure('.side-compose')).bottom,(await measure('#box')).bottom)
      near((await measure('.side-compose button')).cy,(await measure('#send')).cy)
      const check=await js("("+String(()=>{
        const s=by('send'),r=s.getBoundingClientRect(),model=by('model').firstElementChild
        const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)
        return {stop:s.dataset.glyph==='square'&&s.contains(hit),width: model.clientWidth,
          inside:r.right<=by('box').getBoundingClientRect().right-6,
          active:!by('queue').hidden&&!by('computer-tool').hidden&&by('pi-browser').offsetWidth>0}
      })+")()")
      assert.ok(check.active&&check.stop&&check.inside&&check.width>=32,JSON.stringify([w,check]))
      // Sample each new toolbar width before paint as well as the settled layout above.
      if(w===1240)await js("("+String(()=>{
        const tools=by('tools'),samples=[]
        const observer=new ResizeObserver(()=>{
          const bar=tools.getBoundingClientRect()
          const stop=by('send').getBoundingClientRect()
          samples.push({width:bar.width,overflow:stop.right-bar.right})
        })
        observer.observe(tools)
        window.finishToolbarCheck=()=>{observer.disconnect();return samples}
      })+")()")
    }
    const frames=await js("finishToolbarCheck()")
    assert.ok(new Set(frames.map(f=>f.width)).size>=2,'分栏测试未覆盖工具栏宽度变化')
    assert.deepEqual(frames.filter(f=>f.overflow>1),[],'工具栏变窄的首帧不能遮挡停止按钮')
    assert.ok((await measure('#tools-more')).w>0)
    await click('#tools-more')
    await until("!!$('#tools-menu:popover-open [data-source=changes]')")
    await click('#tools-menu [data-source=changes]')
    await until("!!$('#changes-menu:popover-open')")
    await wait(380)
    near((await measure('#changes-menu')).x,(await measure('#tools-more')).x)
    await js("by('changes-menu').hidePopover()")
    await click('#tools-more')
    await until("!!$('#tools-menu:popover-open [data-source=context-ring]')")
    await click('#tools-menu [data-source=context-ring]')
    await until("!!$('#context-card:popover-open .meter-actions>button')")
    await wait(290)
    near((await measure('#context-card')).x,(await measure('#tools-more')).x)
    await js("$('#context-card .meter-actions>button').focus();insights.draw()")
    assert.ok(await js("document.activeElement===$('#context-card .meter-actions>button')"))
    await js("by('context-card').hidePopover()")
    const stop=await measure('#send')
    for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,x:Math.round(stop.cx),y:Math.round(stop.cy),button:'left',clickCount:1})
    await until("!busy")
    await click('.wb-top [data-op=hide]')
    await wait(400)
    assert.ok(await js("!by('tools-more').offsetWidth&&by('studio').offsetWidth>0&&by('changes').offsetWidth>0"))
    console.log('PASS 05 06 12 分屏时保留模型、折叠工具、点击停止、恢复与两侧发送键对齐')
    await size(1240,820)
    await click('#web-toggle')
    await until("!!$('.wb-top [data-op=new]')&&!by('pi-browser').hidden")
    if(!await js("!!$('.start-grid')"))await click('.wb-top [data-op=new]')
    await until("!!$('.start-grid')")
    const grid=width=>js("("+String(w=>{
      const panel=by('pi-browser')
      panel.style.setProperty('--wb-width',w+'px')
      const grid=document.querySelector('.start-grid'),search=document.querySelector('.start-search')
      const r=grid.getBoundingClientRect(),s=search.getBoundingClientRect()
      const clipped=[...grid.children].filter(b=>{
        const text=b.querySelector('span'),rect=text.getBoundingClientRect(),card=b.getBoundingClientRect()
        const inset=parseFloat(getComputedStyle(b).paddingRight)
        return text.scrollWidth>text.clientWidth+1||rect.right>card.right-inset+1||rect.left<card.left+inset-1
      })
      return {w:panel.offsetWidth,count:grid.childElementCount,n:getComputedStyle(grid).gridTemplateColumns.split(' ').length,
        overflow:grid.scrollWidth>grid.clientWidth||Math.abs(s.left-r.left)>1||Math.abs(s.right-r.right)>1,
        clipped:clipped.map(b=>b.innerText)}
    })+")("+width+")")
    assert.equal((await grid(417)).n,2)
    await click('.start-label button')
    for(const tool of ['memory','context']){
      await until("!!$('dialog[open] [data-tool="+tool+"]')")
      await click('dialog[open] [data-tool='+tool+']')
      await until("!!$('.start-grid [data-launch="+tool+"]')")
    }
    await js("$('.pref-transfer[open]').close()")
    for(const w of [360,369,389,415,417,426,460,468,469,470,510,511,512,535,570,620]){
      const layout=await grid(w)
      near((await measure('#web-toggle')).cx,toggle.cx,.1)
      near((await measure('#web-toggle')).cy,toggle.cy,.1)
      near(layout.w,w)
      assert.equal(layout.count,6)
      assert.deepEqual(layout.clipped,[],JSON.stringify(layout))
      assert.ok(!layout.overflow)
      if(w===417||w===570)assert.equal(layout.n,w===417?3:4)
    }
    await js("by('pi-browser').style.removeProperty('--wb-width')")
    console.log('PASS 13 伸缩工作面板时保留完整工具名称、内边距、搜索框对齐和默认入口布局')
    assert.deepEqual(errors,[])
    app.exit(0)
  }catch(e){
    console.error(e,errors)
    console.error(await js("[innerWidth,innerHeight,document.activeElement?.id,by('notice')?.innerText,document.querySelector('dialog[open]')?.innerText.slice(0,140)]").catch(()=>null))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
