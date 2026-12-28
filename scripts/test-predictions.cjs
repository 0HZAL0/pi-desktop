const {app}=require('electron')
const assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('仅使用临时配置和本地模拟模型')
const smoke=require('../desktop/smoke.cjs')
const requests=[]
let latency=0
const suggestion='再检查一下移动端布局'
let scopeFixture=false
let fixtureAnswer='依赖检查已完成。'
smoke.onRequest=(r,res)=>{
  const prediction=JSON.stringify(r.messages[0]).includes('下一条消息预测器')
  if(!prediction&&!scopeFixture)return
  if(prediction)requests.push(r)
  const content=prediction?JSON.stringify({suggestion:scopeFixture?'请直接升级依赖。':suggestion}):fixtureAnswer
  setTimeout(()=>{
    if(res.destroyed)return
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    const delta={role:'assistant',content}
    const event={id:'prediction',object:'chat.completion.chunk',model:r.model,choices:[{index:0,delta,finish_reason:'stop'}],
      usage:{prompt_tokens:100,completion_tokens:10,total_tokens:110}}
    res.end('data: '+JSON.stringify(event)+'\n\ndata: [DONE]\n\n')
  },latency)
  return true
}
smoke.check=async win=>{
  const wc=win.webContents,js=s=>wc.executeJavaScript(s)
  const predictions=require('../desktop/predictions.cjs')
  const warm=predictions.warm
  const warmBefore=[]
  predictions.warm=env=>{
    warmBefore.push(requests.length)
    return warm(env)
  }
  wc.on('console-message',e=>{if(e.level==='error')console.error(e.message,e.lineNumber)})
  const wait=async s=>{
    for(let i=0;i<240;i++){if(await js(s))return;await delay(60)}
    throw Error('timeout '+s)
  }
  const send=async s=>{
    await js('input.value='+JSON.stringify(s)+';input.dispatchEvent(new Event("input"));submit()')
    await wait('ready&&!busy&&!submitting&&!opening')
  }
  const visible="!by('prediction').hidden"
  const key=k=>js("input.focus();input.dispatchEvent(new KeyboardEvent('keydown',{key:'"+k+"',bubbles:true,cancelable:true}))")
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    await wait("typeof ready!=='undefined'&&ready&&model?.provider==='fixture'")
    assert.equal(await js("features.enabled('predictions')"),false)
    await send('默认关闭')
    assert.deepEqual(warmBefore,[])
    await js("settings('services');by('list').querySelector('button.jump').click()")
    await wait("!!by('title-model-settings')")
    assert.equal(await js("!!by('prediction-model-settings')"),false)
    await js("modal.close()")
    for(const mode of [0,1,2]){
      if(mode)await js('openChat(null,'+mode+',info.root)')
      assert.equal(await js("preferencesUI.active().predict"),false)
      assert.equal(await js("preferencesUI.active().prediction"),null)
      await js("settings();by('pref-tabs').selectOption('"+['chat','study','code'][mode]+"');by('prefrail').querySelectorAll('button')[1].click()")
      assert.equal(await js("!!by('list').querySelector('select')"),false)
      await js("by('list').querySelector('[aria-label=智能输入预测]').click()")
      await wait("!!by('list').querySelector('select')")
      await js("(()=>{const c=by('list').querySelector('select');c.value=modeSettings.key({provider:'fixture',id:'alternate'});c.dispatchEvent(new Event('change'))})()")
      await wait("preferencesUI.active().prediction?.id==='alternate'")
      await js("by('list').querySelector('[aria-label=智能输入预测]').click()")
      await wait("!by('list').querySelector('select')&&!preferencesUI.active().predict")
      await js("by('list').querySelector('[aria-label=智能输入预测]').click()")
      await wait("preferencesUI.active().predict&&by('list').querySelector('select')?.value===modeSettings.key(preferencesUI.active().prediction)")
      await js("modal.close()")
      if(mode===0){
        await js("preferencesUI.save(0,{hidden:[preferencesUI.active().prediction]})")
        assert.equal(await js("preferencesUI.visible().some(m=>m.id==='alternate')"),false)
      }
      await send('检查页面布局'+mode)
      await wait(visible)
      assert.deepEqual(warmBefore,Array.from({length:mode+1},(_,i)=>i))
      const r=requests.at(-1)
      assert.equal(r.model,'alternate')
      assert.ok(!r.tools?.length)
      assert.match(JSON.stringify(r.messages),new RegExp('检查页面布局'+mode))
      assert.equal(requests.length,mode+1)
      assert.equal(await js("input.value===''&&by('send').disabled&&!personal.load(chat)?.text"),true)
      assert.equal(await js("call('history').then(ms=>JSON.stringify(ms).includes('"+suggestion+"'))"),false)
      assert.equal(await js("call('statistics').then(s=>s.rows.filter(r=>r.kind==='prediction'&&r.chatId===chat.id).length)"),1)
      if(mode===0){
        const owner=await js('chat.id')
        await js('openChat(null,0,info.root)')
        assert.ok(await js("by('prediction').hidden&&!input.value"))
        await js('openChat('+JSON.stringify(owner)+')')
        await wait(visible)
        assert.equal(requests.length,1)
        for(const zoom of [1,1.25,1.5,2]){
          wc.setZoomFactor(zoom)
          await js("document.body.classList.toggle('dark',"+(zoom>1.25)+")")
          await delay(120)
          assert.ok(await js(`(()=>{
            const a=input.getBoundingClientRect(),b=by('prediction').getBoundingClientRect(),k=$('#prediction kbd')
            return b.left>=a.left&&b.right<=a.right+1&&b.bottom<=a.bottom+1&&b.height>0&&
              k.getBoundingClientRect().width>0&&k.getBoundingClientRect().right<=a.right+1&&getComputedStyle(k).opacity==='1'&&
              getComputedStyle(input,'::before').content==='none'
          })()`))
          if(process.env.PI_TEST_OUTPUT){
            fs.mkdirSync(process.env.PI_TEST_OUTPUT,{recursive:true})
            const rect=await js(`(()=>{const r=by('box').getBoundingClientRect()
              return {x:Math.floor(r.x*${zoom}),y:Math.floor(r.y*${zoom}),width:Math.ceil(r.width*${zoom}),height:Math.ceil(r.height*${zoom})}})()`)
            const image=await wc.capturePage(rect)
            fs.writeFileSync(path.join(process.env.PI_TEST_OUTPUT,'prediction-'+zoom+'.png'),image.toPNG())
          }
        }
        wc.setZoomFactor(1)
        assert.equal(await key('Tab'),false)
        assert.equal(await js('input.value'),suggestion)
        assert.ok(await js("input.selectionStart===input.value.length&&personal.load(chat).text===input.value&&!busy&&!by('send').disabled"))
      }else if(mode===1){
        assert.equal(await key('Escape'),false)
        assert.ok(await js("by('prediction').hidden&&!input.value"))
      }else{
        await js("input.dispatchEvent(new CompositionEvent('compositionstart'))")
        assert.equal(await key('Tab'),true)
        await js("input.dispatchEvent(new CompositionEvent('compositionend'))")
        assert.ok(await js("by('prediction').hidden&&!input.value"))
      }
      console.log('PASS prediction mode',mode)
    }
    latency=1200
    await js("preferencesUI.save(chat.mode,{prediction:null})")
    await send('慢速预测')
    for(let i=0;i<120&&requests.length<4;i++)await delay(50)
    assert.equal(requests.length,4)
    assert.equal(requests.at(-1).model,await js('model.id'))
    await js("input.value='我自己的草稿';input.dispatchEvent(new Event('input'))")
    await delay(1400)
    assert.ok(await js("by('prediction').hidden&&input.value==='我自己的草稿'"))
    latency=0
    await send('重新检查')
    await wait(visible)
    await js("input.value='/plan';input.dispatchEvent(new Event('input'));input.focus()")
    await wait("!!$('.skill-menu:popover-open')")
    assert.equal(await key('Tab'),false)
    assert.ok(await js("by('prediction').hidden&&!input.value.includes('"+suggestion+"')"))
    await js("slashMenu.close();slashMenu.restore();input.value='';input.dispatchEvent(new Event('input'))")
    await send('附件测试')
    await wait(visible)
    await js("addFiles([new File(['文件内容'],'demo.txt')])")
    await wait("files.length===1&&by('prediction').hidden")
    await send('验证不含附件')
    await wait(visible)
    assert.doesNotMatch(JSON.stringify(requests.at(-1)),/demo\.txt|pi-attachment:|文件内容/)
    assert.match(JSON.stringify(requests.at(-1)),/验证不含附件/)
    await send('谢谢，先到这里。')
    await delay(600)
    assert.ok(await js("by('prediction').hidden"))
    assert.equal(requests.length,7)
    await send('继续排查')
    await wait(visible)
    await js("preferencesUI.save(chat.mode,{predict:false})")
    assert.ok(await js("by('prediction').hidden"))
    const starts=warmBefore.length
    await send('关闭后')
    await delay(600)
    assert.equal(warmBefore.length,starts)
    assert.equal(requests.length,8)
    console.log('PASS prediction cancellation, model follow and opt-out')
    scopeFixture=true
    await js("openChat(null,0,info.root)")
    await send('先检查依赖，下一步我需要升级清单。')
    await wait(visible)
    assert.equal(await js("by('prediction').querySelector('span').textContent"),'请列出升级清单。')
    assert.equal(requests.length,8)
    assert.equal(await js("call('statistics').then(s=>s.rows.filter(r=>r.kind==='prediction'&&r.chatId===chat.id).length)"),0)
    await key('Escape')
    for(const [user,expected] of [
      ['先核对依赖，再整理成表格。','请整理成表格。'],
      ['先检查依赖，然后翻译成英文。','请翻译成英文。'],
      ['先检查依赖，之后给详细版。','请给我详细版。']
    ]){
      await send(user)
      await wait(visible)
      assert.equal(await js("by('prediction').querySelector('span').textContent"),expected)
      assert.equal(requests.length,8)
      await key('Escape')
      assert.ok(await js("by('prediction').hidden&&!input.value"))
    }
    console.log('PASS local format, translation, variant and dismissal')
    for(const [user,expected] of [
      ['改成表格吧，先检查依赖。','请整理成表格。'],
      ['先检查依赖，然后列出三条建议。','请列出三条建议。'],
      ['只检查依赖，查完给我修复建议。','请给出修复建议。']
    ]){
      await send(user)
      await wait(visible)
      assert.equal(await js("by('prediction').querySelector('span').textContent"),expected)
      await key('Tab')
      assert.equal(await js('input.value'),expected)
      await js("input.value='';input.dispatchEvent(new Event('input'))")
    }
    assert.equal(requests.length,8)
    console.log('PASS corrected format, explicit count and read-only suggestion acceptance')
    fixtureAnswer='已跑完测试，出现三处错误。'
    await send('先跑测试，然后给我测试报告，最后修复。')
    await wait(visible)
    assert.equal(await js("by('prediction').querySelector('span').textContent"),'请给我测试报告。')
    assert.equal(requests.length,8)
    await key('Escape')
    fixtureAnswer='依赖检查已完成。'
    console.log('PASS failed assertions allow a report, without starting a repair')
    for(const [user,answer,expected] of [
      ['Summarize the plans, then compare them in a table.','A is free and B costs more.','Compare them in a table.'],
      ['先复核数据，然后只列新增记录。','数据已复核。','请只列新增记录。'],
      ['先精简文案，再翻成英语，别翻译 SDK。','精简后为「SDK 可供下载」。','请翻译成英语，保留 SDK。']
    ]){
      fixtureAnswer=answer
      await send(user)
      await wait(visible)
      assert.equal(await js("by('prediction').querySelector('span').textContent"),expected)
      await key('Escape')
      await wait("by('prediction').hidden")
    }
    assert.equal(requests.length,8)
    console.log('PASS intermediate step, revised scope and protected term without model calls')
    for(const [user,answer,expected] of [
      ['先核对原始数据，接着按地区分组汇总费用，统一用美元，最后分析趋势。','数据已核对。','请按地区分组汇总费用，统一用美元。'],
      ['Describe the plans first, then compare them in a table. End with your choice.','Starter includes storage. Pro adds analytics.','Compare them in a table.'],
      ['先读资料，然后给出摘要，最后写三个标题，不加标点。','资料已读完。摘要：春季的海边。','请写三个标题，不加标点。']
    ]){
      fixtureAnswer=answer
      await send(user)
      await wait(visible)
      assert.equal(await js("by('prediction').querySelector('span').textContent"),expected)
      await key('Tab')
      assert.equal(await js('input.value'),expected)
      await js("input.value='';input.dispatchEvent(new Event('input'))")
    }
    assert.equal(requests.length,8)
    console.log('PASS ordered requests, composite units and count in Tab completions')
    for(const [user,answer] of [
      ['帮我看看两间自习室。','两间都空着，你更想用哪间？'],
      ['准备通知，发出去之前问我。','通知写好了，可以发送吗？']
    ]){
      fixtureAnswer=answer
      await send(user)
      await delay(500)
      assert.ok(await js("by('prediction').hidden&&!input.value"))
      assert.equal(requests.length,8)
    }
    fixtureAnswer='春天，草地长出了嫩芽。'
    await send('按春夏秋冬的顺序每次写一段。')
    await wait(visible)
    await key('Tab')
    assert.equal(await js('input.value'),'请接着写一段关于夏天的内容。')
    await js("input.value='';input.dispatchEvent(new Event('input'))")
    assert.equal(requests.length,8)
    console.log('PASS choices and approval stay silent, next item accepts Tab locally')
    for(const [user,answer,expected] of [
      ['先查两家店的费用，然后用表格比较运费，最后推荐一家。','已查到，分别是 8 元和 12 元。','请用表格比较运费。'],
      ['按背景、原因、影响的顺序，每轮只讲一项。','背景是上个月的政策变化。','请给出原因。'],
      ['下一个环节。','原因是需求大幅增长。','请给出影响。']
    ]){
      fixtureAnswer=answer
      await send(user)
      await wait(visible)
      await key('Tab')
      assert.equal(await js('input.value'),expected)
      await js("input.value='';input.dispatchEvent(new Event('input'))")
      assert.equal(requests.length,8)
    }
    console.log('PASS isolated comparison and multi-turn semantic sequence')
    fixtureAnswer='依赖检查已完成。'
    await send('只检查依赖，先别改。')
    await wait("call('statistics').then(s=>s.rows.some(r=>r.kind==='prediction'&&r.chatId===chat.id))")
    assert.equal(requests.length,9)
    assert.ok(await js("by('prediction').hidden&&!input.value"))
    console.log('PASS local checklist without a model request and blocked scope expansion')
    app.exit(0)
  }catch(error){
    console.error(error,requests.length,await js("({ready,busy,opening,model:model?.id,notice:by('notice').innerText})").catch(()=>null))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
