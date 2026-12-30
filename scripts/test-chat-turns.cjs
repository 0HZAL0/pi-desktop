const {app}=require('electron')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('只运行隔离的本地桌面测试')
const smoke=require('../desktop/smoke.cjs')
let release,requests=0
const notes=['先核对项目清单和测试记录。','两个文件里都列出了 29 条记录。再查一下发布说明，确认版本号是否与清单一致。']
const answer='已核对全部 **29 条记录**，清单与测试结果一致。\n\n- 两份文件均包含 29 条记录。\n- 发布说明中的版本号一致。'
smoke.onRequest=(request,res)=>{
  const step=requests++
  const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'turn-'+step,object:'chat.completion.chunk',model:'fixture',
    choices:[{index:0,delta,finish_reason}],...(finish_reason?{usage:{prompt_tokens:80,completion_tokens:30,total_tokens:110}}:{})})+'\n\n')
  const end=reason=>{chunk({},reason);res.end('data: [DONE]\n\n')}
  res.writeHead(200,{'content-type':'text/event-stream'})
  if(step<2){
    const tool_calls=(step?['release']:['files','checks']).map((id,index)=>({index,id,type:'function',function:{name:'read',
      arguments:JSON.stringify({path:path.join(app.getPath('userData'),id+'.txt')})}}))
    chunk({role:'assistant',content:notes[step]})
    setTimeout(()=>{chunk({tool_calls});end('tool_calls')},130)
  }else{
    release=()=>{chunk({role:'assistant',content:answer});setTimeout(()=>end('stop'),350)}
  }
  return true
}
smoke.check=async win=>{
  const wc=win.webContents,js=code=>wc.executeJavaScript(code)
  const out=path.resolve(process.env.PI_TEST_OUTPUT||'dist/chat-turns-qa/manual')
  fs.mkdirSync(out,{recursive:true})
  const shot=async name=>{await delay(320);fs.writeFileSync(path.join(out,name+'.png'),(await wc.capturePage()).toPNG())}
  const wait=async code=>{
    for(let i=0;i<200;i++){if(await js(code))return;await delay(70)}
    throw Error('等待超时 '+code)
  }
  const groups="Array.from(article.querySelectorAll('.tool-log'),d=>[d.previousElementSibling.textContent.trim(),d.firstChild.textContent,d.querySelectorAll('.tool-call').length])"
  const expected=[[notes[0],'读取了 2 个文件',2],[notes[1],'读取了 1 个文件',1]]
  const times="Array.from(article.querySelectorAll('.sent-time,.turn-duration,.finished-time'),n=>n.textContent)"
  const rowGaps=selector=>js(`(()=>{
    const rows=Array.from(article.querySelectorAll('${selector}'),n=>n.getBoundingClientRect())
    return rows.slice(1).map((r,i)=>Math.round(r.top-rows[i].bottom))
  })()`)
  const workRows='.progress-answer>p,.tool-log'
  const align=async expanded=>{
    assert.deepEqual(await rowGaps('.question,.sent-time,.answer-time,'+(expanded?workRows+',':'')+'.final-answer>p'),
      expanded?[4,12,10,10,10,10,10]:[4,12,10])
    assert.deepEqual(await rowGaps('.final-answer>ul,.final-answer .message-actions button:first-of-type'),[6])
    assert.ok(await js("feed.scrollWidth<=feed.clientWidth+1&&[...article.querySelectorAll('.message-actions,.tool-log,.answer-time')].every(n=>n.scrollWidth<=n.clientWidth+1)"))
  }
  try{
    const root=app.getPath('userData')
    assert.match(path.basename(root),/^pi-test-/)
    for(const name of ['files','checks','release'])fs.writeFileSync(path.join(root,name+'.txt'),name+' 29')
    await wait("typeof ready!=='undefined'&&ready&&model?.id==='fixture'")
    win.setSize(1080,820)
    await js('openChat(null,1,info.root)')
    await wait("ready&&chat.mode===1")
    await js("input.value='帮我核对项目清单、测试记录和发布说明。';submit()")
    await wait("busy&&article.querySelectorAll('.tool-log').length===2&&[...article.querySelectorAll('.tool-call')].every(d=>d.innerText.includes('成功')||d.textContent.includes('成功'))")
    assert.deepEqual(await js(groups),expected)
    assert.ok(await js("!!$('.sent-time')&&!$('.turn-process,.progress-answer .message-actions,.answer-metrics,.turn-duration')"))
    assert.deepEqual(await rowGaps(workRows),[10,10,10])
    await shot('work')
    await js("$('.tool-log>summary').click();$('.tool-call>summary').click()")
    assert.ok(await js("$('.tool-log').open&&!$('.tool-log:last-of-type').open&&$('.tool-call pre').innerText.includes('files 29')"))
    await js("openChat(chat.id)")
    await wait("ready&&busy&&article.querySelectorAll('.tool-log').length===2")
    assert.deepEqual(await js(groups),expected)
    assert.equal(await js("[...article.querySelectorAll('.progress-answer')].filter(n=>n.textContent).length"),2)
    console.log('PASS real Pi streaming, parallel and sequential tools, independent details, resume')
    release()
    await wait("!busy&&!!$('.turn-process:not([open])+.final-answer .finished-time')&&$('.answer-metrics')?.textContent.includes('Token/s')")
    const stamps=await js(times)
    assert.ok(await js("call('history').then(ms=>{const a=ms.at(-1),end=a.timestamp+a.durationMs;return $('.sent-time').dateTime===new Date(ms.find(m=>m.role==='user').timestamp).toISOString()&&$('.finished-time').dateTime===new Date(end).toISOString()&&$('.turn-duration').textContent===elapsedLabel(end-ms.find(m=>m.role==='user').timestamp)&&$('.answer-time').textContent===$('.turn-duration').textContent})"))
    assert.match(stamps[0],/^\d\d:\d\d:\d\d$/)
    assert.match(stamps[2],/^完成于 \d\d:\d\d:\d\d$/)
    assert.ok(await js("!$('.turn-process .message-actions,.turn-process .answer-metrics')&&$('.final-answer .answer-metrics').textContent.includes('Token/s')"))
    const detailsVisible=visible=>wait("['.answer-metrics','.turn-duration','.finished-time'].every(s=>getComputedStyle($(s)).opacity==='"+Number(visible)+"')")
    await detailsVisible(false)
    assert.ok(await js("getComputedStyle($('.sent-time')).opacity==='0'&&[...article.querySelectorAll('.final-answer .message-actions button:not([hidden])')].every(b=>getComputedStyle(b).opacity==='1')"))
    await align(false);await shot('done')
    const hover=async selector=>{
      const point=await js("(()=>{const r=$('"+selector+"').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()")
      wc.sendInputEvent({type:'mouseMove',...point})
    }
    const position=()=>js("$('.sent-time').getBoundingClientRect().toJSON()")
    const before=await position()
    await hover('.question')
    await wait("getComputedStyle($('.user-actions .edit-message')).opacity==='1'")
    assert.deepEqual(await position(),before)
    assert.ok(await js("getComputedStyle($('.sent-time')).opacity==='1'&&$('.sent-time').getBoundingClientRect().right<$('.user-actions button').getBoundingClientRect().left"))
    await detailsVisible(false)
    await shot('user-hover')
    await hover('.final-answer p')
    await wait("getComputedStyle($('.final-answer .edit-message')).opacity==='1'&&getComputedStyle($('.user-actions .edit-message')).opacity==='0'")
    assert.deepEqual(await position(),before)
    await detailsVisible(true)
    assert.equal(await js("getComputedStyle($('.sent-time')).opacity"),'0')
    await shot('answer-hover')
    await hover('#input')
    await detailsVisible(false)
    await js("$('.answer-time').click()")
    await align(true)
    assert.deepEqual(await js(groups),expected)
    await js("$('.tool-log:last-child>summary').click()")
    await shot('expanded')
    await align(true)
    await js("$('.answer-time').click();$('.answer-time').click()")
    assert.ok(await js("$('.tool-log:last-child').open&&!$('.tool-log').open"))
    await js("$('.answer-time').click();openChat(chat.id)")
    await wait("ready&&!busy&&!!$('.turn-process:not([open])')")
    assert.deepEqual(await js(times),stamps)
    assert.deepEqual(await js(groups),expected)
    await js("locateMessage('项目清单和测试记录')")
    assert.ok(await js("$('.turn-process').open&&CSS.highlights.has('search-hit')"))
    await js("CSS.highlights.delete('search-hit')")
    for(const [w,h] of [[760,550],[960,640],[1240,820],[1440,900],[1920,1080]]){
      win.setSize(w,h);await delay(200)
      await align(true)
      await shot('expanded-'+w)
    }
    assert.equal(requests,3)
    console.log('PASS completed and reopened history, real timestamps, search, five window sizes, exact gaps',stamps)
    win.setSize(960,640)
    await js(`(()=>{
      const read=(id,error=false)=>[
        {role:'assistant',content:[{type:'toolCall',id,name:'read',arguments:{path:id+'.txt'}}]},
        {role:'toolResult',tool:{id,name:'read',phase:'end',error}}
      ]
      render([{role:'user',content:'核对文件'},...read('one'),...read('two',true),
        {role:'compaction',tokensBefore:53714,content:'已核对清单，继续查看后续记录。',restorable:true,entryId:'checkpoint'},
        ...read('three'),{role:'assistant',content:'核对完成。'}])
      $('.answer-time').click()
    })()`)
    await wait("!!$('.tool-log+.compact-result+.tool-log')")
    await hover('#input')
    const labelColor=await js("document.body.classList.contains('dark')?'rgb(140, 140, 140)':'rgb(128, 125, 118)'")
    const color=selector=>js("getComputedStyle($('"+selector+"')).color")
    for(const selector of ['.tool-log>summary','.tool-log>summary svg','.compact-result>summary']){
      assert.equal(await color(selector),labelColor,selector)
    }
    assert.ok(await js(`(()=>{
      const d=$('.compact-result'),s=d.firstChild,t=$('.tool-log>summary')
      return !d.open&&getComputedStyle(d).borderWidth==='0px'&&s.firstElementChild?.matches('svg')&&
        s.textContent.includes('53,714 Token')&&getComputedStyle(s).fontSize==='13px'&&
        getComputedStyle(t).fontSize==='13px'&&s.getBoundingClientRect().left===t.getBoundingClientRect().left&&
        s.offsetWidth<d.offsetWidth
    })()`))
    await shot('compact-row')
    assert.deepEqual(await rowGaps('.answer-time,.tool-log>summary,.compact-result>summary,.final-answer>p'),[10,10,10,10])
    await js("$('.tool-log>summary').click()")
    assert.deepEqual(await rowGaps('.tool-log[open]>.tool-call>summary'),[8])
    assert.equal(await color('.tool-call:not(.tool-error)>summary'),labelColor)
    assert.equal(await color('.tool-error>summary'),await color('.tool-failures'))
    assert.notEqual(await color('.tool-failures'),labelColor)
    await shot('tool-spacing')
    await js("$('.tool-call>summary').click()")
    assert.ok(await js(`(()=>{
      const block=$('.tool-call[open] .tool-code'),style=getComputedStyle(block)
      return block.offsetHeight>0&&parseFloat(style.borderTopWidth)>0&&style.backgroundColor!=='rgba(0, 0, 0, 0)'&&
        Array.from(block.querySelectorAll('.tool-actions button'),b=>b.textContent).join('|')==='换行|复制|在工作面板查看'&&block.querySelector('pre').innerText.includes('one.txt')
    })()`))
    await shot('tool-code')
    await js("$('.tool-code .tool-actions button').click()")
    assert.equal(await js("getComputedStyle($('.tool-code pre')).whiteSpace"),'pre-wrap')
    await js("$('.tool-call>summary').click()")
    await js("$('.tool-log>summary').click()")
    const failureColor=await js("getComputedStyle($('.tool-failures')).color")
    for(const selector of ['.tool-log>summary','.compact-result>summary']){
      await hover(selector)
      await wait("$('"+selector+"').matches(':hover')")
      assert.ok(await js(`(()=>{
        const row=$('${selector}'),style=getComputedStyle(row)
        return style.color===getComputedStyle(article).color&&
          style.backgroundColor==='rgba(0, 0, 0, 0)'&&style.boxShadow==='none'
      })()`))
      assert.equal(await js("getComputedStyle($('.tool-failures')).color"),failureColor)
      if(selector==='.tool-log>summary')await shot('tool-hover')
    }
    await hover('#input')
    await js("$('.compact-result>summary').click()")
    assert.ok(await js("$('.compact-result').open&&$('.compact-result p').offsetHeight>0&&$('.context-restore').offsetWidth>0"))
    await shot('compact-open')
    await js("$('.compact-result>summary').click()")
    assert.ok(await js("!$('.compact-result').open&&!$('.tool-log[open]')"))
    console.log('PASS compact tool labels, borderless compaction, icon alignment, summary and restore control')
    app.exit(0)
  }catch(e){
    console.error(e,await js("article.innerText.slice(-550)"),await js(groups),requests)
    await shot('failure');app.exit(1)
  }
}
require('../desktop/main.cjs')
