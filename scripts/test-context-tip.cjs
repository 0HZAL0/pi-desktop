const {app,ipcMain}=require('electron')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('仅使用隔离的临时配置')
const smoke=require('../desktop/smoke.cjs')
const handle=ipcMain.handle.bind(ipcMain)
const {aggregate}=require('../desktop/totals.js')
let tokens=0,rows
ipcMain.handle=(name,handler)=>handle(name,name!=='pi'?handler:async(e,method,arg)=>{
  const result=await handler(e,method,arg)
  if(method==='contextStats'){
    result.contextUsage={tokens,contextWindow:375000,modelLimit:500000}
    if(rows)Object.assign(result,{rows,assistantMessages:rows.length,costSummary:aggregate(rows,'cost')})
  }
  return result
})
smoke.check=async win=>{
  const wc=win.webContents,js=expr=>wc.executeJavaScript(expr)
  const dir=path.resolve('dist/context-tip-qa',process.argv.includes('--force-prefers-reduced-motion')?'reduced':'preview')
  fs.mkdirSync(dir,{recursive:true})
  const shot=async name=>fs.writeFileSync(path.join(dir,name+'.png'),(await wc.capturePage()).toPNG())
  const wait=async cond=>{
    for(let i=0;i<180;i++){if(await js(cond))return;await delay(50)}
    throw Error('timeout '+cond)
  }
  const move=(x,y)=>wc.sendInputEvent({type:'mouseMove',x,y})
  const hover=async id=>{
    move(350,90);await delay(180)
    const [x,y]=await js("(()=>{const b=by('"+id+"').getBoundingClientRect();return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]})()")
    move(x,y)
    await wait("!!$('#tooltip:popover-open')")
    await delay(190)
    return {x,y}
  }
  const tip="$('#tooltip:popover-open.context-tip')"
  const inspect=async()=>{
    const ok=await js("(()=>{const t=by('tooltip'),r=t.getBoundingClientRect(),b=by('context-ring').getBoundingClientRect();return r.top>=8&&r.right<innerWidth&&r.left>=8&&r.bottom<b.top&&t.scrollWidth<=t.clientWidth&&t.scrollHeight<=t.clientHeight&&Math.abs((r.x+r.width/2)-(b.x+b.width/2))<1})()")
    assert.ok(ok)
    assert.equal(await js("by('tooltip').clientHeight"),await js("by('tooltip').textContent.split('\\n').length*20+10"))
  }
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    win.focus();wc.focus()
    await wait("typeof ready!=='undefined'&&ready&&by('context-ring').ariaLabel.includes('375,000')")
    for(const dark of [true,false]){
      const label=dark?'dark':'light'
      win.setSize(dark?960:760,dark?650:550)
      move(360,90)
      tokens=0
      await js('theme('+dark+');insights.refresh()')
      await delay(390)
      const point=await hover('context-ring')
      await inspect()
      assert.ok(await js(tip+".innerText.includes('0% 已用（剩余 100%）')"))
      await shot(label+'-empty')
      tokens=25000
      await js('insights.refresh()')
      await wait(tip+"?.innerText.includes('7% 已用（剩余 93%）')")
      assert.equal(await js(tip+".innerText"),'上下文窗口\n7% 已用（剩余 93%）\n已用 25k 标记，共 375k')
      await inspect()
      await shot(label+'-usage')
      const area=await js("(()=>{const r=by('tooltip').getBoundingClientRect();return {x:Math.floor(r.left)-14,y:Math.floor(r.top)-14,width:Math.ceil(r.width)+28,height:Math.ceil(r.height)+64}})()")
      fs.writeFileSync(path.join(dir,label+'-detail.png'),(await wc.capturePage(area)).toPNG())
      await js("input.value='示例问题';input.dispatchEvent(new Event('input'))")
      await wait(tip+"?.innerText.includes('本轮约')")
      await inspect()
      assert.ok(await js("by('context-ring').ariaLabel.includes('25,000 / 375,000')"))
      await shot(label+'-draft')
      for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,...point,button:'left',clickCount:1})
      await wait("!!$('#context-card:popover-open')&&!$('#tooltip:popover-open')")
      assert.ok(await js("!by('tooltip').checkVisibility({opacityProperty:true,visibilityProperty:true})"),'hover tip must not show through the expanding card')
      assert.ok(await js("by('context-card').innerText.includes('25,000')"))
      const known={kind:'assistant',outcome:'成功',input:93024,output:27931,cacheRead:1618560,cacheWrite:0,cost:.0764759}
      rows=[known,{kind:'assistant',outcome:'中止',input:null,output:null,cacheRead:null,cacheWrite:null,cost:null}]
      await js("insights.refresh()")
      await delay(320)
      const summary=await js(`(()=>{
        const card=by('context-card'),grid=card.querySelector('.meter-grid')
        const fields=Array.from(card.querySelectorAll('.meter-grid strong'))
        const lines=fields.map(n=>{const range=document.createRange();range.selectNodeContents(n);return range.getClientRects().length})
        grid.scrollIntoView({block:'center'})
        return {values:fields.map(n=>n.textContent),lines,notes:Array.from(card.querySelectorAll('.meter-note'),n=>n.textContent),
          slash:slashActions.page('context').find(n=>n.stat==='说明')?.desc,
          total:grid.previousElementSibling.lastChild.textContent,
          aligned:fields[4].offsetTop===fields[5].offsetTop&&fields[4].offsetLeft<fields[5].offsetLeft,
          fits:card.scrollWidth<=card.clientWidth&&!card.textContent.includes('（缺 ')}
      })()`)
      const note='1 次请求已中止，部分用量未知'
      assert.deepEqual(summary,{values:['93,024','27,931','1,618,560','0','≈ 94.6%','≥ $0.076476'],lines:[1,1,1,1,1,1],
        notes:[note],slash:note,total:'≥ 1,739,515 Token',aligned:true,fits:true})
      await delay(100)
      await shot(label+'-partial')
      rows=Array.from({length:170},()=>({...known,modelId:'fixture/unpriced',cost:null,costReason:'unpriced'}))
      await js('insights.refresh()')
      assert.equal(await js("$('#context-card .meter-note')?.textContent"),'当前模型未配置价格')
      assert.equal(await js("$('#context-card .meter-summary .meter-line:last-child strong').textContent"),'未知')
      assert.equal(await js("$('#context-card .meter-summary strong').textContent"),'94.6%')
      rows=[known]
      await js('insights.refresh()')
      assert.ok(await js("!$('#context-card .meter-note')&&!by('context-card').textContent.includes('≥')&&by('context-card').textContent.includes('1,739,515 Token')"))
      assert.equal(await js("slashActions.page('context').find(n=>n.stat==='缓存命中率')?.desc"),'94.6%')
      await delay(120)
      await shot(label+'-cache')
      rows=undefined
      console.log('PASS',label,'single missing usage note, aligned counters and complete refresh')
      await js("by('context-card').hidePopover();input.value='';input.dispatchEvent(new Event('input'))")
      await hover('model')
      assert.ok(await js("!by('tooltip').classList.contains('context-tip')"))
      move(350,90)
      await delay(250)
      await js("by('model').focus()")
      for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'Tab',modifiers:['shift']})
      await wait("document.activeElement===by('context-ring')&&!!"+tip)
      tokens=null
      await js('insights.refresh()')
      await wait(tip+"?.innerText.includes('等待更新')")
      await js('input.focus()')
      await wait("!$('#tooltip:popover-open')")
      console.log('PASS',label,'hover, live refresh, remaining, draft estimate, detail click, normal tooltip, keyboard, pending state')
    }
    app.exit(0)
  }catch(e){console.error(e,await js('document.body.innerText.slice(-300)'));await shot('failure');app.exit(1)}
}
require('../desktop/main.cjs')
