const {app}=require('electron')
const assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('只使用临时配置')
const smoke=require('../desktop/smoke.cjs')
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
    await js("studio.open('tasks')")
    await wait("!!document.querySelector('.studio [data-page=tasks] button')")
    const click=text=>js("[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='"+text+"').click()")
    await click('描述任务')
    await js("document.querySelector('.large-draft textarea').value='先收集数据，然后整理结果，最后总结'")
    await click('生成可编辑草稿')
    await wait("document.querySelectorAll('.studio-step').length===3")
    await js("document.querySelector('.workflow-graph').closest('details').open=true")
    await wait("document.querySelectorAll('.workflow-graph button').length===3")
    assert.equal(await js("document.querySelector('.studio-step textarea').value"),'先收集数据')
    assert.equal(await js("(async()=> (await call('workflows',{op:'list'})).tasks.length)()"),0)
    console.log('PASS local workflow draft, graph and no automatic save')
    app.exit(0)
  }catch(e){console.error(e,await js('document.body.innerText.slice(-550)'));app.exit(1)}
}
require('../desktop/main.cjs')
