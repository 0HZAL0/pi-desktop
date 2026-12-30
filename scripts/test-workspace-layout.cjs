// Native integration tests. No profile from the installed app or external page is used.
const {app}=require('electron')
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
const http=require('node:http')
if(!process.argv.includes('--smoke'))throw Error('请使用独立测试环境')
require('../desktop/smoke.cjs').check=async win=>{
  const wc=win.webContents,js=code=>wc.executeJavaScript(code)
  const errors=[]
  const trace=contents=>contents.on('console-message',e=>{if(e.level==='error')errors.push(e.message)})
  trace(wc)
  wc.on('did-create-window',child=>trace(child.webContents))
  const server=http.createServer((_,res)=>{
    res.setHeader('Content-Type','text/html; charset=utf-8')
    res.end('<title>本机验收</title><input aria-label="输入示例" value="">')
  })
  const until=async test=>{
    for(let i=0;i<160;i++){
      if(await (typeof test==='string'?js(test):test()))return
      await wait(50)
    }
    throw Error('等待超时 '+test+' '+await js("$('.wb-error')?.textContent"))
  }
  const click=selector=>js('document.querySelector('+JSON.stringify(selector)+').click()')
  const full='.wb-top [data-op=full]'
  const openMenu=async()=>{
    await js("$('.wb-top [data-op=full]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown'}))")
    await until("by('wb-layout').matches(':popover-open')")
  }
  const place=async side=>{
    await openMenu()
    await click('#wb-layout [data-place='+side+']')
  }
  const settled=()=>until("!by('panes').classList.contains('wb-moving')")
  const geometry=()=>js(`(()=>{
    const box=n=>{const {x,y,width:w,height:h,right:r,bottom:b}=n.getBoundingClientRect();return {x,y,w,h,r,b}}
    return {a:box(by('chat-pane')),p:box(by('pi-browser')),t:box(by('panes')),head:box($('main>header')),
      tab:box($('.wb-top')),divider:box($('.wb-divider')),dock:by('pi-browser').dataset.dock}
  })()`)
  const close=(a,b)=>assert.ok(Math.abs(a-b)<1.1,a+' 应接近 '+b)
  const driver=wc.debugger
  const point=selector=>js('('+String(s=>{
    const r=$(s).getBoundingClientRect()
    return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}
  })+')('+JSON.stringify(selector)+')')
  const mouse=(type,p,dragging=false)=>driver.sendCommand('Input.dispatchMouseEvent',{
    type,...p,button:dragging||type==='mouseReleased'?'left':'none',buttons:dragging?1:0,clickCount:type==='mouseMoved'?0:1})
  const getChild=()=>require('../desktop/browser/window.cjs').current(win)
  const openWindow=async()=>{
    await place('window')
    await until(()=>getChild()?.isVisible())
    const child=getChild()
    await until(()=>child.webContents.executeJavaScript("!!document.querySelector('#pi-browser .wb-top')"))
    assert.equal(await js("!!by('pi-browser')"),false)
    assert.equal(await child.webContents.executeJavaScript("typeof require"),'undefined')
    assert.equal(await child.webContents.executeJavaScript("typeof pi"),'undefined')
    return child
  }
  try{
    await until("typeof ready!=='undefined'&&ready&&!!window.piWorkspace")
    assert.match(app.getPath('userData'),/pi-test-/)
    win.setContentSize(1240,820)
    await wait(400)
    await click('#web-toggle')
    await until("!!$('.start-grid [data-launch=side]')")
    await click('.start-grid [data-launch=side]')
    await until("!!$('.side-text')")
    await js("$('.side-text').value='换位时保留这份草稿';$('.side-text').dispatchEvent(new Event('input'))")
    const selected=await js("$('.wb-tabs [aria-selected=true]').dataset.id")
    const motion=await js("document.body.classList.contains('motion')")
    driver.attach('1.3')
    const hover=await point(full)
    await mouse('mouseMoved',hover)
    await until("by('wb-layout').matches(':popover-open')")
    await wait(310)
    assert.equal(await js("$('#wb-layout').querySelectorAll('button').length"),7)
    assert.equal(await js("$('#wb-layout [data-place=right]').ariaPressed"),'true')
    assert.equal(await js("by('tooltip')?.matches(':popover-open')||false"),false)
    const left=await point('[data-place=left]')
    await mouse('mouseMoved',{x:hover.x,y:hover.y+18})
    await wait(60);await mouse('mouseMoved',left);await wait(275)
    assert.ok(await js("by('wb-layout').matches(':popover-open')"))
    await mouse('mousePressed',left,true);await mouse('mouseReleased',left)
    await until("by('pi-browser').dataset.dock==='left'")
    assert.equal(await js("by('panes').classList.contains('wb-moving')"),motion)
    if(motion){
      const count=await js("['chat-pane','pi-browser'].filter(id=>by(id).getAnimations().some(a=>a.effect.getKeyframes().some(f=>f.transform?.includes('translate')))).length")
      assert.equal(count,2)
    }
    await settled()
    await mouse('mouseMoved',{x:350,y:270})
    console.log('PASS 实际悬停、跨过菜单间距、点击换位、双面板动画与减少动态效果',motion)
    for(const dock of ['left','right','top','bottom']){
      if(dock!=='left'){await place(dock);await settled()}
      const {a,p,t,head,tab,divider}=await geometry()
      const vertical=['top','bottom'].includes(dock),first=['left','top'].includes(dock)
      close(head.b,t.y);close(tab.y,p.y+(dock==='bottom'?1:0))
      if(vertical){close(p.w,t.w);close(a.h+p.h,t.h);close(first?p.b:p.y,first?a.y:a.b)}
      else{close(p.h,t.h);close(a.w+p.w,t.w);close(first?p.r:p.x,first?a.x:a.r)}
      assert.ok(vertical?divider.w>divider.h:divider.h>divider.w)
      const loc=await point('#pi-browser .wb-divider')
      await mouse('mousePressed',loc,true)
      await mouse('mouseMoved',{x:loc.x+(vertical?0:25),y:loc.y+(vertical?25:0)},true)
      await mouse('mouseReleased',loc)
      await until("!by('pi-browser').classList.contains('wb-resizing')")
      const resized=(await geometry()).p
      const change=vertical?resized.h-p.h:resized.w-p.w
      assert.ok(first?change>16:change< -16,JSON.stringify({dock,p,resized}))
      await place('equal');await settled()
      const equal=await geometry()
      close(vertical?equal.p.h:equal.p.w,vertical?equal.a.h:equal.a.w)
      assert.ok(await js("$('.side-text').value==='换位时保留这份草稿'"))
      assert.equal(await js("$('.wb-tabs [aria-selected=true]').dataset.id"),selected)
    }
    console.log('PASS 四个方向、边界拖动、均分、标签和草稿')
    await place('fill')
    const filled=await geometry()
    close(filled.p.h,filled.t.h);close(filled.p.w,filled.t.w)
    assert.ok(await js("by('chat-pane').inert"))
    await click(full)
    await until("!by('chat-pane').inert")
    assert.equal((await geometry()).dock,'bottom')
    win.setContentSize(1200,570)
    await until("innerHeight<600")
    await js("input.value='长草稿内容。'.repeat(360);input.dispatchEvent(new Event('input'))")
    await wait(400)
    assert.ok(await js(`(()=>{
      const send=by('send').getBoundingClientRect(),pane=by('chat-pane').getBoundingClientRect()
      return send.bottom<=pane.bottom&&send.top>pane.top&&input.scrollHeight>input.clientHeight&&
        by('send').contains(document.elementFromPoint(send.left+12,send.top+12))
    })()`),'上下分屏的长草稿不能挤出发送按钮')
    await js("input.value='';input.dispatchEvent(new Event('input'))")
    win.setContentSize(1240,820);await wait(390)
    await place('right');await settled()
    await click('#web-toggle')
    await until("by('pi-browser').hidden")
    await click('#web-toggle')
    await until("!by('pi-browser').hidden")
    await openMenu()
    await driver.sendCommand('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
    await until("!by('wb-layout').matches(':popover-open')")
    driver.detach()
    console.log('PASS 填满、恢复、工作面板开关与键盘菜单')

    assert.ok(await js("window.open('about:blank','not-an-approved-workspace')===null"))
    const child=await openWindow()
    const popup=code=>child.webContents.executeJavaScript(code)
    assert.ok(await popup("document.querySelector('.side-text').value==='换位时保留这份草稿'"))
    assert.ok(await popup("getComputedStyle(document.querySelector('.wb-top')).display==='flex'"))
    await js("settings('appearance');void 0")
    await until(()=>popup("document.querySelector('#pi-browser').inert"))
    await js("modal.close()")
    await until(()=>popup("!document.querySelector('#pi-browser').inert"))
    await popup("const t=document.querySelector('.side-text');t.value+='，在新窗口编辑';t.dispatchEvent(new Event('input'))")
    await popup("document.querySelector('.wb-top [data-op=new]').click()")
    await until(()=>popup("!!document.querySelector('.start-grid')"))
    await popup("document.querySelector('.wb-tab [data-op=show]').click()")
    await until(()=>popup("!!document.querySelector('.side-text')"))
    child.close()
    await until("!!$('.side-text')&&!by('pi-browser').hidden")
    assert.equal(await js("$('.side-text').value"),'换位时保留这份草稿，在新窗口编辑')
    console.log('PASS 独立窗口保留状态、写入草稿、切换标签、关窗放回及未授权弹窗拦截')

    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    const url='http://127.0.0.1:'+server.address().port
    const owner=await js('chat.id'),host=require('../desktop/browser/host.cjs').host(win)
    const ui=(op,args={})=>host.ui({op,...args},owner,0)
    await ui('access',{cmd:'rule',type:'private',url,value:'allow'})
    await click('.wb-tab:last-child [data-op=show]')
    await ui('go',{url})
    const viewAt=w=>w.contentView.children.find(c=>c.webContents?.getURL()===url+'/')
    await until(()=>viewAt(win))
    const view=viewAt(win)
    await view.webContents.executeJavaScript("document.querySelector('input').value='未提交的内容'")
    await openMenu()
    await until("!!$('.wb-still')?.naturalWidth")
    assert.ok(!viewAt(win))
    await click('#wb-layout [data-place=left]');await settled()
    await until(()=>viewAt(win)===view)
    assert.ok(await js("!$('.wb-still')"))
    const p=(await geometry()).p
    assert.ok(view.getBounds().x+view.getBounds().width<=p.r-5)
    const native=await openWindow()
    await until(()=>viewAt(native)===view)
    assert.ok(!viewAt(win))
    native.setContentSize(730,510)
    await until(()=>Math.abs(view.getBounds().width-730)<2)
    await native.webContents.executeJavaScript("document.querySelector('[data-op=full]').click()")
    await until(()=>viewAt(win)===view&&!getChild())
    assert.equal(await view.webContents.executeJavaScript("document.querySelector('input').value"),'未提交的内容')
    console.log('PASS 原生网页换位、跨窗口、调整尺寸及无刷新返回')
    assert.deepEqual(errors,[])
    app.exit(0)
  }catch(e){
    console.error(e,errors)
    app.exit(1)
  }finally{
    if(driver.isAttached())driver.detach()
    server.close()
  }
}
require('../desktop/main.cjs')
