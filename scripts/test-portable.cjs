const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {execFile,spawn}=require('node:child_process')
const {setTimeout:delay}=require('node:timers/promises')
const pkg=require('../package.json')
const out=path.resolve(__dirname,'../dist/portable',process.argv.includes('--candidate')?'candidate-'+pkg.version:pkg.version)
const zip=path.join(out,'Pi-Desktop-Portable-x64.zip')

// Node 22 on Chinese Windows can mis-encode non-ASCII paths in fs.cpSync.
function copyData(from,to){
  fs.mkdirSync(to)
  for(const entry of fs.readdirSync(from,{withFileTypes:true})){
    const source=path.join(from,entry.name),target=path.join(to,entry.name)
    if(entry.isDirectory())copyData(source,target)
    else{
      assert.ok(entry.isFile())
      fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL)
    }
  }
}
// A real wheel with a console entry point. Only the first programming run
// receives it. The second drive must import and execute the installed copy.
function fixtureWheel(project){
  const {zipSync,strToU8}=require('fflate')
  const meta='pi_usb_fixture-1.0.dist-info/'
  const files={
    'pi_usb_fixture.py':strToU8('def main():\n    print("USB-PYTHON-OK")\n'),
    [meta+'WHEEL']:strToU8('Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n'),
    [meta+'METADATA']:strToU8('Metadata-Version: 2.1\nName: pi-usb-fixture\nVersion: 1.0\n'),
    [meta+'entry_points.txt']:strToU8('[console_scripts]\nusb-python-check = pi_usb_fixture:main\n')
  }
  files[meta+'RECORD']=strToU8([...Object.keys(files),meta+'RECORD'].map(f=>f+',,\n').join(''))
  fs.writeFileSync(path.join(project,'pi_usb_fixture-1.0-py3-none-any.whl'),zipSync(files))
  fs.writeFileSync(path.join(project,'本地模块.py'),'label = "中文脚本通过"\n')
  fs.writeFileSync(path.join(project,'运行 测试.py'),[
    'import json, pathlib, sys, os, site, pi_usb_fixture, 本地模块',
    'assert sys.version_info[:3] == (3, 13, 17)',
    'assert 本地模块.label == "中文脚本通过"',
    'assert not os.environ.get("PYTHONPATH")',
    'pathlib.Path("python-paths.json").write_text(json.dumps([sys.executable,pi_usb_fixture.__file__,site.getusersitepackages(),os.environ["PIP_CACHE_DIR"]]),encoding="utf-8")',
    'pi_usb_fixture.main()'
  ].join('\n'))
}

