// Offline only. Run the real desktop and the bundled RPC with isolated profiles.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process')
const root=path.resolve(__dirname,'..')
fs.mkdirSync(path.join(root,'dist'),{recursive:true})
const output=fs.mkdtempSync(path.join(root,'dist','context-release-'))
console.log(output)
const env={...process.env,PI_TEST_OUTPUT:output,PI_WINDOW_RUN:path.basename(output)}
for(const k of Object.keys(env))if(/^(?:CUSTOM_LLM_|PI_PROBE_|PI_CONTEXT_|PI_REPLAY_|PI_RESTORE_TEST|PI_TEST_SOURCE_TRIAL|PI_TRIAL_FAULT|PI_POLICY_|PI_WINDOW_INTERACTION|PI_FAST|ELECTRON_RUN_AS_NODE)/i.test(k))delete env[k]
const selected=new Set(process.argv.slice(2)),done=[]
function run(name,exe,args,extra={}){
 if(selected.size&&!selected.has(name))return
 const log=fs.openSync(path.join(output,name+'.log'),'wx')
 let r
 try{
  const timeout=name==='parallel'?Math.max(420000,Number(env.PI_PARALLEL_ROUNDS||24)*8000):420000
  r=spawnSync(exe,args,{cwd:root,env:{...env,...extra},windowsHide:true,stdio:['ignore',log,log],timeout})
 }finally{fs.closeSync(log)}
 const ok=!r.error&&r.status===0
 done.push({name,ok,status:r.status,reason:r.error?.code})
 fs.writeFileSync(path.join(output,'checks.json'),JSON.stringify(done,null,2))
 console.log(ok?'PASS':'FAIL',name,r.status,r.error?.code||'')
 if(!ok)process.exitCode=1
}
const node=(name,...args)=>run(name,process.execPath,args)
const ui=(name,app,extra,flags=[])=>run(name,require('electron'),[app,'--smoke','--disable-renderer-backgrounding',
 '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows',...flags],extra)
node('unit','--test',...fs.readdirSync(path.join(root,'desktop')).filter(f=>f.endsWith('.test.cjs')).map(f=>'desktop/'+f),'scripts/context-coding/long-task.test.mjs')
node('pipes','scripts/test-smoke-pipes.cjs')
run('recovery',process.execPath,['scripts/gate-recovery.cjs'],{PI_GATE_APP:root,PI_GATE_OUTPUT:path.join(output,'recovery')})
node('rpc','scripts/test-context-rpc.cjs')
ui('startup','scripts/test-context-startup.cjs')
ui('budget','scripts/test-context-budget-ui.cjs')
ui('boundary','scripts/test-context-boundary-ui.cjs')
ui('tools','scripts/test-context-tools-ui.cjs')
ui('continuity','scripts/test-context-continuity-ui.cjs')
ui('restore','scripts/test-context-continuity-ui.cjs',{PI_RESTORE_TEST:'1'})
ui('suspend','scripts/test-context-continuity-ui.cjs',{PI_TRIAL_FAULT:'1',PI_TEST_SOURCE_TRIAL:'1'})
ui('parallel','scripts/test-context-parallel-ui.cjs')
const replay=path.join(output,'replay')
ui('replay','scripts/test-context-continuity-ui.cjs',{PI_REPLAY_PHASES:'1',PI_REPLAY_OUTPUT:replay})
if(done.some(d=>d.name==='replay'&&d.ok)){
 if(selected.size)selected.add('verify')
 node('verify','scripts/context-coding/verify-replay.mjs',replay)
}
ui('policy','scripts/test-window.cjs',{PI_POLICY_CHECK:'1'})
ui('source','scripts/test-window.cjs',{PI_POLICY_CHECK:'1',PI_TEST_SOURCE_TRIAL:'1'})
ui('window','scripts/test-window.cjs',{PI_FAST:'1'})
node('transfer','scripts/test-history-transfer.cjs')
ui('desktop','.')
if(selected.delete('menu-ui')){
 for(const scale of [100,125,150,200])selected.add('menu-'+scale)
 for(const name of ['menu-exit','menu-style','menu-reduced','menu-sidebar','menu-changes'])selected.add(name)
}
if(selected.size){
 const review=(name,extra,flags=[])=>ui(name,'scripts/review.cjs',extra,flags)
 for(const scale of [100,125,150,200])review('menu-'+scale,{PI_MENU_CHECK:'1'},
   ['--force-device-scale-factor='+scale/100,...(scale>=150?['--smoke-dark']:[]),...(scale===200?['--force-prefers-reduced-motion']:[])])
 review('menu-exit',{PI_EXIT_CHECK:'1'})
 review('menu-style',{PI_STYLE_CHECK:'1'})
 review('menu-reduced',{PI_STYLE_CHECK:'1'},['--force-prefers-reduced-motion'])
 review('menu-sidebar',{PI_CONSISTENCY_CHECK:'1',PI_SIDEBAR_CHECK:'1'})
 review('menu-changes',{PI_QA:'1',PI_QA_DIR:path.basename(output),PI_REVIEW_VERSION:'1.8'})
}
// Keep the 19-suite trial report stable. Run the focus-sensitive UI matrix
// separately, in order, with one screenshot directory per scale and suite.
if(selected.delete('review-ui')){
 for(const scale of [1,1.25,1.5,2])for(const area of ['message-actions','continue','slash'])
   selected.add(area+'-'+scale*100)
}
if(selected.delete('activity-ui')){
 for(const scale of [100,125,150,200])for(const area of ['tool-activity','chat-turns'])
   selected.add(area+'-'+scale)
}
for(const name of selected){
 const match=/^(message-actions|continue|slash|tool-activity|chat-turns)-(100|125|150|200)$/.exec(name)
 if(!match)continue
 const scale=Number(match[2])/100
 const folder=path.join(output,name)
 fs.mkdirSync(folder)
 ui(name,'scripts/test-'+match[1]+'.cjs',{PI_TEST_OUTPUT:folder},['--force-device-scale-factor='+scale,
   ...(scale>=1.5?['--smoke-dark','--force-prefers-reduced-motion']:[])])
}
for(const name of selected)if(!done.some(d=>d.name===name))throw Error('Missing suite: '+name)
