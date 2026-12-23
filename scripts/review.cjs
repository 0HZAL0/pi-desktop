// Run only via electron scripts/review.cjs --smoke. Do not reuse the user's profile.
const {app}=require('electron'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('Requires --smoke')
if(process.env.PI_QA){
  const temp=path.resolve('dist/qa-tmp')
  fs.mkdirSync(temp,{recursive:true})
  app.setPath('temp',temp)
  process.env.TEMP=process.env.TMP=temp
}
const version=process.argv.find(s=>/^--review=\d+\.\d+$/.test(s))?.slice(9)||process.env.PI_REVIEW_VERSION||'1.7'
process.env.PI_REVIEW_VERSION=version
const scale=process.argv.find(s=>s.startsWith('--force-device-scale-factor='))?.split('=')[1]||'1'
const output=path.resolve('dist',process.env.PI_QA?(process.env.PI_QA_DIR||'qa-final'):process.env.PI_REVIEW_FINAL?'preview-review':'review',version,scale)
fs.mkdirSync(output,{recursive:true})
const smoke=require('../desktop/smoke.cjs'),usage=require('../desktop/usage.cjs')
const sleep=n=>new Promise(resolve=>setTimeout(resolve,n))
// Delay only an acknowledgement after Pi has received a queued message.
const gate={}
if(process.env.PI_MENU_CHECK){
  // Hold only the next checkpoint reply in the isolated profile.
  const records=require('../desktop/changes.cjs'),create=records.changes
  records.changes=options=>{
    const api=create(options),list=api.list
    api.list=c=>{
      const pending=gate.next
      if(!pending)return list(c)
      delete gate.next
      return pending.promise
    }
    return api
  }
}
if(process.env.PI_COMPONENT_CHECK){
  const services=require('../desktop/studio.cjs'),create=services.studio
  services.studio=(...args)=>{
    const api=create(...args),read=api.resources
    api.resources=async arg=>{
      if(arg.op==='get'&&gate[arg.key]){
        const pause=gate[arg.key]
        delete gate[arg.key]
        pause.started.resolve()
        await pause.done.promise
      }
      return read(arg)
    }
    return api
  }
}
if(version==='1.9'&&process.env.PI_QA){
  const queues=require('../desktop/queue.cjs'),create=queues.journal
  queues.journal=(...args)=>{
    const journal=create(...args),replace=journal.replace
    journal.replace=(id,current,next,rpc,kind)=>replace(id,current,next,async(type,payload)=>{
      const value=await rpc(type,payload)
      if(gate.armed&&type==='follow_up'){
        gate.armed=false;gate.entered.resolve();await gate.release.promise
      }
      return value
    },kind)
    return journal
  }
}
const open=usage.openUsage
let db,library
usage.openUsage=(dir,l,...args)=>{
  assert.match(path.basename(dir),/^pi-test-/)
  library=l
  db=open(dir,l,...args)
  const read=db.read
  if(version==='1.7'||version==='2.0'){
    const pricing=require('../desktop/prices.js')
    db.read=(...args)=>read(...args).map(r=>{
      if(r.provider!=='fixture')return r
      const cost=pricing.estimate(r,pricing.automatic('gpt-5.4',r))
      const {currency,rate}=usage.prefs(l.insights)
      return {...r,model:'gpt-5.4',provider:'OpenAI',cost:currency==='USD'?cost:rate&&cost!=null?cost*rate:null,currency}
    })
  }
  return db
}
function seed(){
  for(let i=0;i<30;i++){
    const id='sample-'+i%3
    const c={id,folder:process.cwd(),mode:i%3}
    db.record(c,{timestamp:Date.now()-i*18000000,provider:i%2?'OpenAI':'Studio',model:i%2?'gpt-5.4':'gpt-4.1',
      usage:{input:3400+i*107,output:108+i*11,cacheRead:610+i*3,cacheWrite:0},stopReason:i===5?'error':'stop'},
      {first:500+i*7,duration:4100+i*64})
  }
}
smoke.check=async win=>{
 const wc=win.webContents,js=s=>wc.executeJavaScript(s),act=s=>js(s+';void 0')
 const wait=async s=>{for(let i=0;i<200;i++){if(await js(s))return;await sleep(60)}throw Error('timeout '+s)}
 const index=[]
 wc.on('console-message',e=>{if(e.level==='error')console.error(e.message,e.lineNumber)})
 const snap=async(label,code='',delay=380,surface=wc)=>{
   if(code)await act(code)
   await sleep(delay)
   const dark=await js("document.body.classList.contains('dark')")
   const name=String(index.length+1).padStart(2,'0')+'-'+(dark?'深色':'浅色')+'-'+label
   const errors=await js(`Array.from(document.querySelectorAll('dialog[open],:popover-open,#box,#context-ring')).filter(n=>n.offsetWidth).filter(n=>{
    const r=n.getBoundingClientRect();return r.left<-1||r.top<-1||r.bottom>innerHeight+1||r.right>innerWidth+1||n.scrollWidth>n.clientWidth+2
   }).map(n=>n.id||n.className)`)
   if(errors.length)throw Error(name+' overflow '+errors)
   const image=await surface.capturePage()
   if(image.isEmpty())throw Error('Empty image '+name)
   if(process.env.PI_QA){
     const issues=await surface.executeJavaScript(`[...document.querySelectorAll('dialog[open] .studio-row,dialog[open] .studio-item,dialog[open] .settings-drawer,dialog[open] .task-row,dialog[open] .segments,dialog[open] .library-row,dialog[open] .drawer-panel')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>n.className)`)
     if(issues.length)throw Error(name+' row overflow '+issues)
     const alignment=await surface.executeJavaScript(`(()=>{
       const issues=[]
       const cards=[...document.querySelectorAll('dialog[open] .usage-cards .meter-line')]
       for(const n of cards){
         for(const selector of ['span','strong']){
           const top=t=>t.querySelector(selector).getBoundingClientRect().top
           if(Math.abs(top(cards[0])-top(n))>.5)issues.push(selector)
         }
         if(getComputedStyle(n.querySelector('strong')).fontSize!=='18px'||n.scrollWidth>n.clientWidth+1)issues.push('stat')
         const hint=n.querySelector('small')
         if(hint&&(getComputedStyle(hint).fontSize!=='12px'||hint.offsetHeight>20))issues.push('hint')
       }
       for(const grid of document.querySelectorAll('dialog[open] :is(.compare-results,.compare-answers)')){
         if(grid.children.length!==2)continue
         const [a,b]=grid.children,divider=b.getBoundingClientRect().left,stroke=parseFloat(getComputedStyle(b).borderLeftWidth)
         const left=a.querySelector('.code-block'),right=b.querySelector('.code-block')
         if(!left||!right)continue
         const gaps=[divider-left.getBoundingClientRect().right,right.getBoundingClientRect().left-divider-stroke]
         if(gaps.some(x=>Math.abs(x-12)>.1))issues.push('code gutters '+gaps)
       }
       for(const label of document.querySelectorAll('#options-compact label:not([hidden])')){
         const field=label.querySelector('input')
         if(!field?.offsetWidth)continue
         const range=document.createRange()
         range.selectNodeContents(label.firstChild)
         const row=label.parentElement.querySelector('.segments').getBoundingClientRect()
         if(Math.abs(row.left-range.getBoundingClientRect().left)>.1||Math.abs(row.right-field.getBoundingClientRect().right)>.1)issues.push('threshold edges')
       }
       for(const n of document.querySelectorAll('dialog[open] .comparison-answer')){
         if(n.scrollWidth>n.clientWidth+1)issues.push('answer')
         const dark=document.body.classList.contains('dark')
         for(const code of n.querySelectorAll('.code-block,.code-toolbar')){
           if(getComputedStyle(code).backgroundColor!==(dark?'rgb(31, 31, 31)':'rgb(240, 239, 234)'))issues.push('code background')
         }
         if(dark&&getComputedStyle(n.closest('dialog')).backgroundColor!=='rgb(36, 36, 36)')issues.push('dialog background')
         for(const [selector,size] of Object.entries({p:15,h1:22,h2:20,h3:18,h4:17,h5:16,h6:15})){
           for(const text of n.querySelectorAll(selector))if(getComputedStyle(text).fontSize!==size+'px')issues.push(selector)
         }
       }
       for(const b of document.querySelectorAll('#run-actions button:not([hidden])')){
         if(b.offsetWidth!==28||b.offsetHeight!==28)issues.push(b.id)
       }
       return issues
     })()`)
     if(alignment.length)throw Error(name+' alignment '+alignment)
     const chrome=await surface.executeJavaScript(`[...document.querySelectorAll('dialog[open] header button')].filter(b=>b.offsetWidth).map(b=>{
       const box=b.closest('dialog').getBoundingClientRect(),s=getComputedStyle(b.closest('dialog'))
       const r=b.getBoundingClientRect(),title=b.parentNode.querySelector('strong').getBoundingClientRect()
       const side=b.id==='back'?r.left-box.left-parseFloat(s.borderLeftWidth):box.right-r.right-parseFloat(s.borderRightWidth)
       return [b.id||'close',r.width,r.height,b.querySelector('svg').getBoundingClientRect().width,r.top-box.top-parseFloat(s.borderTopWidth),side,(r.top+r.bottom-title.top-title.bottom)/2]
     })`)
     for(const [id,...values] of chrome){
       if(values.some((v,i)=>Math.abs(v-[34,34,18,16,16,0][i])>.6))throw Error(name+' header '+id+' '+values)
     }
     const invalid=await surface.executeJavaScript(`[...document.querySelectorAll('dialog[open] :is(.studio-body details:not(.file-list details)>summary,.price-box>summary,select,.code-toolbar,.studio-body button[role=switch]),.skill-menu:popover-open')].filter(n=>{
       if(!n.offsetWidth)return false
       const s=getComputedStyle(n),box=n.getBoundingClientRect()
       if(n.matches('summary'))return s.listStyleType!=='none'||!n.matches('.settings-disclosure')||getComputedStyle(n.lastElementChild).width!=='15px'
       if(n.matches('select'))return s.appearance!=='base-select'||!n.querySelector('selectedcontent')||s.borderRadius!=='8px'
       if(n.matches('.code-toolbar')){
         const k=n.lastElementChild.getBoundingClientRect()
         return s.paddingLeft!=='16px'||[box.right-k.right,k.top-box.top,box.bottom-k.bottom].some(v=>Math.abs(v-8)>1)
       }
       if(n.matches('[role=switch]'))return Math.abs(n.lastElementChild.getBoundingClientRect().right-box.right)>1
       return s.borderRadius!=='8px'||getComputedStyle(n.firstChild).borderRadius!=='6px'
     }).map(n=>n.tagName+'.'+n.className)`)
     if(invalid.length)throw Error(name+' control geometry '+invalid)
   }
   fs.writeFileSync(path.join(output,name+'.png'),image.toPNG())
   index.push({name,label,dark});console.log('OK',name)
 }
 // Extend only the sample replies, retaining the actual two independent viewports.
 const longComparison=async(version)=>{
   const sample=['### 处理记录','','按时间整理以下变更，保留原始顺序。','','\x60\x60\x60js',
     ...Array.from({length:20},(_,i)=>'const group'+(i+1)+' = records.filter(item => item.group === '+(i+1)+')'),
     '\x60\x60\x60','','以上各组可以分别导出。'].join('\n')
   const selector=version?'.version-viewport':'.compare-column .comparison-answer'
   await act(`window.qaPorts=[...document.querySelectorAll('${selector}')]
     qaPorts.forEach((n,i)=>{
       const answer=${version} ? n.firstChild : n
       answer.replaceChildren()
       markdown(answer,${JSON.stringify(sample)}.replaceAll('records',i?'archive':'records'),comparisonRenderer)
     })`)
   await sleep(320)
   await act(`qaPorts[0].scrollTop=128;qaPorts[1].scrollTop=0`)
   await snap(version?'回答版本独立滚动':'并行对比独立滚动','',250)
   assert.ok(await js("qaPorts.length===2&&qaPorts[0].scrollTop>0&&!qaPorts[1].scrollTop&&qaPorts.every(n=>n.scrollHeight>n.clientHeight&&n.scrollWidth<=n.clientWidth+1)"))
 }
 const close=async()=>{await act("document.querySelectorAll(':popover-open').forEach(n=>n.hidePopover());document.querySelectorAll('dialog[open]').forEach(n=>n.close());document.activeElement.blur()");await sleep(280)}
 try{
   await wait("typeof ready!=='undefined'&&ready&&model?.provider==='fixture'")
   await sleep(450)
   await act("showAccount({name:'Alex'});input.value='请帮我整理本周的工作记录';submit()")
   await wait("!busy && !!$('.answer') && !!chat.title")
   const report=await js("call('contextStats',chat.id)")
   assert.ok(report?.contextUsage?.contextWindow>0)
   console.log('Pi RPC context verified',JSON.stringify(report.contextUsage))
   await act("settings();manageProviders()");await wait("typeof matchModel==='function'");await close()
   await act("window.realCall=window.pi.call;showAccount({name:'Alex'});model.name='GPT-5.4';showModel();input.blur()")
   wc.sendInputEvent({type:'mouseMove',x:990,y:80})
   await sleep(550)
   if(process.env.PI_MENU_CHECK){
     await require('./test-menu-motion.cjs')({win,wc,js,act,wait,sleep,library,gate})
     app.exit(0);return
   }
   if(process.env.PI_CONSISTENCY_CHECK){
     await require('./test-consistency.cjs')({win,wc,js,act,wait,close,sleep,db,library})
     app.exit(0);return
   }
   if(process.env.PI_PRECISION_CHECK){
     await require('./test-precision.cjs')({win,wc,js,act,wait,close,sleep})
     app.exit(0);return
   }
   if(process.env.PI_DETAIL_CHECK){
     await require('./test-details.cjs')({win,wc,js,act,wait,close,sleep,library})
     app.exit(0);return
   }
   if(process.env.PI_COMPONENT_CHECK){
     await require('./test-components.cjs')({win,wc,js,act,wait,close,sleep,gate,db,library})
     app.exit(0);return
   }
   if(process.env.PI_EXIT_CHECK){
     await require('./test-exit.cjs')({js,act,wait,sleep,library})
     app.exit(0);return
   }
   if(process.env.PI_STYLE_CHECK){
     await require('./test-style.cjs')({win,wc,js,act,wait,close,sleep,library})
     app.exit(0);return
   }
   if(process.env.PI_UI_CHECK){
     await require('./test-preflight.cjs')({win,wc,js,act,wait,close,sleep})
     app.exit(0);return
   }
   const draw=async messages=>act('render('+JSON.stringify(messages)+')')
   const fixture=[
    {role:'user',timestamp:1,content:'检查项目的配置文件，整理一份简短的说明。'},
    {role:'assistant',timestamp:2,content:[{type:'summary_text',text:'我会对照配置文件和项目说明，核对启动命令与依赖。'},{type:'toolCall',name:'read',id:'one',arguments:{path:'package.json'}}],summaryDurationMs:1230},
    {role:'toolResult',tool:{id:'one',name:'read',phase:'end',ms:32,output:'{ "name": "notebook", "version": "1.2.0" }'}},
    {role:'assistant',timestamp:3,content:[{type:'toolCall',id:'two',name:'read',arguments:{path:'README.md'}}]},
    {role:'toolResult',tool:{id:'two',name:'read',phase:'end',ms:14,output:'启动开发环境：npm run dev'}},
    {role:'assistant',timestamp:4,content:[{type:'text',text:'这是一个笔记应用。安装依赖后，运行 `npm run dev` 即可启动本地开发环境。'}],durationMs:3810}
   ]
   for(const dark of [false,true]){
    await act('theme('+dark+');showAccount({name:"Alex"});document.activeElement.blur()')
    await sleep(350)
    if(version!=='1.7'){
      await require('./review-'+version+'.cjs')({win,wc,js,act,wait,snap,close,draw,fixture,db,library,sleep,dark,gate,longComparison})
      continue
    }
    await snap('聊天主页',"window.originalTitle=chat.title;chat.title='';render([]);active('')")
    await act("chat.title=window.originalTitle;active(chat.title)")
    await draw(fixture.slice(0,1).concat(fixture.at(-1)))
    await act("features.reset();applyFeatures();by('context-ring').click()")
    await snap('当前上下文')
    await act("by('context-card').hidePopover();busy=true;update();live=el('div','answer');status=el('div','status','等待响应…');article.replaceChildren(el('div','question','检查配置并整理更新记录。'),live,status);insights.start()")
    await snap('运行中与工具输出', "insights.event({type:'tool-progress',tool:{name:'read',id:'r1',phase:'update',path:'README.md',output:'正在读取项目说明…'}})")
    await snap('服务重试', "insights.event({type:'run-phase',phase:'auto_retry_start',attempt:1,max:3,delay:2000})")
    await act("busy=false;update();insights.draw();by('context-ring').click()")
    await draw(fixture)
    await act("by('context-card').hidePopover();settings();manageFeatures()")
    await snap('功能抽屉收起',"by('options-insights-contextRing').previousElementSibling.scrollIntoView({block:'start'})")
    await close()
    await act("by('context-ring').click()")
    await act("by('context-card').querySelector('button').click()")
    await snap('手动压缩', "document.querySelector('.compact-dialog textarea').value='保留项目目标、变更记录和待办事项'")
    await close()
    await act("settings();manageFeatures();by('options-insights-contextRing').previousElementSibling.querySelector('button').click()")
    await sleep(300)
    await snap('运行与上下文',"by('options-insights-contextRing').previousElementSibling.scrollIntoView({block:'start'})")
    await act("by('options-insights-tokens').previousElementSibling.querySelector('button').click();by('options-compact').previousElementSibling.querySelector('button').click()")
    await sleep(340)
    await snap('用量开关与压缩策略',"by('options-compact').querySelector('[value=ask]').click();by('options-insights-tokens').previousElementSibling.scrollIntoView({block:'start'})")
    await snap('自动压缩阈值输入',"by('options-compact').querySelector('[value=custom]').click();by('options-compact').scrollIntoView({block:'center'});by('options-compact').querySelector('input').focus()")
    await act("by('options-compact').querySelector('[value=ask]').click()")
    await close()
    await act("modelEditor({protocol:'gpt',api:'responses',models:[{id:'gpt-5.4',name:'GPT-5.4',supportedLevels:['low','high']}]},0,()=>{});by('model-advanced').previousElementSibling.click();$('.price-box').open=true")
    await sleep(350)
    await snap('模型价格', "$('.price-box').scrollIntoView({block:'end'})")
    await close()
    await act("settings()");await snap('设置入口');await close()
    await act("window.awaitDashboard=insights.dashboard()");await wait("!!$('.usage-report').children.length")
    await snap('使用统计')
    for(const [selector,title] of [['select','统计分组气泡'],['select:last-child','统计筛选气泡']]){
      await wc.executeJavaScript("$('.usage-scope "+selector+"').focus();$('.usage-scope "+selector+"').showPicker()",true)
      await wait("!!$('.usage-scope select:open')")
      await snap(title)
      for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'Escape'})
      await wait("!$('.usage-scope select:open')")
    }
    db.record({id:'partial',mode:0,folder:process.cwd()},{timestamp:Date.now(),provider:'Demo',model:'未计量示例',stopReason:'error'})
    await close()
    await act('insights.dashboard()')
    await wait("$('.usage-report').textContent.includes('缺 ')")
    await act("window.pickLong=$('.usage-scope select:last-child');window.originalOptions=[...pickLong.options].map(o=>[o.value,o.text]);pickLong.setItems(Array.from({length:40},(_,i)=>[String(i),'示例模型 '+(i+1)+' · 本地测试']),0)")
    await wc.executeJavaScript("pickLong.focus();pickLong.showPicker()",true)
    await sleep(260)
    await snap('模型筛选长列表',"pickLong.querySelector('.form-options').scrollTop=300",260)
    for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'Escape'})
    await wait("!pickLong.matches(':open')")
    await act('pickLong.setItems(originalOptions)')
    await snap('部分用量缺失')
    const normal=win.getSize()
    win.setSize(760,550);await sleep(330)
    await snap('小窗部分用量缺失')
    win.setSize(...normal);await sleep(340)
    await snap('模型筛选',"$('.usage-scope select:last-child').selectedIndex=1;$('.usage-scope select:last-child').onchange()")
    await act("$('.usage-scope select:last-child').selectedIndex=0;$('.usage-scope select:last-child').onchange();$('.currency-line input').value=7.1;$('.currency-line input').onchange()")
    await act("$('.currency-line [value=CNY]').click()");await sleep(300)
    await snap('人民币费用')
    await act("$('.currency-line [value=USD]').click()");await sleep(280)
    await act("$('.usage-scope select').value='provider';$('.usage-scope select').onchange();$('.usage-dialog .segments [value=month]').click()")
    await snap('按提供商统计')
    await snap('清空确认',"$('.usage-dialog .danger').click()")
    await close()
    const storedRead=db.read
    try{
      const row={...storedRead()[0],kind:'assistant',outcome:'成功',first:null,speed:null,duration:null,stamp:Date.now(),input:0,output:0,cacheRead:0,cacheWrite:0,cost:0}
      for(const [label,data] of [['用量为零',row],['用量全部缺失',{...row,input:null,output:null,cost:null,cacheWrite:null,cacheRead:null}]]){
        db.read=()=>[data]
        await js('insights.dashboard()')
        await snap(label)
        await close()
      }
    }finally{db.read=storedRead}
    await act("for(const k of ['tokens','cost','speed'])features.set(k,true);applyFeatures()")
    const m=await js("call('history')")
    fixture.at(-1).timestamp=m.find(x=>x.role==='assistant').timestamp
    fixture.at(-1).entryId=m.find(x=>x.role==='assistant').entryId
    await draw(fixture)
    await snap('工具时间线与摘要')
    await snap('工具详情',"for(const n of article.querySelectorAll('details'))n.open=true;bottom()")
    const failed=structuredClone(fixture);failed[4].tool.error=true;failed[4].tool.output='无法读取文件 · 权限不足'
    await draw(failed.slice(0,-1));await snap('工具失败')
    await draw([...fixture,{role:'compaction',content:'项目使用 npm run dev 启动。下次继续检查依赖版本。',tokensBefore:86540}])
    await snap('压缩分隔摘要',"$('.compact-result').open=true;bottom()")
    const zero={input:0,output:0,cacheRead:0,cacheWrite:0}
    const partial={input:30,output:12,cacheRead:null,cacheWrite:null}
    const unknown={input:null,output:null,cacheRead:null,cacheWrite:null}
    const timeline=[partial,zero,unknown,null,{...zero,input:75,output:15},null,partial]
    const today=new Date()
    const row={...storedRead()[0],kind:'assistant',outcome:'成功',first:null,speed:null,duration:null}
    try{
      db.read=()=>timeline.flatMap((data,i)=>data?[{...row,...data,cost:data===zero?0:null,stamp:new Date(today.getFullYear(),today.getMonth(),today.getDate()-i).getTime()}]:[])
      await js('insights.dashboard()')
      await snap('趋势图与用量缺失标记')
      assert.deepEqual(await js("Array.from(document.querySelectorAll('.usage-col'),n=>n.dataset.state)"),['partial','empty','known','empty','unknown','zero','partial'])
      await close()
    }finally{db.read=storedRead}
    await draw([zero,partial,{...zero,totalTokens:0}].map((usage,i)=>({role:'assistant',usage,entryId:'sample-'+i,timestamp:12345,
      content:[{type:'text',text:['本次请求记录的各项用量均为零。','已记录输入 30、输出 12，缓存读写用量缺失。','服务未返回有效用量。'][i]}]})))
    await snap('同毫秒回复的用量状态','insights.metrics();bottom()')
    const tags=await js("Array.from(article.querySelectorAll('.answer-metrics'),n=>n.textContent)")
    assert.ok(tags.length===3&&tags[0].startsWith('0 Token')&&tags[1].startsWith('≥ 42（缺 1 条）')&&tags[2].startsWith('未知 Token'),JSON.stringify(tags))
    await act('render([]);features.reset();applyFeatures()')
    const original=win.getSize()
    win.setSize(760,550)
    await sleep(370)
    await snap('小窗上下文用量',"by('context-ring').click()")
    await close()
    win.setSize(...original);await sleep(330)
   }
   fs.writeFileSync(path.join(output,'index.json'),JSON.stringify(index))
   app.exit(0)
 }catch(e){console.error(e.stack);app.exit(1)}
}
const startup=smoke.setup
smoke.setup=async dir=>{await startup(dir);seed()}
require('../desktop/main.cjs')
