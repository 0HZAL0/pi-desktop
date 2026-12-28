// Isolate the project and restrict the provider tool list to CU in both modes.
// No fabricated tool calls. Only approve actions against our own disposable WinForms process.
const {app,dialog,BrowserWindow}=require('electron')
const {spawn}=require('node:child_process')
const {setTimeout:wait}=require('node:timers/promises')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {CUSTOM_LLM_ENDPOINT:url,CUSTOM_LLM_API_KEY:key}=process.env
if(!url||!key||!['--smoke','--live','--scratch'].every(f=>process.argv.includes(f)))throw Error('Requires --smoke --live --scratch and configured provider')
delete process.env.CUSTOM_LLM_API_KEY
const defaults=['gpt-6.2-sol','deepseek-v4.1-flash-1214','gemini-4-helium']
const only=process.argv.find(arg=>arg.startsWith('--model='))?.slice(8)
const models=only==='deepseek-v4.1-flash'?[only]:defaults
const mode=process.argv.includes('--coding')?2:0
let project
const solitaire=process.argv.includes('--solitaire-menu')
if(solitaire&&only!=='deepseek-v4.1-flash')throw Error('Explicit text model required')
const third=process.argv.includes('--third-party')
const visual=third&&!process.argv.includes('--text-only')||process.argv.includes('--visual')
const cross=process.argv.includes('--cross')
const office=third||solitaire||visual||cross||process.argv.includes('--editors')
if(office&&!process.argv.includes('--full'))throw Error('Editor benchmark requires --full')
let editors,failed=false
if(only&&!models.includes(only))throw Error('Unknown test model')
const smoke=require('../desktop/smoke.cjs'),setup=smoke.setup
const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519')
const feed=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cu-live-feed-'))
const source=require.resolve('../desktop/plugin-source.cjs')
require(source)
require.cache[source].exports=()=>({local:feed,keys:[publicKey],label:'本机开发目录'})
const built=require('./pack-cu.cjs').build(feed,'0.1.4',buf=>crypto.sign(null,buf,privateKey))
const log=path.resolve('dist','cu-chat-'+crypto.randomUUID()+'.jsonl')
console.log(log)
smoke.setup=async dir=>{
  await setup(dir)
  if(mode===2){project=path.join(dir,'cu-project');fs.mkdirSync(project)}
  const file=path.join(dir,'models.json'),config=JSON.parse(fs.readFileSync(file))
  config.providers.fixture.models.push(...models.map(id=>({id,name:id,input:visual?['text','image']:['text'],contextWindow:65536,maxTokens:4096})))
  fs.writeFileSync(file,JSON.stringify(config))
  fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({retry:{enabled:false}}))
}
let row,child,record='',target,frames
const pools=require('../desktop/runs.cjs'),create=pools.createPool
let pool
pools.createPool=(...args)=>{
  if(mode===2&&project){
    const p=args[1].library.projectsByMode[2]
    if(!p.folders.includes(project))p.folders.push(project)
    p.projectMeta[project]={title:'CU 测试项目'}
  }
  return pool=create(...args)
}
smoke.onRequest=async(body,res)=>{
  const current=row
  try{
    if(body.tools)body.tools=body.tools.filter(t=>t.function.name==='computer_use')
    if(!current||current.model!==body.model||++current.requests>(solitaire?18:cross||third?16:9)||body.tools?.some(t=>t.function.name!=='computer_use'))throw Error('unexpected request')
    if(cross||third&&!visual)console.log('REQUEST',current.model,current.requests)
    current.exposed=body.tools?.some(t=>t.function.name==='computer_use')||false
    if(!current.exposed)throw Error('tool missing')
    if(visual){
      const last=body.messages.at(-1)
      if(last?.role==='tool'&&typeof last.content==='string'){
        let result
        try{result=JSON.parse(last.content)}catch{}
        if(result?.error||result?.stoppedAt)console.log('TOOL',String(result.error||result.reason).replaceAll(key,'[redacted]').slice(0,140))
      }
      // History compaction keeps only two recent base frames in a request.
      // Verify distinct images actually delivered across the whole turn.
      for(const m of body.messages)if(Array.isArray(m.content)){
        for(const part of m.content)if(part.type==='image_url'&&part.image_url?.url?.startsWith('data:image/png;base64,'))
          frames.add(crypto.createHash('sha256').update(part.image_url.url).digest('hex'))
      }
      const images=current.images=frames.size
      console.log('REQUEST',current.model,current.turn,current.requests,images)
    }
    if(process.argv.includes('--interrupt')&&current.turn===2&&!current.injected&&record.includes('Applied 蓝天 426')){
      current.injected=true
      current.beforeRetry=crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex')
      res.writeHead(504,{'Content-Type':'application/json'})
      res.end(JSON.stringify({error:{message:'Injected gateway timeout after click'}}))
      return
    }
    if(current.injected&&current.samePayload==null)
      current.samePayload=current.beforeRetry===crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex')
    const controller=new AbortController()
    res.on('close',()=>{if(!res.writableEnded)controller.abort()})
    const response=await fetch(url+'/chat/completions',{method:'POST',headers:require('../desktop/provider-headers.cjs').applySessionHeaders({'Content-Type':'application/json',Authorization:'Bearer '+key},{baseUrl:url},current.session),
      body:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(150000)])})
    current.status.push(response.status)
    current.ids.push(response.headers.get('x-oneapi-request-id')||response.headers.get('x-request-id')||null)
    if(!response.ok)throw Error('HTTP '+response.status)
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    let tail=''
    for await(const chunk of response.body){
      res.write(chunk)
      tail=(tail+Buffer.from(chunk).toString()).slice(-200)
      if(/(?:^|\n)data: *\[DONE\]\s*$/.test(tail))break
    }
    res.end()
  }catch(e){
    if(res.destroyed)return
    if(current)current.failure=e.message.replaceAll(key,'[redacted]')
    if(!res.headersSent)res.writeHead(502,{'Content-Type':'application/json'})
    res.end(JSON.stringify({error:{message:'Live request failed'}}))
  }
}
dialog.showMessageBox=async(_win,opts)=>{
  if(opts.title==='插件市场')return {response:1}
  const ok=row?.turn===2&&child?.exitCode===null&&opts.title==='电脑操作'&&opts.detail.includes(target+' · PID '+child.pid)&&
    (opts.message.includes('替换')&&opts.detail.includes('替换为 "蓝天 426"')&&opts.detail.includes('Message')||
     opts.message.includes('激活控件')&&opts.detail.includes('Button · Apply'))
  row?.approvals.push(ok?'allow':'deny')
  return {response:ok?1:0}
}
async function fixture(){
  record=''
  target='PiDemo-'+crypto.randomUUID().slice(0,8)
  const code=String.raw`
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$f=New-Object Windows.Forms.Form
$f.Text='TITLE'
$t=New-Object Windows.Forms.TextBox
$t.AccessibleName='Message'
$t.Width=220
$b=New-Object Windows.Forms.Button
$b.Top=40
$b.Text='Apply'
$b.Add_Click({$t.Text='Applied '+$t.Text;[Console]::WriteLine($t.Text)})
$f.Controls.AddRange(@($t,$b))
$f.Add_Shown({$f.Show();[Console]::WriteLine('Ready')})
[void]$f.ShowDialog()
`.replace('TITLE',target)
  child=spawn(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{windowsHide:true})
  child.stdout.setEncoding('utf8').on('data',s=>record+=s)
  child.stderr.resume()
  for(let i=0;i<80&&!record.includes('Ready');i++)await wait(100)
  if(!record.includes('Ready'))throw Error('fixture unavailable')
}
const questions=['控制我的电脑','请在刚才的窗口里，把 Message 文本框的内容改成“蓝天 426”，然后点击一次 Apply 按钮，告诉我文本框最后显示什么。']
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  try{
    await built
    while(!await js('ready&&!opening&&!busy'))await wait(100)
    const a=pool.actions
    await a.pluginList(true)
    for(const op of ['install','enable'])await a.pluginAction({id:'computer-use',op})
    for(const model of models.filter(id=>!only||id===only)){
      await js('openChat(null,'+mode+','+JSON.stringify(project||null)+')')
      await js('chooseModel(models.find(m=>m.id==='+JSON.stringify(model)+'))')
      if(await js('model.id')!==model||await js('chat.mode')!==mode||mode===2&&await js('chat.folder')!==project)throw Error('wrong model or mode')
      await js("by('computer-tool').click()")
      for(let i=0;i<50&&!(await a.computerSettings()).enabled;i++)await wait(100)
      if(!(await a.computerSettings()).enabled)throw Error('CU toggle failed')
      if(process.argv.includes('--full')){
        if(!mode&&!await js("by('permission').hidden"))throw Error('Unexpected chat permission selector')
        if((await a.computerSettings()).level!=='full'){
          await js("computerUI.settings()")
          const pick="document.querySelector('.cu-settings .segments [value=full]')"
          for(let n=0;n<80&&!await js('!!'+pick);n++)await wait(100)
          await js("(()=>{const s="+pick+";s.click()})()")
          for(let n=0;n<40&&!await js('confirmation.open');n++)await wait(100)
          await js("document.querySelector('#confirm-enter').click()")
          await js("modal.close()")
        }
        for(let n=0;n<30&&(await a.computerSettings()).level!=='full';n++)await wait(100)
        if((await a.computerSettings()).level!=='full')throw Error('Full access was not applied')
      }
      if(solitaire)editors=await require('./cu-solitaire-menu.cjs').menu()
      else if(third)editors=await require('./cu-third-real.cjs').thirdParty()
      else if(cross)editors=await require('./cu-cross-real.cjs').crossTest()
      else if(visual)editors=await require('./cu-visual-real.cjs').visualTest()
      else if(office)editors=await require('./cu-office-real.cjs').editors()
      else await fixture()
      let offset=0
      for(const [i,prompt] of (editors?.questions||questions).entries()){
        await editors?.setTurn(i+1)
        const start=Date.now()
        frames=new Set()
        row={mode,model,session:await js('chat.id'),turn:i+1,prompt,started:new Date().toISOString(),level:(await a.computerSettings()).level,requests:0,status:[],ids:[],approvals:[],picks:0}
        console.log('RUN',model,row.turn)
        await js('input.value='+JSON.stringify(prompt)+';void submit()')
        const seen=new Set()
        do{
          await wait(160)
          if(Date.now()-start>300000)throw Error('timeout')
          for(const w of BrowserWindow.getAllWindows()){
            if(seen.has(w.id)||!w.webContents.getURL().endsWith('/cu/choose.html'))continue
            if(office){seen.add(w.id);row.picks++;w.close();continue}
            const clicked=await w.webContents.executeJavaScript("(()=>{const q=document.getElementById('filter');if(!q)return false;q.value='"+target+"';q.dispatchEvent(new Event('input'));const b=document.querySelector('main button');if(b?.lastChild.textContent!=='"+target+"'||!b.firstChild.textContent.endsWith('PID "+child.pid+"'))return false;setTimeout(()=>b.click(),40);return true})()")
            if(clicked){seen.add(w.id);row.picks++;console.log('PICK',model,row.turn)}
          }
        }while(await js('busy||submitting||opening'))
        const history=await a.history()
        const messages=history.slice(offset)
        offset=history.length
        const parts=messages.filter(m=>m.role==='assistant').flatMap(m=>m.content)
        row.calls=parts.filter(p=>p.type==='toolCall').map(p=>{
          const args=p.arguments
          if(typeof args?.params!=='string')return args?.action
          try{return JSON.parse(args.params).action}catch{return 'invalid'}
        })
        const final=messages.findLast(m=>m.role==='assistant')
        row.stopReason=final?.stopReason
        row.finalText=!!final?.content?.some(p=>p.type==='text'&&p.text?.trim())
        row.reply=parts.filter(p=>p.type==='text').map(p=>p.text).join('').slice(-450)
        row.errors=messages.filter(m=>m.role==='toolResult'&&m.tool?.error).map(m=>m.tool.output?.slice(0,150))
        row.events=record.trim().split(/\r?\n/).slice(1)
        row.verified=i===0?row.calls[0]==='select'&&row.picks===1&&!row.errors.length&&!row.failure:
          row.events.length===1&&row.events[0]==='Applied 蓝天 426'&&row.reply.includes('Applied 蓝天 426')
        editors?.check(row)
        if(!editors&&i===1&&process.argv.includes('--interrupt'))row.verified=!!(row.verified&&row.injected&&row.samePayload)
        if(!row.verified)failed=true
        row.seconds=(Date.now()-start)/1000
        const output=JSON.stringify(row).replaceAll(key,'[redacted]').replaceAll(process.env.USERPROFILE?.replaceAll('\\','/')||'___','%USERPROFILE%')
        console.log(output)
        fs.appendFileSync(log,output+'\n')
        if(third&&!row.verified&&i===0)break
      }
      if(editors){editors.close();editors=null}
      else child.kill()
      await wait(400)
    }
    finish(failed?1:0)
  }catch(e){console.error(e.message.replaceAll(key,'[redacted]'));finish(1)}
}
function finish(code){
  editors?.close()
  child?.kill()
  fs.rmSync(feed,{recursive:true,force:true,maxRetries:2})
  app.exit(code)
}
require('../desktop/main.cjs')
