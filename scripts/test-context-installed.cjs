// Only the audited installer extraction is instrumented. Restore its manifest on exit.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const {pathToFileURL}=require('node:url')
const work=path.resolve('dist','windows-'+require('../package.json').version+'-h2','work')
const unpacked=path.join(work,'nsis')
const root=path.join(unpacked,'resources','app')
const manifest=path.join(root,'package.json'),original=fs.readFileSync(manifest)
const report=JSON.parse(fs.readFileSync(path.join(work,'x64-verified.json')))
const meta=JSON.parse(original)
assert.equal(meta.version,report.version)
assert.equal(meta.main,'desktop/main.cjs')
const entry=path.join(root,'context-qa.cjs')
const out=fs.mkdtempSync(path.join(work,'installed-'))
console.log(out)
const script=fs.readFileSync(path.resolve('scripts/test-context-continuity-ui.cjs'),'utf8')
 .replaceAll("require('../desktop/","require('./desktop/")
 .replace("'./context-coding/replay.cjs'",JSON.stringify(path.resolve('scripts/context-coding/replay.cjs')))
 .replace("'./context-coding/suite.mjs'",JSON.stringify(pathToFileURL(path.resolve('scripts/context-coding/suite.mjs')).href))
const env={...process.env}
for(const k of Object.keys(env))if(/^(?:PI_|CUSTOM_LLM_|ELECTRON_|OPENAI_|ANTHROPIC_|.*API_KEY|.*TOKEN)/i.test(k))delete env[k]
function run(file,args,name){
 const log=fs.openSync(path.join(out,name+'.log'),'wx')
 try{
  const r=spawnSync(file,args,{windowsHide:true,env:{...env,PI_REPLAY_PHASES:'1',PI_REPLAY_OUTPUT:out,PI_TEST_OUTPUT:out},
   stdio:['ignore',log,log],timeout:300000})
  if(r.error)throw r.error
  assert.equal(r.status,0,name)
 }finally{fs.closeSync(log)}
}
fs.writeFileSync(entry,script,{flag:'wx'})
try{
 fs.writeFileSync(manifest,JSON.stringify({...meta,main:'context-qa.cjs'}))
 run(path.join(unpacked,'Pi Desktop.exe'),['--smoke','--disable-renderer-backgrounding','--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],'replay')
}finally{
 fs.writeFileSync(manifest,original)
 fs.unlinkSync(entry)
}
assert.deepEqual(fs.readFileSync(manifest),original)
assert.match(fs.readFileSync(path.join(out,'replay.log'),'utf8'),/PASS packaged app ignores environment override/)
run(process.execPath,['scripts/context-coding/verify-replay.mjs',out],'verify')
console.log('PASS packaged opt-in, replay and independent verification')
