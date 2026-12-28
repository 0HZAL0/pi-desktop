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
    for(const mode of [0,1]){
      await js('openChat(null,'+mode+',info.root)')
      await js(`{
        const tmp=el('div','answer')
        article.append(tmp)
        markdown(tmp,'~~~js\\nconsole.log(21*2)\\n~~~')
        tmp.querySelector('[aria-label="更多代码操作"]').click()
      }`)
      const run="[...document.querySelectorAll('.code-options[open] button')].find(b=>b.textContent==='运行代码')"
      assert.equal(await js('!!'+run),mode===0)
      if(mode){
        await js("document.querySelector('.code-options').close()")
        await assert.rejects(js("call('runCode',{id:chat.id,target:'isolated',token:'x',source:'42',language:'js'})"))
        continue
      }
      await js(run+'.click()')
      await js("document.querySelector('.code-dialog[open] .primary').click()")
      await wait("!!document.querySelector('.code-execution pre')")
      assert.equal(await js("document.querySelector('.code-execution pre').textContent.trim()"),'42')
    }
    await js('openChat(null,0,info.root)')
    const previews=[
      [[{x:42}],'.run-grid td'],
      [[1,4,3],'.run-plot'],
      [{file:'../data.csv',text:'a,b'},'.run-file pre'],
      [{image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='},'.image-thumb']
    ]
    for(const [data,selector] of previews){
      const source='~~~js\nconsole.log('+JSON.stringify(data)+')\n~~~'
      await js(`{
        const tmp=el('div','answer')
        article.append(tmp)
        markdown(tmp,${JSON.stringify(source)})
        tmp.querySelector('[aria-label="更多代码操作"]').click()
        ;[...document.querySelectorAll('.code-options[open] button')].find(b=>b.textContent==='运行代码').click()
        document.querySelector('.code-dialog[open] .primary').click()
      }`)
      await wait("!!document.querySelector('.local-page "+selector+"')")
    }
    console.log('PASS table, chart, text file and image result previews')
    console.log('PASS code execution, result and read-only restriction')
    app.exit(0)
  }catch(e){console.error(e,await js('document.body.innerText.slice(-650)'));app.exit(1)}
}
require('../desktop/main.cjs')
