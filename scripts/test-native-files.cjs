// Only the OS user choice is replaced. Exercise the renderer, IPC and main-process validation.
const {app,dialog}=require('electron')
const assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs')
if(!process.argv.includes('--smoke'))throw Error('需要隔离测试环境')
const smoke=require('../desktop/smoke.cjs')
smoke.check=async win=>{
  const pick=require('../desktop/picker.cjs'),js=s=>win.webContents.executeJavaScript(s)
  try{
    const start=app.getPath('userData')
    assert.match(path.basename(start),/^pi-test-/)
    const opts={start,attachmentLimit:()=>({bytes:64,mb:1})}
    const fixture=(name,body='sample')=>{
      const file=path.join(start,name)
      fs.writeFileSync(file,body,{flag:'wx'})
      return file
    }
    for(const [key,name] of Object.entries({mcp:'服务.json',skill:'SKILL.md',assistant:'助手.json',pichat:'test.pichat',piconfig:'test.piconfig'})){
      const file=fixture(name)
      dialog.showOpenDialog=async(parent,config)=>{
        assert.equal(parent,win)
        assert.deepEqual(config.properties,['openFile'])
        assert.ok(config.filters[0].extensions.includes(path.extname(name).slice(1)))
        return {filePaths:[file]}
      }
      const result=await pick(win,key,opts)
      if(Array.isArray(result))assert.equal(result[0].bytes.toString(),'sample')
      else assert.equal(result,file)
    }
    const first=fixture('测试.md'),second=fixture('二.txt')
    dialog.showOpenDialog=async(_,config)=>{
      assert.ok(config.properties.includes('multiSelections'))
      return {filePaths:[first,second]}
    }
    assert.deepEqual((await pick(win,'knowledge',opts)).map(r=>r.path),[first,second])
    await assert.rejects(pick(win,'knowledge',{start,attachmentLimit:()=>({bytes:10,mb:1})}),/大小/)
    dialog.showOpenDialog=async()=>({filePaths:[first]})
    await assert.rejects(pick(win,'pichat',opts),/类型/)
    dialog.showOpenDialog=async()=>({canceled:true,filePaths:[first]})
    assert.equal(await pick(win,'folder',opts),null)
    dialog.showOpenDialog=async()=>({filePaths:[fixture('invalid.wav')]})
    await assert.rejects(pick(win,'sound',opts),/无法播放/)
    console.log('PASS native file types, knowledge multi-select and size checks, cancel and invalid audio')
    for(let i=0;i<200;i++){
      if(await js("typeof ready!=='undefined'&&ready"))break
      await new Promise(r=>setTimeout(r,50))
    }
    const program=fixture('本机测试.exe','not executable')
    dialog.showOpenDialog=async(owner,options)=>{
      assert.equal(owner,win)
      assert.deepEqual(options.filters[0].extensions,['exe'])
      return {filePaths:[program]}
    }
    await js("studio.open('mcp');void 0")
    const findProgram="[...document.querySelectorAll('.studio button')].find(b=>b.textContent==='选择程序')"
    for(let i=0;i<150&&!await js('!!'+findProgram);i++)await new Promise(r=>setTimeout(r,50))
    await js(findProgram+'.click()')
    const chosen="document.querySelector('.studio [aria-label*=本地程序]')?.value"
    for(let i=0;i<100&&await js(chosen)!==program;i++)await new Promise(r=>setTimeout(r,50))
    assert.equal(await js(chosen),program)
    assert.equal(await js("call('resources',{id:chat.id,key:'mcp',op:'get'}).then(s=>s.mcp.length)"),0)
    await js("document.querySelector('.studio').close()")
    console.log('PASS choose local MCP program without installation or launch')
    const saved=[]
    dialog.showSaveDialog=async(owner,options)=>{
      assert.equal(owner,win)
      assert.ok(options.properties.includes('showOverwriteConfirmation'))
      const target=path.join(start,'用户选择 '+path.basename(options.defaultPath))
      saved.push(target)
      return {filePath:target}
    }
    await js("call('exportText',{kind:'compare',text:'对比结果'})")
    await js("call('exportText',{kind:'skill',text:'技能说明'})")
    await js("call('exportUsage',0)")
    await js("call('exportAssistant',{name:'导出测试',text:'示例'})")
    assert.equal(saved.length,4)
    assert.equal(fs.readFileSync(saved[0],'utf8'),'对比结果')
    assert.equal(fs.readFileSync(saved[1],'utf8'),'技能说明')
    assert.ok(fs.statSync(saved[2]).size)
    assert.equal(JSON.parse(fs.readFileSync(saved[3],'utf8')).name,'导出测试')
    await js("call('exportContent',[{language:'text',text:'片段'}])")
    await js("call('exportTable',{format:'json',rows:[['标题'],['内容']]})")
    assert.equal(fs.readFileSync(saved[4],'utf8'),'片段')
    assert.deepEqual(JSON.parse(fs.readFileSync(saved[5],'utf8')),[['标题'],['内容']])
    const src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
    const image="call('exportImages',"+JSON.stringify({op:'save',items:[{name:'新图片',src}]})+")"
    await js(image)
    const bytes=fs.readFileSync(saved[6])
    assert.equal(bytes.toString('base64'),src.split(',')[1])
    await assert.rejects(js(image),/文件已存在/)
    assert.deepEqual(fs.readFileSync(saved[6]),bytes)
    console.log('PASS content, table and create-only image export')
    dialog.showSaveDialog=async()=>({filePath:first,canceled:true})
    await js("call('exportText',{kind:'skill',text:'不要写入'})")
    assert.equal(fs.readFileSync(first,'utf8'),'sample')
    dialog.showSaveDialog=async()=>({filePath:second})
    await assert.rejects(pick(win,'save',{start,name:'SKILL.md'}),/扩展名/)
    console.log('PASS system save targets, cancel without write, format enforcement and custom filenames')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