async function exercise(){
  const dir=fs.mkdtempSync(path.join(out,'..','qa-'))
  console.log('Testing isolated ZIP in',dir)
  const seven=await require('app-builder-lib/out/toolsets/7zip').getPath7za()
  const tmp=require('node:os').tmpdir()
  const other=process.argv.includes('--cross-drive')?fs.mkdtempSync(path.join(tmp,'pi-usb-qa-')):null
  if(other)assert.notEqual(path.parse(dir).root,path.parse(other).root)
  const first=path.join(dir,'Pi-Desktop-Portable'),next=path.join(other||dir,'便携 测试')
  await Promise.all([dir,other].filter(Boolean).map(async cwd=>{
    console.log('Extracting to',cwd)
    await require('node:util').promisify(execFile)(seven,['x',zip],{cwd,windowsHide:true})
    const extracted=path.join(cwd,'Pi-Desktop-Portable')
    assert.deepEqual(fs.readdirSync(extracted).sort(),['App','一键安全弹出U盘.exe','使用说明.txt'])
    const helper=fs.readFileSync(path.join(extracted,'App/PiEject.exe'))
    assert.equal(helper.readUInt16LE(helper.readUInt32LE(60)+4),0x8664)
    assert.deepEqual(helper,fs.readFileSync(path.join(extracted,'一键安全弹出U盘.exe')))
    const base=path.join(extracted,'App/resources/app')
    const json=require(path.join(base,'package.json'))
    assert.equal(json.portable,true)
    assert.equal(json.version,pkg.version)
    assert.equal(json.main,'desktop/portable/entry.cjs')
    assert.ok(!fs.existsSync(path.join(base,'pi.cmd')))
    for(const name of ['main.cjs','workflows.cjs','portable/eject.cjs','portable/entry.cjs','portable/paths.cjs','portable/vault.cjs','portable/unlock.js','portable/git.cjs','portable/python.cjs','workbench.cjs','ui.js']){
      assert.ok(fs.readFileSync(path.join(base,'desktop',name)).equals(fs.readFileSync(path.join(__dirname,'../desktop',name))),name)
    }
    for(const file of ['bin/bash.exe','cmd/git.exe','usr/bin/msys-2.0.dll','LICENSE.txt']){
      assert.ok(fs.existsSync(path.join(extracted,'App/Git',file)),file)
    }
    for(const file of ['python.exe','python3.exe','python313.dll','pip.exe','pip3.exe','LICENSE.txt']){
      assert.ok(fs.existsSync(path.join(extracted,'App/Python',file)),file)
    }
    // Instrument only this disposable extracted copy. No test hooks in the shipped app.
    const entry=path.join(base,json.main)
    fs.writeFileSync(entry,'require('+JSON.stringify(__filename)+').drive()\n'+fs.readFileSync(entry,'utf8'))
    if(cwd===other)fs.renameSync(extracted,next)
  }))
  const calls=[]
  let programming=0
  const server=require('node:http').createServer((req,res)=>{
    let body=''
    req.on('data',chunk=>body+=chunk)
    req.on('end',()=>{
      if(req.headers.authorization!=='Bearer portable-fixture-token'){res.writeHead(403);res.end();return}
      const request=JSON.parse(body)
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      const line=(delta,finish_reason=null)=>'data: '+JSON.stringify({model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n'
      const last=request.messages.at(-1)
      if(last.role==='user'&&JSON.stringify(last.content).includes('fixture-run-bash')){
        if(!request.tools?.some(t=>t.function.name==='bash'))return res.end()
        programming++
        const command=[
          'set -eu','cygpath -aw "$BASH" > bash-path.txt','cygpath -aw "$(command -v git)" > git-path.txt',
          'git init -q','printf "usb\\n" | sed s/usb/ready/ > fixture.txt','git add fixture.txt',
          'printf "changed\\n" >> fixture.txt','git status --short','git --version',
          'pip3 --version','python3 -m pip --version',
          programming===1?'pip install --no-index --no-deps ./pi_usb_fixture-1.0-py3-none-any.whl':'test ! -e pi_usb_fixture-1.0-py3-none-any.whl',
          'python "运行 测试.py"','python -m pip check','usb-python-check | grep USB-PYTHON-OK','echo ALL-TOOLS-OK'
        ].join('\n')
        const tool={index:0,type:'function',id:'usb_'+Date.now(),function:{name:'bash',arguments:JSON.stringify({command})}}
        return res.end(line({role:'assistant',tool_calls:[tool]})+line({},'tool_calls')+'data: [DONE]\n\n')
      }
      if(last.role==='tool'){
        const ok=['git version 2.56.1.windows.2','pip 26.2.2','ALL-TOOLS-OK'].every(text=>JSON.stringify(last.content).includes(text))
        if(!ok)console.error('Tool failure',last.content)
        return res.end(line({role:'assistant',content:ok?'GIT-BASH-PASS':'GIT-BASH-FAIL'})+line({},'stop')+'data: [DONE]\n\n')
      }
      calls.push(body)
      res.end(line({role:'assistant',content:'USB-OK-'+calls.length})+line({},'stop')+'data: [DONE]\n\n')
    })
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  try{
    for(const [i,folder] of [first,next,first].entries()){
      if(i&&other){
        for(const name of ['Data','Workspace']){
          const source=path.join(i===1?first:next,name)
          copyData(source,path.join(folder,name))
          if(name==='Data')assert.deepEqual(fs.readFileSync(path.join(source,'portable.key')),fs.readFileSync(path.join(folder,name,'portable.key')))
          fs.renameSync(source,source+'.previous')
        }
      }else if(i)fs.renameSync(i===1?first:next,folder)
      console.log('Launching',folder)
      const report=path.join(dir,'run-'+i+'.txt')
      // Only Windows system tools are available to the launched copy.
      const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
        !/^(path|programfiles(\(x86\))?|programw6432|git_.*|bash_env|shell)$/i.test(key)))
      env.PATH=[path.join(env.SystemRoot||process.env.SystemRoot,'System32'),process.env.SystemRoot].join(';')
      env.ProgramFiles=env['ProgramFiles(x86)']=env.ProgramW6432=path.join(dir,'empty-programs')
      env.PYTHONHOME=env.PYTHONPATH=env.PYTHONUSERBASE=env.PIP_TARGET=env.PIP_CACHE_DIR=path.join(dir,'host-python')
      const child=spawn(path.join(folder,'App/Pi Desktop.exe'),[],{windowsHide:true,cwd:dir,stdio:'inherit',
        env:{...env,PI_QA_REPORT:report,PI_QA_PORT:String(server.address().port),PI_QA_RUN:String(i),
          PI_CODING_AGENT_DIR:path.join(dir,'host-agent'),OPENAI_API_KEY:'unused-host-test-key'}})
      const stop=setTimeout(()=>child.kill(),75000)
      const code=await new Promise((resolve,reject)=>child.once('error',reject).once('exit',resolve))
      clearTimeout(stop)
      const result=fs.existsSync(report)?fs.readFileSync(report,'utf8'):'No report'
      console.log(result)
      assert.equal(code,0)
      assert.match(result,/PASS/)
      assert.equal(calls.length,i+1)
      assert.ok(calls[i].includes('test-turn-0'))
      if(i)assert.ok(calls[i].includes('USB-OK-'+i))
      const profile=path.join(folder,'Data/profile')
      const library=JSON.parse(fs.readFileSync(path.join(profile,'library.json')))
      assert.equal(library.chats.filter(c=>!c.mode).length,1)
      const project=path.join(folder,'Workspace','测试 项目')
      const config=JSON.parse(fs.readFileSync(path.join(folder,'Data/agent/settings.json')))
      assert.equal(config.shellPath,path.join(folder,'App/Git/bin/bash.exe'))
      for(const [mode,group] of library.projectsByMode.entries())
        assert.deepEqual(group.folders,[path.join(folder,'Workspace'),...(i&&mode===2?[project]:[])])
      if(!i){
        fs.mkdirSync(project)
        fixtureWheel(project)
        library.projectsByMode[2].folders.push(project)
        fs.writeFileSync(path.join(profile,'library.json'),JSON.stringify(library))
      }else{
        assert.match(result,/PASS Bash/)
        assert.match(result,/PASS Python/)
        const site=path.join(folder,'Data/python/Python313/site-packages')
        assert.deepEqual(JSON.parse(fs.readFileSync(path.join(project,'python-paths.json'))),[
          path.join(folder,'App/Python/python.exe'),path.join(site,'pi_usb_fixture.py'),site,path.join(folder,'Data/python/cache')])
        assert.ok(!fs.existsSync(path.join(dir,'host-python')))
        if(i===1)fs.unlinkSync(path.join(project,'pi_usb_fixture-1.0-py3-none-any.whl'))
        assert.equal(fs.readFileSync(path.join(project,'bash-path.txt'),'utf8').trim(),path.join(folder,'App/Git/usr/bin/bash.exe'))
        assert.equal(fs.readFileSync(path.join(project,'git-path.txt'),'utf8').trim(),path.join(folder,'App/Git/ucrt64/bin/git.exe'))
      }
      assert.ok(!fs.existsSync(path.join(profile,'before-chat-assistants.json')))
      assert.ok(!fs.readFileSync(path.join(profile,'providers.json'),'utf8').includes('portable-fixture-token'))
      assert.ok(!fs.existsSync(path.join(dir,'host-agent')))
    }
  }finally{
    server.close()
    if(other&&path.dirname(other)===tmp&&/^pi-usb-qa-[a-zA-Z0-9]{6}$/.test(path.basename(other)))
      fs.rmSync(other,{recursive:true,force:true,maxRetries:5})
  }
}
exports.drive=function(){
  const {app,dialog,net}=require('electron')
  const run=Number(process.env.PI_QA_RUN),report=process.env.PI_QA_REPORT
  const passwords=['00071','fixture-new','001234']
  const log=value=>fs.appendFileSync(report,String(value)+'\n')
  const fail=error=>{log(error.stack||error);app.exit(1)}
  dialog.showErrorBox=(title,message)=>fail(Error(title+' '+message))
  net.fetch=async()=>Response.json({tag_name:'v'+pkg.version})
  process.on('uncaughtException',fail)
  process.on('unhandledRejection',fail)
  app.on('browser-window-created',(_,win)=>{
    win.show=()=>{}
    win.webContents.once('did-finish-load',async()=>{
      const js=src=>win.webContents.executeJavaScript(src)
      const wait=async condition=>{
        for(let i=0;i<350;i++){
          if(await js(condition))return
          await delay(120)
        }
        throw Error(condition+' '+await js('document.body.innerText.slice(-600)'))
      }
      const url=win.webContents.getURL()
      const root=path.dirname(path.dirname(process.execPath))
      assert.equal(app.getPath('userData'),path.join(root,'Data/profile'))
      assert.equal(app.getPath('sessionData'),path.join(root,'Data/runtime/sessionData'))
      assert.equal(process.env.PI_CODING_AGENT_DIR,path.join(root,'Data/agent'))
      if(url.includes('unlock.html')){
        assert.equal(await js("document.body.scrollHeight<=innerHeight"),true)
        log('Gate '+run)
        if(run){
          await js("password.value='001235';submit.click()")
          await wait("out.textContent.includes('不正确')")
        }else{
          assert.ok(await js("document.querySelector('p').textContent.includes('4～6 位数字')"))
          await js("password.value=repeat.value='12ab';submit.click()")
          await wait("out.textContent.includes('4～6 位数字')")
        }
        await js("password.value=repeat.value='"+passwords[run]+"';submit.click()")
        return
      }
      await wait('ready&&!opening')
      log('Main ready '+run)
      assert.equal(await js('info.portable'),true)
      assert.equal(await js('info.root'),path.join(root,'Workspace'))
      assert.equal(await js('updateState.installed'),false)
      await assert.rejects(js("call('login')"))
      await assert.rejects(js("call('saveProvider',{showPi:true})"))
      await js("settings('account');[...by('list').querySelectorAll('button.jump')].find(b=>b.textContent.includes('U 盘便携版')).click()")
      await wait("by('heading').textContent==='U 盘便携版'")
      if(run+1<passwords.length){
        await js("[...by('list').querySelectorAll('button')].find(b=>b.textContent.includes('修改便携密码')).click()")
        await js("[...by('list').querySelectorAll('input')].forEach((f,i)=>f.value=i?'"+passwords[run+1]+"':'"+passwords[run]+"');[...by('list').querySelectorAll('button')].find(b=>b.textContent.includes('保存新密码')).click()")
        await wait("by('list').textContent.includes('密码已更新')")
      }
      await js('modal.close()')
      if(!run){
        const item={protocol:'gpt',api:'chat',name:'USB',url:'http://127.0.0.1:'+process.env.PI_QA_PORT,key:'portable-fixture-token',models:['fixture']}
        await js("call('saveProvider',"+JSON.stringify(item)+")")
        await wait("ready&&model?.id==='fixture'")
      }else{
        await js("openChat(info.library.chats[0].id)")
        await wait("ready&&model?.id==='fixture'&&article.textContent.includes('USB-OK-1')")
      }
      await js("input.value='test-turn-"+run+"';submit()")
      await wait("!busy&&article.textContent.includes('USB-OK-"+(run+1)+"')")
      log('PASS chat '+run)
      if(run){
        await js("openChat(null,2,info.root+'\\\\测试 项目')")
        await wait("ready&&chat.mode===2&&model?.id==='fixture'")
        await js("input.value='fixture-run-bash';submit()")
        await wait("!!document.querySelector('.approval .primary')")
        await js("document.querySelector('.approval .primary').click()")
        await wait("!busy&&article.textContent.includes('GIT-BASH-PASS')")
        for(const [op,match] of [['status','fixture.txt'],['staged','+ready'],['diff','+changed']]){
          const result=await js("call('workbench',{id:chat.id,op:'"+op+"'})")
          assert.ok(result.ok&&result.output.includes(match),result.output)
        }
        const shell=await js("call('workbench',{id:chat.id,op:'shell',command:'git --version'})")
        assert.ok(shell.ok&&shell.output.includes('git version 2.56.1.windows.2'),shell.output)
        const py=await js("call('workbench',{id:chat.id,op:'shell',command:'python -V; pip --version; usb-python-check'})")
        assert.ok(py.ok&&['Python 3.13.17','pip 26.2.2','USB-PYTHON-OK'].every(s=>py.output.includes(s)),py.output)
        log('PASS Python, pip, relocated dependency and CLI '+run)
        const memory=await js("call('memory',{id:chat.id,op:'get'})")
        if(run===1){
          const scope=Object.keys(memory.choices).at(-1)
          await js("call('memory',{id:chat.id,op:'add',scope:"+JSON.stringify(scope)+",title:'device test',body:'portable-project-note'})")
        }else assert.ok(memory.items.some(t=>t.body==='portable-project-note'))
        const switchPython=async isolated=>{
          await js("call('pythonScope',{id:chat.id,isolated:"+isolated+"})")
          await wait("ready&&!opening&&chat.mode===2&&model?.id==='fixture'")
        }
        await switchPython(true)
        const isolated=await js("call('workbench',{id:chat.id,op:'shell',command:'python -m site --user-base'})")
        assert.ok(isolated.ok&&/python-[0-9a-f-]{36}/.test(isolated.output),isolated.output)
        await switchPython(false)
        log('PASS project memory and isolated Python '+run)
        log('PASS Bash, Git init/add/status, workbench staged/diff and PowerShell '+run)
        await js("openChat(null,0,info.root)")
        await wait("ready&&chat.mode===0")
      }
      await js("call('portableExit')")
    })
  })
}
if(require.main===module)exercise().catch(e=>{console.error(e);process.exitCode=1})
