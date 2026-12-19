// PI_UI_CHECK=1 PI_REVIEW_VERSION=1.12 electron scripts/review.cjs --smoke
const assert=require('node:assert/strict')
module.exports=async({win,wc,js,act,wait,close,sleep})=>{
  const errors=[]
  const check=async (label,expr)=>{
    const value=await js(expr)
    console.log(value?'PASS':'FAIL',label)
    if(!value)errors.push(label)
  }
  const key=async(keyCode,modifiers=[])=>{
    for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode,modifiers})
    await sleep(80)
  }
  if(process.argv.includes('--check-no-motion'))await act("features.set('motion',false);motion.sync()")
  if(process.argv.includes('--check-no-motion')||process.argv.includes('--force-prefers-reduced-motion'))
    await check('motion disabled',"!document.body.classList.contains('motion')")
  win.setSize(760,550);await sleep(400)
  await act("input.focus();input.value='';update()")
  await wc.insertText('第一行\n测试文本'.repeat(20)+'末行')
  await sleep(350)
  const whole="(()=>{const s=getComputedStyle(input),lines=(input.clientHeight-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom))/parseFloat(s.lineHeight);return Math.abs(lines-Math.round(lines))<.05&&Math.abs(input.scrollHeight-input.scrollTop-input.clientHeight)<2&&Math.abs(by('input-area').clientHeight-input.offsetHeight)<=1})()"
  console.log(await js("[innerHeight,input.clientHeight,input.scrollHeight,input.scrollTop,getComputedStyle(input).lineHeight]"))
  await check('whole rows after insertion',whole)
  await key('Enter',['shift']);await sleep(290)
  await check('newline',whole)
  await act('input.scrollTop=0');await sleep(290)
  await check('manual scroll remains at top','input.scrollTop===0')
  await key('End',['control']);await sleep(270)
  await check('return to bottom',whole)
  for(const [w,h] of [[960,640],[1240,820],[760,550]]){
    win.setSize(w,h);await sleep(410)
    await check('resize '+w,whole)
  }
  await act("input.select()");await key('Backspace');await sleep(300)
  await check('delete to one line',"!input.value&&input.clientHeight===32")
  await act("input.value='';update();studio.open('tasks')")
  const click=text=>"Array.from(document.querySelectorAll('.studio-body button')).find(b=>b.textContent==="+JSON.stringify(text)+").click()"
  await wait("$('.studio-body')?.innerText.includes('新建工作流')")
  await act(click('新建工作流'))
  await check('custom picker, time and textarea',"getComputedStyle($('.studio select')).appearance==='base-select'&&!!$('.studio .studio-time svg')&&getComputedStyle($('.studio textarea')).resize==='none'")
  await act("$('.studio-time input').value='2359';$('.studio-time input').focus();$('.studio-time input').setSelectionRange(0,0)")
  await key('Up')
  await check('keyboard clock wrap',"$('.studio-time input').value==='00:59'")
  await act("$('.studio-time input').select()");await key('Backspace')
  await check('clear clock',"$('.studio-time input').value===''")
  await act("window.pick=document.querySelectorAll('.studio select')[1];pick.options[1].text='很长的模型名称'.repeat(40);pick.focus()")
  await wc.executeJavaScript('pick.showPicker()',true)
  await wait("pick.matches(':open')")
  await key('Down');await key('Enter')
  await check('picker keyboard and focus',"document.activeElement===pick&&pick.selectedIndex===1&&!pick.matches(':open')&&pick.closest('.studio-row').scrollWidth<=pick.closest('.studio-row').clientWidth+1")
  await check('disabled empty list',"studio.select('空',[]).disabled")
  await close()
  await act("studio.open('models')")
  await wait("!!$('.studio textarea')")
  await act("$('.studio textarea').value='请演示数组去重';$('.studio button.primary').click()")
  await wait("by('confirmation').open")
  await act("by('confirm-enter').click()")
  await wait("document.querySelectorAll('.compare-results pre').length===2")
  await check('Markdown in both columns',"[...document.querySelectorAll('.compare-results .answer')].filter(n=>n.querySelector('p strong')&&n.querySelector('table')&&n.querySelector('h3')&&n.querySelector('li')&&n.querySelector('.code-fold')&&n.querySelector('.hljs-keyword')&&!n.querySelector('.message-actions')).length===2")
  await check('shared toolbar geometry',`[...document.querySelectorAll('.compare-column .code-toolbar')].every(n=>{
    const bar=n.getBoundingClientRect(),button=n.lastChild.getBoundingClientRect()
    return getComputedStyle(n).paddingLeft==='16px'&&[bar.right-button.right,button.top-bar.top,bar.bottom-button.bottom].every(x=>Math.abs(x-8)<1)
  })`)
  for(const value of [false,true]){
    await act("features.set('lineNumbers',"+value+");applyFeatures()")
    await check('line numbers '+value,"[...document.querySelectorAll('.compare-column .code-body')].every(n=>(getComputedStyle(n,'::before').content!=='none')==="+value+")")
  }
  const {clipboard}=require('electron'),write=clipboard.writeText
  let copied
  try{
    clipboard.writeText=text=>{copied=text}
    await act("$('.compare-results .code-copy').click()")
    await wait("$('.compare-results .code-copy').ariaLabel==='已复制'")
    assert.equal(copied,await js("$('.compare-results pre').textContent.trimEnd()"))
  }finally{clipboard.writeText=write}
  await act("$('.compare-results .code-wrap').click();document.querySelectorAll('.compare-results .code-fold')[1].click()")
  await sleep(300)
  await check('independent blocks',"[...document.querySelectorAll('.compare-results .code-region')].map(n=>[n.inert,!!n.querySelector('.wrapped')].join()).join()==='false,true,true,false'")
  const sample='<input autofocus><video src="https://example.org"></video>\n\n[无效](javascript:void(0))\n\n'+'很长'.repeat(300)+'\n\n\x60\x60\x60js\nconst test = "'+'x'.repeat(400)+'"\n\x60\x60\x60'
  await act("window.probe=$('.compare-column .answer');probe.replaceChildren();markdown(probe,"+JSON.stringify(sample)+",comparisonRenderer);probe.querySelector('pre').scrollLeft=80")
  await sleep(300)
  await check('safe markup and inner horizontal scroll',"!probe.querySelector('video,input,script,img,a[href]')&&probe.querySelector('pre').scrollLeft>0&&$('.studio-body').scrollWidth<=$('.studio-body').clientWidth+1")
  const table='|'+('数据列|'.repeat(20))+'\n|'+('---|'.repeat(20))+'\n|'+('内容|'.repeat(20))
  await act("window.otherProbe=document.querySelectorAll('.compare-column .answer')[1];otherProbe.replaceChildren();markdown(otherProbe,"+JSON.stringify(table)+",comparisonRenderer);otherProbe.querySelector('table').scrollLeft=80")
  await check('wide table and long code scroll independently',"otherProbe.querySelector('table').scrollLeft>0&&probe.querySelector('pre').scrollLeft>0&&$('.studio-body').scrollWidth<=$('.studio-body').clientWidth+1")
  await act("$('.studio textarea').value='模拟半途断开';$('.studio button.primary').click()")
  await wait("by('confirmation').open")
  await act("by('confirm-enter').click()")
  await wait("!$('.compare-column')")
  for(let n=0;n<90;n++){
    if(await js("document.querySelectorAll('.compare-column').length===2"))break
    if(n%10===0)console.log('waiting',await js("[$('.compare-results').innerText,$('.studio-error').innerText]"))
    await sleep(1000)
  }
  await check('other column completes',"$('.compare-results').innerText.includes('Hello')")
  console.log('disconnect',await js("$('.compare-results').innerText"))
  await check('one disconnected column does not affect other',"$('.compare-results').innerText.includes('失败')||!!$('.compare-results .studio-error')")
  await check('partial reply shown once despite native retries',"$('.compare-results').innerText.split('收到部分内容').length===2")
  assert.deepEqual(errors,[])
  await close()
}
