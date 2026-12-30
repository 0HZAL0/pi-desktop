// Exercise real Pi tool calls against a loopback model and an isolated project.
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict'),{setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('Requires isolated smoke mode')
const smoke=require('../desktop/smoke.cjs'),setup=smoke.setup
const store=require('../desktop/usage.cjs'),openUsage=store.openUsage
let library,project,release,sendLastRead
store.openUsage=(folder,state,...rest)=>{
  library=state
  return openUsage(folder,state,...rest)
}
smoke.setup=async dir=>{
  assert.match(path.basename(dir),/^pi-test-/)
  await setup(dir)
  project=path.join(dir,'activity')
  fs.mkdirSync(project)
  fs.writeFileSync(path.join(project,'notes.txt'),'first\nsecond\nlast')
  fs.copyFileSync(path.join(__dirname,'../docs/screenshots/home-v2.0.0-light.png'),path.join(project,'screen.png'))
  library.projectsByMode[2].folders.push(project)
  library.projectsByMode[2].projectMeta[project]={title:'工具活动'}
}
const steps=[
  ['bash',{command:'echo first-command'},'先检查命令和文件。'],
  ['read',{path:'notes.txt',offset:2,limit:1}],
  ['bash',{command:'sleep 1.6 && echo second-command\n# '+('long-command '.repeat(30))}],
  ['read',{path:'missing.txt'}],
  ['bash',{command:'echo denied > should-not-exist.txt'}],
  ['read',{path:'notes.txt'},'再核对一次原文。'],
  ['read',{path:'screen.png'}]
]
const requests=[]
smoke.onRequest=(body,res)=>{
  if(!body.tools?.length)return
  const index=requests.push(body)-1
  const send=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'activity-'+index,
    object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n')
  const end=reason=>{send({},reason);res.end('data: [DONE]\n\n')}
  res.writeHead(200,{'content-type':'text/event-stream'})
  if(index<steps.length){
    const [name,args,content]=steps[index]
    const call=()=>{
      send({tool_calls:[{id:'act'+index,index:0,type:'function',function:{name,arguments:JSON.stringify(args)}}]})
      end('tool_calls')
    }
    send({role:'assistant',content})
    if(index===steps.length-2)sendLastRead=call
    else call()
  }else release=()=>{send({role:'assistant',content:'检查结束。'});end('stop')}
  return true
}
smoke.check=async win=>{
  const wc=win.webContents,js=code=>wc.executeJavaScript(code)
  const out=path.resolve(process.env.PI_TEST_OUTPUT||'dist/tool-activity-qa')
  fs.mkdirSync(out,{recursive:true})
  const shot=async name=>fs.writeFileSync(path.join(out,name+'.png'),(await wc.capturePage()).toPNG())
  const wait=async code=>{
    for(let i=0;i<240;i++){if(await js(code))return;await delay(55)}
    throw Error('timeout '+code)
  }
  const headers=()=>js("Array.from(article.querySelectorAll('.tool-log>summary'),s=>s.textContent)")
  const snapshot=()=>js("Array.from(article.querySelectorAll('.tool-log'),g=>[g.firstChild.textContent,...Array.from(g.querySelectorAll('.tool-call'),c=>c.textContent)])")
  const fits=()=>js("feed.scrollWidth<=feed.clientWidth+1&&[...article.querySelectorAll('.tool-log summary,.tool-live,.tool-now')].every(n=>n.scrollWidth<=n.clientWidth+1)")
  const approve=()=>js("$('.approval button.primary').click()")
  async function preview(stage){
    assert.ok(await js("article.querySelectorAll('.tool-images').length===1"))
    await js("for(const d of article.querySelectorAll('.tool-log'))d.open=!!d.querySelector('.tool-images')")
    await wait("$('.tool-images img')?.naturalWidth>0")
    assert.ok(await js(`(()=>{
      const pictures=$('.tool-picture').closest('.tool-log'),files=pictures.previousElementSibling
      return pictures.open&&!files.open&&pictures.querySelectorAll('.tool-call').length===1&&
        files.querySelectorAll('.tool-call').length===1&&!files.querySelector('.tool-picture')&&
        files.firstChild.querySelector('svg').isEqualNode(icon('files'))&&
        files.querySelector('.tool-call>summary svg').isEqualNode(icon('files'))
    })()`))
    await js("$('.tool-picture').closest('.tool-log').previousElementSibling.firstChild.click()")
    await js("$('.tool-picture').scrollIntoView({block:'center',behavior:'instant'})")
    await delay(230)
    assert.ok(await fits())
    assert.ok(await js(`(()=>{
      const img=$('.tool-images img'),item=img.closest('.tool-picture'),row=item.querySelector('.tool-call')
      return img.width<=180&&img.width<img.naturalWidth&&img.height<=112&&img.width>0&&
        img.getBoundingClientRect().right<=item.getBoundingClientRect().right&&!row.open&&
        row.querySelector('summary .tool-label').textContent==='读取 screen.png'&&
        row.querySelector('summary .tool-outcome').innerText.startsWith('成功 · 用时')&&
        row.querySelector('summary svg').isEqualNode(icon('image'))&&
        item.parentNode.firstChild.querySelector('svg').isEqualNode(icon('image'))&&
        getComputedStyle(row.firstChild,'::after').content!=='none'&&
        !row.querySelector('.tool-code').checkVisibility()&&
        img.parentNode.ariaLabel.includes('screen.png')&&!item.textContent.includes('base64')
    })()`))
    const spacing=await js(`(()=>{
      const rows=[...article.querySelectorAll('.tool-log[open] .tool-filename')]
      return rows.map(file=>{
        const label=file.parentNode,verb=file.previousElementSibling,result=label.nextElementSibling
        const gaps=()=>{
          const r=file.getBoundingClientRect()
          return [r.left-verb.getBoundingClientRect().right,result.getBoundingClientRect().left-r.right]
        }
        const normal=gaps(),name=file.textContent
        file.textContent='项目参考资料'.repeat(24)+name
        const long=gaps(),fits=file.scrollWidth>file.clientWidth&&getComputedStyle(file).textOverflow==='ellipsis'&&
          verb.scrollWidth<=verb.clientWidth&&result.scrollWidth<=result.clientWidth&&
          label.parentNode.scrollWidth<=label.parentNode.clientWidth+1
        file.textContent=name
        return {name,normal,long,fits}
      })
    })()`)
    assert.deepEqual(spacing.map(s=>s.name),['notes.txt','screen.png'])
    assert.ok(spacing.every(s=>s.fits&&[...s.normal,...s.long].every(n=>Math.abs(n-8)<0.1)),JSON.stringify(spacing))
    console.log('PASS file spacing',stage,JSON.stringify(spacing))
    await shot(stage+'-thumb')
    await js("$('.tool-images button').click()")
    await wait("$('.image-preview[open] img')?.naturalWidth>0")
    await delay(280)
    assert.ok(await js(`(()=>{
      const d=$('.image-preview[open]'),img=d.querySelector('img'),close=d.querySelector('button')
      const a=img.getBoundingClientRect(),b=close.getBoundingClientRect()
      return img.src===$('.tool-images img').src&&a.width>$('.tool-images img').width&&
        a.width<=innerWidth*.76+1&&a.height<=innerHeight*.7+1&&
        !$('.tool-picture .tool-call').open&&d.ariaLabel==='screen.png'&&
        getComputedStyle(d).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(d).outlineStyle==='none'&&d.querySelector('.image-actions')?.textContent==='复制另存为批量与转换'&&
        !d.querySelector('header')&&d.querySelectorAll(':scope>button').length===1&&!close.matches(':focus-visible')&&
        b.top>a.bottom&&b.bottom<=innerHeight&&Math.abs(b.left+b.width/2-a.left-a.width/2)<1
    })()`))
    await shot(stage+'-preview')
    const bounds=()=>js(`(()=>{
      const r=$('.image-preview[open] img').getBoundingClientRect()
      return {x:r.left,y:r.top,w:r.width,h:r.height,scroll:feed.scrollTop}
    })()`)
    const initial=await bounds()
    const point={x:Math.round(initial.x+initial.w*.55),y:Math.round(initial.y+initial.h*.55)}
    const wheel=deltaY=>wc.sendInputEvent({type:'mouseWheel',...point,deltaX:0,deltaY,canScroll:true})
    wc.sendInputEvent({type:'mouseMove',...point})
    wheel(60)
    await wait("$('.image-preview img').getBoundingClientRect().width>"+(initial.w+1))
    const larger=await bounds()
    assert.ok(Math.abs((point.x-initial.x)*larger.w/initial.w+larger.x-point.x)<1,JSON.stringify({initial,larger}))
    assert.ok(Math.abs((point.y-initial.y)*larger.h/initial.h+larger.y-point.y)<1)
    wheel(-60)
    await wait("Math.abs($('.image-preview img').getBoundingClientRect().width-"+initial.w+")<1")
    assert.equal((await bounds()).scroll,initial.scroll)
    const mouse=(type,dx=0)=>wc.sendInputEvent({type,button:'left',clickCount:1,x:point.x+dx,y:point.y,
      modifiers:type==='mouseUp'?[]:['leftButtonDown']})
    mouse('mouseDown');mouse('mouseUp')
    await wait("!!$('.image-preview img.enlarged')")
    assert.ok(await js("!!$('.image-preview img.enlarged')&&$('.image-preview button').getBoundingClientRect().bottom<=innerHeight"))
    const beforeDrag=await bounds()
    mouse('mouseDown');mouse('mouseMove',42);mouse('mouseUp',42)
    await wait("$('.image-preview img').getBoundingClientRect().left>"+(beforeDrag.x+35))
    const dragged=await bounds()
    assert.ok(Math.abs(dragged.w-beforeDrag.w)<1&&Math.abs(dragged.x-beforeDrag.x-42)<2)
    await shot(stage+'-zoom')
    await js("$('.image-preview[open] img').click()")
    assert.ok(Math.abs((await bounds()).w-initial.w)<1)
    wheel(-120)
    await wait("$('.image-preview img').getBoundingClientRect().width<"+(initial.w-1))
    if(stage==='live'){
      for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'Escape'})
    }else await js("$('.image-preview[open] button').click()")
    await wait("!$('.image-preview')&&!$('.tool-picture .tool-call').open")
    console.log('PASS preview size, wheel zoom, cursor position, click reset and close',stage,initial.w,larger.w)
    await js("$('.tool-picture .tool-label').click();$('.tool-picture').scrollIntoView({block:'center',behavior:'instant'})")
    assert.ok(await js(`$('.tool-picture .tool-call').open&&!$('dialog[open]')&&
      $('.tool-picture .tool-code').checkVisibility()&&$('.tool-picture pre').innerText.includes('"path": "screen.png"')&&
      !$('.tool-picture .tool-code .tool-outcome')&&$('.tool-images img').checkVisibility()`))
    await delay(220)
    await shot(stage+'-params')
    await js("$('.tool-picture .tool-label').click()")
    assert.ok(await js("!$('.tool-picture .tool-call').open&&$('.tool-images img').checkVisibility()"))
    return js("$('.tool-images img').src")
  }
  try{
    await wait("typeof ready!=='undefined'&&ready&&model?.id==='fixture'")
    win.setSize(980,760)
    await js('openChat(null,2,'+JSON.stringify(project)+')')
    assert.equal(await js('chat.folder'),project)
    await js("input.value='检查命令、文本和图片';void submit()")
    await wait("!!$('.approval')&&$('.tool-live code')?.textContent==='echo first-command'")
    assert.deepEqual(await headers(),[])
    await approve()
    await wait("!!$('.approval')&&$('.tool-live code')?.textContent.includes('second-command')")
    const initial=['执行了 1 条命令','读取了 1 个文件']
    assert.deepEqual(await headers(),initial)
    assert.ok(await js("!$('.tool-log[open]')&&$('.tool-live').previousElementSibling.matches('.tool-log')"))
    await js("openChat(chat.id)")
    await wait("ready&&busy&&!!$('.approval')&&$('.tool-verb')?.textContent==='等待授权'")
    assert.deepEqual(await headers(),initial)
    await js("window.firstGroup=$('.tool-log');firstGroup.open=true;$('.tool-call').open=true")
    await approve()
    await wait("$('.tool-running code')?.textContent.includes('second-command')&&$('.tool-verb').textContent==='正在执行命令'")
    assert.ok(await js("!$('.tool-running').innerText.includes('second-command')&&!$('.tool-command').textContent&&$('.tool-command').ariaLabel==='查看命令'"))
    const arrow=()=>js("getComputedStyle($('.tool-command'),'::after').rotate")
    assert.equal(await arrow(),'-90deg')
    await js("$('.tool-command').click()")
    assert.ok(await js("$('.tool-running').innerText.includes('second-command')&&$('.tool-command').ariaExpanded==='true'"))
    assert.equal(await arrow(),'0deg')
    assert.ok(await fits())
    await js("$('.tool-command').click()")
    assert.ok(await js("!$('.tool-running').innerText.includes('long-command')"))
    assert.equal(await arrow(),'-90deg')
    const stamp=await js("parseFloat($('.tool-elapsed').textContent)")
    await delay(280)
    assert.ok(await js("parseFloat($('.tool-elapsed').textContent)")>stamp)
    assert.ok(await js("($('.tool-wheel').getAnimations().length>0)===document.body.classList.contains('motion')"))
    assert.ok(await fits())
    await js("firstGroup.open=false")
    await delay(180)
    await shot('live')
    await js("firstGroup.open=true")
    await wait("!!$('.approval')&&$('.tool-live code')?.textContent.includes('denied')")
    assert.ok(await js("$('.approval pre').innerText.includes('denied')&&!$('.tool-live').innerText.includes('denied')"))
    assert.ok(await js("firstGroup===$('.tool-log')&&firstGroup.open&&$('.tool-call').open&&firstGroup.querySelectorAll('.tool-call').length===2"))
    assert.deepEqual(await headers(),['执行了 2 条命令','读取了 2 个文件 · 失败 1 次 · 成功 1 次'])
    await js("$('.approval button').click()")
    await wait("busy&&stream.includes('再核对一次')&&!$('.tool-live')")
    await js("openChat(chat.id)")
    await wait("ready&&busy&&stream.includes('再核对一次')")
    assert.equal((await headers()).length,2)
    sendLastRead()
    await wait("busy&&!$('.tool-live')&&article.querySelectorAll('.tool-call').length===7")
    const expected=['执行了 2 条命令 · 成功 2 次 · 未执行 1 次','读取了 2 个文件 · 失败 1 次 · 成功 1 次','读取了 1 个文件','读取了 1 张图片']
    assert.deepEqual(await headers(),expected)
    const results=await snapshot()
    assert.match(results[0][1],/成功.*first-command/s)
    assert.match(results[0][2],/成功.*second-command/s)
    assert.match(results[0][3],/未执行.*未授权执行/s)
    assert.match(results[1][1],/"offset": 2.*"limit": 1.*输出\nsecond/s)
    assert.match(results[1][2],/失败.*missing.txt/s)
    assert.equal(fs.existsSync(path.join(project,'should-not-exist.txt')),false)
    console.log('PASS alternating commands and reads, running resume, timer, motion, in-place counts, approval, failure and body boundary')
    for(let i=0;i<100&&!release;i++)await delay(60)
    assert.ok(release)
    const image=await preview('live')
    fs.unlinkSync(path.join(project,'screen.png'))
    assert.ok(await js('busy'))
    release()
    await wait("!busy&&!!$('.final-answer')")
    assert.deepEqual(await snapshot(),results)
    await js("openChat(chat.id)")
    await wait("ready&&!busy&&!!$('.final-answer')")
    assert.deepEqual(await snapshot(),results)
    assert.ok(await js("!$('.tool-live,.tool-log[open]')&&$('.tool-log:last-child').previousElementSibling.previousElementSibling.textContent.includes('再核对一次')"))
    await js("$('.answer-time').click()")
    await delay(300)
    await shot('history')
    win.setSize(760,550)
    await delay(250)
    // Sample the diagonal chevron, where its painted bounds are widest.
    const diagonal=await js(`(()=>{
      const groups=[...article.querySelectorAll('.tool-log')]
      for(const d of groups)d.open=true
      const turns=article.getAnimations({subtree:true}).filter(a=>
        a.transitionProperty==='rotate'&&a.effect.target.matches('.tool-log>summary'))
      for(const a of turns){a.pause();a.currentTime=32}
      const widths=groups.map(d=>d.firstChild.scrollWidth-d.firstChild.clientWidth)
      for(const a of turns)a.finish()
      return {widths,count:turns.length,expected:document.body.classList.contains('motion')?groups.length:0}
    })()`)
    assert.equal(diagonal.count,diagonal.expected)
    assert.ok(diagonal.widths.every(w=>w<=1),JSON.stringify(diagonal))
    assert.ok(await fits())
    await shot('narrow')
    await js("$('.tool-call').open=true")
    assert.ok(await fits())
    assert.ok(await js("$('.tool-call[open] .tool-code').getBoundingClientRect().right<=article.getBoundingClientRect().right+1"))
    await shot('narrow-code')
    assert.ok(await preview('history')===image)
    assert.equal(requests.length,8)
    assert.equal(requests.at(-1).messages.filter(m=>m.role==='tool').length,7)
    assert.equal(await js("call('history').then(list=>list.filter(m=>m.tool).length)"),7)
    console.log('PASS settled and reopened history identical, seven results, narrow layout, live and history image preview after file removal')
    // Force event orderings the real filesystem cannot guarantee deterministically.
    await js("busy=true;startStream();article.replaceChildren(live,status);insights.start()")
    const event=e=>js("insights.event("+JSON.stringify(e)+")")
    const progress=(id,phase,more)=>event({type:'tool-progress',tool:{id,phase,...more}})
    // Approval IPC can arrive before stdout has announced the tool call.
    await js("changeUI.event({type:'approval',tool:'bash',id:'early',folder:'sample',preview:'echo early'})")
    await event({type:'answer-end',calls:[{name:'bash',id:'early',command:'echo early'}]})
    await progress('early','waiting',{name:'bash'})
    assert.ok(await js("$('.tool-live').nextElementSibling===$('.approval')&&$('.tool-live code').textContent==='echo early'"))
    await js("$('.approval').remove()")
    await progress('early','denied',{name:'bash'})
    await progress('early','end',{name:'bash',denied:true})
    assert.ok(await js("!$('.tool-live')&&article.querySelectorAll('.tool-call').length===1"))
    console.log('PASS early approval stays after the live tool and settles once')
    await js("article.replaceChildren(live,status);insights.start()")
    const calls=[{name:'read',id:'x',path:'x.txt'},{name:'bash',id:'y',command:'echo y'},{name:'read',id:'z',path:'z.txt'}]
    await event({type:'answer-end',calls})
    for(const t of calls)await progress(t.id,'start',t)
    assert.equal(await js("$('.tool-verb').textContent"),'正在读取文件')
    await progress('y','end',{output:'y'})
    assert.deepEqual(await headers(),['执行了 1 条命令'])
    assert.equal(await js("$('.tool-live code').textContent"),'x.txt')
    await progress('z','end',{output:'z'})
    await progress('x','end',{output:'x'})
    await progress('x','end',{output:'x'})
    assert.deepEqual(await headers(),['读取了 2 个文件','执行了 1 条命令'])
    assert.match((await snapshot())[0][1],/x\.txt/)
    await event({type:'answer-end',calls:[calls[0]]})
    await progress('x','start',{path:'new.txt'})
    await event({type:'failure'})
    assert.ok(await js("!$('.tool-live')&&article.querySelectorAll('.tool-call').length===4"))
    assert.match((await headers())[0],/已中断 1 次/)
    console.log('PASS reverse completion, duplicate end, ID reuse and engine interruption')
    await js("article.replaceChildren(live,status);insights.start()")
    const mixed=['no-extension','notes.txt','other.PNG','missing.webp'].map((path,i)=>({name:'read',id:'mix'+i,path}))
    await event({type:'answer-end',calls:mixed})
    await progress('mix1','end',{output:'text'})
    await progress('mix2','end',{images:[image]})
    assert.deepEqual(await headers(),['读取了 1 个文件','读取了 1 张图片'])
    await js("$('.tool-picture').parentNode.open=true;$('.tool-picture .tool-call').open=true")
    await progress('mix0','end',{images:[image]})
    await progress('mix3','end',{error:true,output:'missing'})
    assert.deepEqual(await headers(),['读取了 3 张图片 · 失败 1 次 · 成功 2 次','读取了 1 个文件'])
    assert.deepEqual(await js("Array.from($('.tool-log[open]').querySelectorAll('.tool-filename'),n=>n.textContent)"),['no-extension','other.PNG','missing.webp'])
    assert.equal(await js("$('.tool-call[open] .tool-filename').textContent"),'other.PNG')
    await progress('again','end',{name:'read',path:'other.PNG',images:[image]})
    assert.match((await headers())[0],/^读取图片 4 次/)
    console.log('PASS separate image and file groups, late image type, original order, failure and repeated path')
    await js("article.replaceChildren(live,status);insights.start()")
    await progress('gallery','end',{name:'read',images:[image,'data:image/png;base64,YQ==',null,image]})
    await js("for(const d of article.querySelectorAll('.tool-log,.tool-call'))d.open=!!d.querySelector('.tool-images')")
    await wait("article.querySelectorAll('.tool-images span').length===2")
    assert.ok(await js(`(()=>{
      const gallery=$('.tool-images'),items=gallery.querySelectorAll('button')
      return items.length===2&&items[1].ariaLabel.endsWith('4/4')&&gallery.scrollWidth<=gallery.clientWidth+1
    })()`))
    assert.ok(await fits())
    console.log('PASS multiple thumbnails wrap, invalid and missing images have independent placeholders')
    app.exit(0)
  }catch(e){
    console.error(e,await js("article.innerText.slice(-800)"),await headers(),requests.length)
    console.error('Overflow',await js("Array.from([feed,...article.querySelectorAll('.tool-log summary,.tool-live,.tool-now')],n=>[n.className,n.scrollWidth,n.clientWidth,n.textContent.slice(0,55)]).filter(([,w,c])=>w>c+1)"))
    await shot('failure');app.exit(1)
  }
}
require('../desktop/main.cjs')
