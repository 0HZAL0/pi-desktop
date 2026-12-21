const {app}=require('electron')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('仅使用临时配置')
const smoke=require('../desktop/smoke.cjs')
const requests=[]
let release
smoke.onRequest=(r,res)=>{
  requests.push(r)
  const last=r.messages.at(-1)
  if(last.role==='tool'&&last.tool_call_id==='third'){
    release=()=>reply({role:'assistant',content:'已检查三个文件。'},'stop')
    return true
  }
  if(last.role==='user'&&/检查三个文件|单项成功/.test(JSON.stringify(last))||last.role==='tool'&&last.tool_call_id==='second'){
    const ids=last.role==='tool'?['third']:JSON.stringify(last).includes('单项成功')?['single']:['first','second']
    const tool_calls=ids.map((id,index)=>({id,index,type:'function',function:{name:'read',
      arguments:JSON.stringify({path:path.join(app.getPath('userData'),id==='second'?'absent.txt':'example.txt')})}}))
    reply({role:'assistant',tool_calls},'tool_calls')
    return true
  }
  function reply(delta,reason){
    res.writeHead(200,{'content-type':'text/event-stream'})
    for(const [data,finish_reason] of [[delta,null],[{},reason]])
      res.write('data: '+JSON.stringify({id:'x',model:'fixture',object:'chat.completion.chunk',choices:[{index:0,delta:data,finish_reason}]})+'\n\n')
    res.end('data: [DONE]\n\n')
  }
}
smoke.check=async win=>{
  const wc=win.webContents,js=code=>wc.executeJavaScript(code)
  const out=path.resolve(process.env.PI_TEST_OUTPUT||'dist/slash-qa',process.argv.includes('--smoke-dark')?'dark':'light')
  fs.mkdirSync(out,{recursive:true})
  const shot=async name=>{await delay(330);fs.writeFileSync(path.join(out,name+'.png'),(await wc.capturePage()).toPNG())}
  const wait=async (code,until=()=>true)=>{
    for(let i=0;i<170;i++){if(await js(code)&&until())return;await delay(60)}
    throw Error('timeout '+code)
  }
  const type=text=>js("input.focus();input.value="+JSON.stringify(text)+";input.dispatchEvent(new Event('input'))")
  const press=async keyCode=>{
    for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode})
    await delay(75)
  }
  const menu="!!$('.skill-menu:popover-open')"
  const current="$('.slash-options [aria-selected=true] span')?.innerText"
  const header="$('.tool-log>summary')?.textContent"
  const mixed='工具调用 · 3 · 失败 1 次 · 成功 2 次'
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    fs.writeFileSync(path.join(app.getPath('userData'),'example.txt'),'本地测试文本')
    win.setSize(1050,790)
    await wait("typeof ready!=='undefined'&&ready&&model?.id==='fixture'")
    // The smoke resource importer supplies a fixed in-memory SKILL.md.
    const addSkills=async n=>js(`(async()=>{
      const api=arg=>call('resources',{id:chat.id,key:'skills',...arg})
      for(let i=0;i<${n};i++){
        const {skills}=await api({op:'github',url:'https://github.com/demo/test/blob/main/notes${n}-'+i+'/SKILL.md'})
        const value=skills.at(-1).id
        const title=${n}===1?'整理笔记':'验收技能 '+i
        await api({op:'edit',title,body:'请'+title+'。',value})
        if(i<10)await api({op:'toggle',value})
      }
    })()`)
    await addSkills(1)
    await type('/')
    await wait(current+"==='整理笔记'")
    await shot('menu')
    await press('Down')
    assert.equal(await js(current),'/model')
    await press('Up')
    await press('Tab')
    assert.equal(await js('input.value'),'请整理笔记。\n')
    assert.ok(await js("document.activeElement===input&&!$('.skill-menu:popover-open')&&personal.load(chat).text===input.value"))
    await type('/笔记')
    await wait(current+"==='整理笔记'&&"+menu)
    await js("input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}))")
    assert.equal(await js('input.value'),'/笔记')
    await press('Enter')
    assert.equal(await js('input.value'),'请整理笔记。\n')
    console.log('PASS enabled skill, arrows, Tab and Enter insert only, IME and draft')
    await type('/MoD')
    await press('Tab')
    assert.equal(await js('input.value'),'/model')
    assert.ok(await js(menu+"&&!$('#model-menu:popover-open')"))
    await shot('filled')
    await js("features.set('enter',false)")
    await press('Enter')
    await wait("!!$('#model-menu:popover-open')&&input.value===''")
    await js("features.set('enter',true);by('model-menu').hidePopover()")
    await type('/搜索')
    await delay(300)
    const pt=await js("(()=>{const r=$('.slash-options button').getBoundingClientRect();return {x:Math.round(r.x+20),y:Math.round(r.y+10)}})()")
    for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,...pt,button:'left',clickCount:1})
    await wait("input.value==='/search'&&!modal.open&&document.activeElement===input")
    await press('Enter')
    await wait("modal.open&&modal.classList.contains('chat-search')")
    await js('modal.close()')
    await type('/new')
    await js("by('send').click()")
    assert.equal(await js('input.value'),'/new')
    await press('Escape')
    assert.ok(!await js(menu))
    await type('/tmp/file')
    assert.ok(!await js(menu))
    await type('正文 /model')
    assert.ok(!await js(menu))
    await type('/unknown')
    await wait('!'+menu)
    assert.equal(requests.length,0)
    console.log('PASS command fill via click/Tab, Enter only execution, Escape, paths, no model requests')
    for(const [command,selector] of [
      ['/skills','.studio[open] [data-page=skills]'],['/memory','.studio[open] [data-page=memory]'],
      ['/usage','.usage-dialog[open] .usage-scope'],['/settings','dialog[open] .preference-group'],
      ['/assistant','#assistant-menu:popover-open']
    ]){
      await type(command)
      await press('Enter')
      await wait("!!$('"+selector+"')&&!input.value")
      await js("if($('dialog[open]'))$('dialog[open]').close();else by('assistant-menu').hidePopover()")
      await delay(260)
    }
    assert.equal(requests.length,0)
    console.log('PASS skill manager, memory, usage, settings and assistant actions')
    await addSkills(11)
    await type('/')
    await wait(current+"==='整理笔记'")
    assert.ok(await js("!$('.slash-options').textContent.includes('验收技能 10')"))
    await press('Up')
    assert.ok(await js(current+"==='/settings'&&$('.slash-options').scrollTop>0"))
    await press('Down')
    assert.ok(await js(current+"==='整理笔记'&&$('.slash-options').scrollTop===0"))
    await js('switchMode(1)')
    await wait("chat.mode===1&&ready&&!input.value&&!$('.skill-menu:popover-open')")
    win.setSize(760,550)
    await type('/')
    await delay(400)
    assert.equal(await js(current),'/model')
    assert.ok(await js("!$('.slash-options').innerText.includes('整理笔记')"))
    await press('Up')
    assert.equal(await js(current),'/settings')
    await shot('narrow')
    assert.ok(await js("(()=>{const r=$('.skill-menu').getBoundingClientRect(),b=by('box').getBoundingClientRect(),s=$('.slash-options [aria-selected=true]').getBoundingClientRect();return r.top>=0&&r.right<=innerWidth&&Math.abs(r.left-b.left)<1&&Math.abs(b.top-8-r.bottom)<1&&s.bottom<=r.bottom&&s.top>=r.top})()"))
    console.log('PASS mode isolation, narrow menu geometry and keyboard scrolling')
    win.setSize(1080,820)
    await type('检查三个文件')
    await press('Enter')
    await wait('busy&&'+header+'==='+JSON.stringify(mixed),()=>!!release)
    await shot('live')
    await type('/')
    await wait(menu)
    assert.ok(await js("!$('.slash-options').textContent.includes('/model')"))
    await press('Escape')
    assert.ok(await js("busy&&!$('.skill-menu:popover-open')"))
    await type('')
    release()
    await wait("!busy&&article.innerText.includes('已检查三个文件')")
    assert.equal(await js(header),mixed)
    await type('/compact')
    await press('Enter')
    await wait("!!$('.compact-dialog[open]')")
    await js("$('.compact-dialog').close()")
    await type('单项成功')
    await press('Enter')
    await wait("!busy&&article.querySelectorAll('.tool-log').length===2")
    await js("openChat(chat.id)")
    assert.deepEqual(await js("Array.from(article.querySelectorAll('.tool-log>summary'),s=>s.textContent)"),[mixed,'工具调用 · 1'])
    await js("$('.tool-log').open=false;feed.scrollTop=0")
    await shot('history')
    console.log('PASS live & reopened multi-step read tools, mixed counts, single success, compact confirmation')
    await js("(()=>{const messages=[{role:'assistant',content:[{type:'toolCall',id:'unfinished'}]},...['ok','bad','denied','ok'].map(id=>({role:'toolResult',tool:{id,phase:'end',error:id!=='ok',output:id==='denied'?'未授权执行':''}}))];article.replaceChildren();insights.render(messages);messages.forEach(insights.beforeMessage)})()")
    assert.equal(await js(header),'工具调用 · 4 · 失败 1 次 · 成功 1 次 · 未执行 1 次 · 已中断 1 次')
    console.log('PASS interrupted and denied tools excluded, no duplicate result counting')
    const owner=await js('chat.id'),count=requests.length
    await type('/new')
    await press('Tab')
    assert.equal(await js('chat.id'),owner)
    await press('Enter')
    await wait("ready&&!chat.title&&chat.id!=="+JSON.stringify(owner))
    assert.equal(requests.length,count)
    console.log('PASS new conversation only after Enter')
    app.exit(0)
  }catch(e){
    console.error(e,await js("document.body.innerText.slice(-540)"),requests.map(r=>r.messages.at(-1).role))
    await shot('failure')
    app.exit(1)
  }
}
require('../desktop/main.cjs')
