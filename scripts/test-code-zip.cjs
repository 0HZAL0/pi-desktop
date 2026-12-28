const {app,dialog}=require('electron'),fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('Requires --smoke')
require('../desktop/smoke.cjs').check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const wait=async check=>{
    for(let i=0;i<150;i++){if(await check())return;await new Promise(r=>setTimeout(r,60))}
    throw Error('Timed out')
  }
  try{
    const dir=app.getPath('userData')
    assert.match(path.basename(dir),/^pi-test-/)
    const file=path.join(dir,'sample.zip')
    dialog.showSaveDialog=async(_,opts)=>{
      assert.equal(opts.defaultPath,'snippets.zip')
      return {filePath:file,canceled:false}
    }
    await wait(()=>js('ready&&!!model'))
    const content=['```javascript','let a=1','```','','```python','print("示例")','```','','```text','skip','```'].join('\n')
    await js("render("+JSON.stringify([{role:'user',content:'代码'},{role:'assistant',content}])+");void 0")
    await js("document.querySelector('[aria-label=更多代码操作]').click()")
    await js("Array.from(document.querySelectorAll('.code-options button')).find(b=>b.textContent==='批量下载 ZIP').click()")
    await js("document.querySelectorAll('.pref-transfer input[type=checkbox]')[2].click();Array.from(document.querySelectorAll('.pref-transfer button')).find(b=>b.textContent==='下载所选').click()")
    await wait(()=>fs.existsSync(file)&&fs.statSync(file).size>0)
    const data=require('fflate').unzipSync(fs.readFileSync(file))
    assert.deepEqual(Object.keys(data),['snippet-1.js','snippet-2.py'])
    assert.deepEqual(Object.values(data).map(v=>Buffer.from(v).toString().trimEnd()),['let a=1','print("示例")'])
    console.log('PASS code ZIP selection, order, extensions and UTF-8')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
