const {app}=require('electron')
const assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('只使用临时配置')
const smoke=require('../desktop/smoke.cjs'),wire=[]
let fail=false
smoke.onRequest=(req,res)=>{
  wire.push(req)
  if(!fail)return
  fail=false
  res.writeHead(400,{'content-type':'application/json'})
  res.end(JSON.stringify({error:{message:'服务暂时不可用'}}))
  return true
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const wait=async s=>{
    for(let i=0;i<300;i++){
      if(await js(s))return
      await new Promise(r=>setTimeout(r,50))
    }
    throw Error(s)
  }
  try{
    await wait('ready&&!!model')
    for(const strategy of ['manual','read','smart']){
      await js('openChat(null,0,info.root)')
      await js("preferencesUI.save(0,{continuation:'"+strategy+"'})")
      fail=true
      const start=wire.length
      await js("input.value='临时服务失败测试';submit();void 0")
      await wait("!busy&&!submitting&&!!chat.title")
      for(let i=0;strategy!=='manual'&&i<100&&wire.length<start+2;i++)await new Promise(r=>setTimeout(r,50))
      await wait('!busy&&!submitting')
      assert.equal(wire.length-start,strategy==='manual'?1:2)
      if(strategy!=='manual')assert.match(JSON.stringify(wire.at(-1).messages),/从上次中断/)
      if(strategy==='read')assert.ok(!wire.at(-1).tools?.some(t=>['browser_use','computer_use','desktop_resource','bash','write'].includes(t.function.name)))
      console.log('PASS continuation',strategy)
    }
    await js("settings();by('pref-tabs').selectOption('chat');by('prefrail').querySelectorAll('button')[4].click()")
    await wait("by('list').textContent.includes('中断后续接')")
    await js("modal.close();studio.open('extensions')")
    await wait("!!document.querySelector('.studio [data-page=extensions] .settings-details')")
    console.log('PASS extension scope controls')
    app.exit(0)
  }catch(e){console.error(e,wire.length,await js('by("notice").innerText'));app.exit(1)}
}
require('../desktop/main.cjs')
