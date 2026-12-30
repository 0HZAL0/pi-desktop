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
    await closeSettings()
    console.log('PASS 03 04 08 设置首尾间距、展开及切换模式滚动')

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
    await js("computerUI.plugin(true);input.value='核对分栏 slow';submit();void 0")
    await until("!!busy&&article.innerText.includes('Hello')")
    await click('#web-toggle')
    await until("!!$('.start-grid')")
    await click('[data-launch=side]')
    await until("!!$('.side-compose')")
    await js("computerUI.plugin(true)")
    for(const w of [1240,1160,1120,1080,1050]){
      await size(w,820)
      const check=await js("("+String(()=>{
        const s=by('send'),r=s.getBoundingClientRect(),model=by('model').firstElementChild
        const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)
        return {stop:s.dataset.glyph==='square'&&s.contains(hit),width: model.clientWidth,
          inside:r.right<=by('box').getBoundingClientRect().right-6,
          active:!by('queue').hidden&&!by('computer-tool').hidden&&by('pi-browser').offsetWidth>0}
      })+")()")
      assert.ok(check.active&&check.stop&&check.inside&&check.width>=32,JSON.stringify([w,check]))
    }
    assert.ok((await measure('#tools-more')).w>0)
    await click('#tools-more')
    await until("!!$('#tools-menu:popover-open [data-source=changes]')")
    await click('#tools-menu [data-source=changes]')
    await until("!!$('#changes-menu:popover-open')")
    await wait(380)
    near((await measure('#changes-menu')).x,(await measure('#tools-more')).x)
    await js("by('changes-menu').hidePopover()")
    const stop=await measure('#send')
    for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,x:Math.round(stop.cx),y:Math.round(stop.cy),button:'left',clickCount:1})
    await until("!busy")
    await click('.wb-top [data-op=hide]')
    await wait(400)
    assert.ok(await js("!by('tools-more').offsetWidth&&by('studio').offsetWidth>0&&by('changes').offsetWidth>0"))
    console.log('PASS 05 06 分屏与缩放保留模型、折叠工具、点击停止和恢复')
    assert.deepEqual(errors,[])
    app.exit(0)
  }catch(e){
    console.error(e,errors)
    console.error(await js("[innerWidth,innerHeight,document.activeElement?.id,by('notice')?.innerText,document.querySelector('dialog[open]')?.innerText.slice(0,140)]").catch(()=>null))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
