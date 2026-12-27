const {app}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('仅限隔离测试')
require('../desktop/smoke.cjs').check=async win=>{
 const js=s=>win.webContents.executeJavaScript(s)
 async function wait(s){
  for(let i=0;i<200;i++){if(await js(s))return;await new Promise(r=>setTimeout(r,60))}
  throw Error('等待超时 '+s+' '+await js("by('list').textContent.slice(0,100)+' '+by('notice').textContent"))
 }
 try{
  win.setContentSize(1350,860)
  await wait("ready&&!!model")
  await js("openChat(null,0,info.root)")
  for(const text of ['请检查松岭路线的海拔变化','请把松岭路线的起点标在地图上']){
    await js("input.value="+JSON.stringify(text)+";submit();void 0")
    await wait("!!chat.title&&!busy&&!submitting")
  }
  await js("window.originId=chat.id;openChat(null,1,info.root)")
  await wait("ready&&chat.mode===1")
  await js("input.value='查阅草稿';input.dispatchEvent(new Event('input'));searchChats();by('filter').value='松岭路线';by('filter').oninput()")
  await wait("by('list').textContent==='暂无结果'")
  await js("window.selector=by('finder-tools').querySelector('select');selector.value='-1';selector.onchange()")
  await wait("!!document.querySelector('.finder-match mark')")
  assert.equal(await js("by('list').querySelectorAll('.row').length"),1)
  await js("by('list').querySelector('button').click();document.querySelector('[aria-label=下一条匹配]').click()")
  await wait("document.querySelector('.finder-match')?.textContent.includes('海拔变化')")
  assert.deepEqual(await js("[chat.mode,input.value,modal.open]"),[1,'查阅草稿',true])
  await new Promise(r=>setTimeout(r,450))
  if(process.env.PI_REVIEW_DIR)fs.writeFileSync(path.join(process.env.PI_REVIEW_DIR,'finder.png'),(await win.webContents.capturePage()).resize({width:1100}).toPNG())
  await js("by('filter').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))")
  await wait("!modal.open&&chat.id===originId&&ready&&CSS.highlights.has('search-hit')")
  await js("searchChats()")
  await wait("document.querySelector('.finder-match')?.textContent.includes('海拔变化')")
  assert.equal(await js("by('filter').value"),'松岭路线')
  await js("by('filter').value='起点标在';window.roleChoice=document.querySelector('[aria-label=发送者]');roleChoice.value='assistant';roleChoice.onchange()")
  await wait("by('list').textContent==='暂无结果'")
  await js("by('filter').value='松岭路线';by('filter').oninput()")
  await wait("!!document.querySelector('.finder-heading button')&&!document.querySelector('.search-snippet')")
  await js("document.querySelector('.finder-heading button').click()")
  await wait("!modal.open&&chat.id===originId&&!CSS.highlights.has('search-hit')")
  console.log('PASS cross-mode search, grouped hits, draft preserved, exact jump, return and sender filter')
  app.exit(0)
 }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
