const {app,dialog}=require('electron')
const full=process.argv.includes('--full')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('只允许隔离测试')
process.env.NO_PROXY='127.0.0.1,localhost'
const smoke=require('../desktop/smoke.cjs'),calls=[]
let folder
require('../desktop/picker.cjs')
require.cache[require.resolve('../desktop/picker.cjs')].exports=async(_,kind)=>{
  assert.ok(['folder','project'].includes(kind))
  return folder
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const wait=async s=>{
    for(let i=0;i<500;i++){if(await js(s))return;await new Promise(resolve=>setTimeout(resolve,60))}
    throw Error('超时 '+s)
  }
  try{
    const data=app.getPath('userData')
    assert.match(path.basename(data),/^pi-test-/)
    folder=fs.mkdtempSync(path.join(data,'project-'))
    await wait('ready&&!!model')
    for(const i of [1,2]){
      await js('openChat(null,'+i+',info.root)')
      assert.equal(await js("call('folder')"),folder)
    }
    fs.writeFileSync(path.join(folder,'example.txt'),'one\ntwo\nthree\nfour')
    await js('openChat(null,2,'+JSON.stringify(folder)+')')
    await js(`{
      const block=el('div','answer')
      block.id='link-test'
      article.append(block)
      markdown(block,'[example](example.txt#L2-L3) [example.org](https://example.org) [repeat](https://example.org)')
    }`)
    assert.equal(await js("by('link-test').querySelectorAll('.answer-sources button').length"),1)
    await js("by('link-test').querySelector('a').click()")
    await wait("!!document.querySelector('textarea.file-view')")
    assert.equal(await js("(()=>{const f=document.querySelector('textarea.file-view');return f.value.slice(f.selectionStart,f.selectionEnd)})()"),'two\nthree')
    await js("piWorkspace.openProjectLink('moved/example.txt#L3')")
    await js("by('notice').querySelector('button').click()")
    await wait("!![...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='example.txt')")
    await js("[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='example.txt').click()")
    await wait("[...document.querySelectorAll('textarea.file-view')].some(f=>f.value.slice(f.selectionStart,f.selectionEnd)==='three')")
    await assert.rejects(js("call('projectLink',{id:chat.id,raw:'../escape.md'})"))
    await js("by('link-test').querySelector('a[href^=https]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));void 0")
    await wait("!!document.querySelector('.link-actions:popover-open')")
    await js("[...document.querySelectorAll('.link-actions button')].find(b=>b.textContent==='查看来源').click()")
    await wait("!!document.querySelector('.source-item.source-hit')")
    await js("document.querySelector('.source-item input').click();[...document.querySelectorAll('.ov-page button')].find(b=>b.textContent==='引用到草稿').click()")
    assert.ok(await js("input.value.includes('https://example.org/')"))
    await js(`{
      const tmp=el('div','answer')
      article.append(tmp)
      markdown(tmp,'~~~js\\nconsole.log("ready");process.stdin.pipe(process.stdout)\\n~~~')
      tmp.querySelector('[aria-label="更多代码操作"]').click()
      ;[...document.querySelectorAll('.code-options[open] button')].find(b=>b.textContent==='运行代码').click()
      const d=document.querySelector('.code-dialog[open]'),select=d.querySelector('select')
      select.value='project';select.dispatchEvent(new Event('change'))
      d.querySelector('input[type=checkbox]').click()
      d.querySelector('.primary').click()
    }`)
    await wait("document.querySelector('.code-execution pre')?.textContent.includes('ready')")
    await js("const line=document.querySelector('.code-execution input');line.value='hello-42';line.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))")
    await wait("document.querySelector('.code-execution pre').textContent.includes('hello-42')")
    await js("[...document.querySelectorAll('.code-execution button')].find(b=>b.textContent==='结束输入').click()")
    await wait("document.querySelector('.code-execution').textContent.includes('运行完成')")
    console.log('PASS interactive project standard input, streamed output and EOF')
    console.log('PASS project line range, path guard, link context menu, source deduplication and follow-up')
    app.exit(0)
  }catch(e){console.error(e,await js('document.body.innerText.slice(-500)'));app.exit(1)}
}
require('../desktop/main.cjs')
