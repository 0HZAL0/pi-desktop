// Exercise native window resizing and the real renderer, using only a temporary profile.
const {app}=require('electron')
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('需要隔离测试环境')
require('../desktop/smoke.cjs').check=async win=>{
  const wc=win.webContents,js=code=>wc.executeJavaScript(code)
  const errors=[]
  wc.on('console-message',e=>{if(e.level==='error')errors.push(e.message)})
  const until=async code=>{
    for(let i=0;i<200;i++){if(await js(code))return;await wait(50)}
    throw Error('等待超时 '+code)
  }
  const click=selector=>js('document.querySelector('+JSON.stringify(selector)+').click()')
  const resize=async(w,h=760)=>{
    const [cw,ch]=win.getContentSize(),[vw,vh]=await js('[innerWidth,innerHeight]')
    win.setContentSize(cw+w-vw,ch+h-vh)
    await until('Math.abs(innerWidth-'+w+')<=1&&!document.body.classList.contains("window-resizing")')
    await wait(160)
  }
  const check=async(left,right)=>{
    const state=await js(`(()=>{
      const rect=s=>$(s).getBoundingClientRect()
      const folded=document.body.classList.contains('collapsed'),visible=!by('pi-browser').hidden
      const active='#web-toggle'
      const target=rect(active),x=target.left+target.width/2,y=target.top+target.height/2
      const heading=rect('main>header'),bar=rect('.wb-top')
      const caption=navigator.windowControlsOverlay.getTitlebarAreaRect()
      const centers=[folded?'#show':'#hide','#mode',active,'#summary-toggle']
      const tabs=['.wb-tab:has([aria-selected=true])','.wb-top [data-op=new]','.wb-top [data-op=full]','.wb-top [data-op=hide]']
      return {left:!folded,inert:$('aside').inert,right:visible,expanded:by('web-toggle').ariaExpanded,
        hit:$(active).contains(document.elementFromPoint(x,y)),fromEdge:innerWidth-x,y,
        aligned:centers.every(s=>Math.abs(rect(s).top+rect(s).height/2-caption.height/2)<.6),
        divider:!visible||Math.abs(heading.bottom-bar.top)<.1&&bar.height>caption.height,
        even:!visible||tabs.every(s=>Math.abs(rect(s).top-bar.top-(bar.bottom-parseFloat(getComputedStyle($('.wb-top')).borderBottomWidth)-rect(s).bottom))<.1)}
    })()`)
    assert.deepEqual([state.left,state.inert,state.right,state.expanded],[left,!left,right,String(right)],JSON.stringify(state))
    assert.ok(state.hit&&state.aligned&&state.divider&&state.even,JSON.stringify(state))
    return state
  }
  const same=(before,after)=>{
    for(const key of ['fromEdge','y'])assert.ok(Math.abs(before[key]-after[key])<.1,JSON.stringify({before,after}))
  }
  try{
    await until("typeof ready!=='undefined'&&ready&&!!window.piWorkspace")
    assert.match(app.getPath('userData'),/pi-test-/)
    await resize(1240)
    const closed=await check(true,false)
    for(const density of ['compact','relaxed','standard']){
      await js("preferencesUI.save(-1,{density:'"+density+"'})")
      const centers=hidden=>js("["+['new','search'].map(id=>"by('"+id+(hidden?'-collapsed':'')+"').querySelector('svg').getBoundingClientRect()").join(',')+"].map(r=>[r.x+r.width/2,r.y+r.height/2])")
      const before=await centers(false)
      await click('#hide');await wait(320)
      const after=await centers(true)
      same(closed,await check(false,false))
      for(const i of [0,1])for(const j of [0,1])assert.ok(Math.abs(before[i][j]-after[i][j])<.6,JSON.stringify({density,before,after}))
      await click('#show');await wait(320)
    }
    await click('#web-toggle')
    await until("!!$('.start-grid')&&!by('pi-browser').hidden")
    same(closed,await check(true,true))
    await click('[data-launch=side]')
    await until("!!$('.side-text')")
    await js("$('.side-text').value='保留侧边草稿';$('.side-text').dispatchEvent(new Event('input'))")
    await click('[aria-label=固定工作面板]')
    const id=await js("$('.wb-tab [aria-selected=true]').dataset.id")
    for(const [w,left,right] of [[970,true,false],[800,false,false],[950,true,false],[1240,true,true],[800,false,false],[1240,true,true]]){
      await resize(w)
      const current=await check(left,right)
      if(w===1240)same(closed,current)
    }
    assert.equal(await js("$('.wb-tab [aria-selected=true]').dataset.id"),id)
    assert.ok(await js("!!$('[aria-label=取消固定工作面板]')&&$('.side-text').value==='保留侧边草稿'"))
    await click('[aria-label=取消固定工作面板]')
    await resize(950);await click('#web-toggle');await until("!by('pi-browser').hidden")
    await resize(950,690);await check(true,true)
    await click('.wb-top [data-op=hide]');await until("by('pi-browser').hidden")
    await click('#hide');await wait(300)
    await resize(800);await resize(1240);await check(false,false)
    await click('#show');await wait(300)
    await js("preferencesUI.save(-1,{layout:'manual'})")
    await click('#web-toggle');await until("!by('pi-browser').hidden")
    await resize(800);await check(true,true)
    await js("preferencesUI.save(-1,{layout:'auto'})")
    await wait(300);await check(false,false)
    await resize(1240);same(closed,await check(true,true))
    await click('#summary-toggle');await click('#summary-pin')
    await until("document.body.classList.contains('summary-docked')")
    await resize(940);await check(true,false)
    await resize(1240)
    await until("!by('overview').hidden&&document.body.classList.contains('summary-docked')")
    await click('#summary-switch')
    same(closed,await check(true,true))
    await click('.wb-top [data-op=hide]');await until("by('pi-browser').hidden")
    console.log('PASS 侧栏顺序、图钉、手动覆盖、纵向缩放、固定摘要、草稿、顶栏间距和三种密度')

    await js(`for(const id of ['recent','pinned']){
      by('pinned-group').inert=by('pinned-group').hidden=false
      by(id).replaceChildren(...['短标题','这是一个很长的会话名称，用来检查末尾过渡。'.repeat(3)].map((title,i)=>sessionRow({id:id+i,title,folder:info.root})))
    }`)
    for(const id of ['recent','pinned']){
      const prefix='#'+id+' .recent-row:'
      await until("getComputedStyle($('"+prefix+"last-child .session-name>span')).maskImage.includes('linear-gradient')")
      assert.equal(await js("getComputedStyle($('"+prefix+"first-child .session-name>span')).maskImage"),'none')
      await js("$('"+prefix+"last-child .pin-action').focus()")
      const edges=await js("("+String(selector=>{
        const b=$(selector),label=b.querySelector('.session-name')
        return {id:selector,clip:getComputedStyle(b).textOverflow,right:label.getBoundingClientRect().right,
          pin:b.nextSibling.getBoundingClientRect().left,tip:b.dataset.tip===label.textContent,
          focus:document.activeElement===b.nextSibling,inert:!!b.closest('[inert]')}
      })+")("+JSON.stringify(prefix+'last-child button')+")")
      assert.ok(edges.focus&&edges.clip==='clip'&&edges.right<=edges.pin&&edges.tip,JSON.stringify(edges))
    }
    await js("active('渐隐测试');render([{role:'assistant',content:'滚动消息。'.repeat(900)}]);feed.scrollTop=64")
    await until("feed.scrollTop>0")
    assert.ok(await js("(()=>{const g=getComputedStyle(feed,'::before');return g.position==='sticky'&&g.pointerEvents==='none'&&g.backgroundImage.includes('linear-gradient')&&parseFloat(getComputedStyle(article).paddingTop)>=parseFloat(g.height)})()"))
    console.log('PASS 长会话名、悬浮操作、短标题、消息顶部渐隐')
    assert.deepEqual(errors,[])
    app.exit(0)
  }catch(e){console.error(e,errors);app.exit(1)}
}
require('../desktop/main.cjs')
