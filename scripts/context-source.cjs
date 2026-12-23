// No gateway, Electron, OS profile, model list or transcripts are needed.
const fs=require('node:fs'),path=require('node:path')
const {sourceTrial,monitor}=require('../desktop/context-rollout.cjs')
const directory=path.resolve(__dirname,'..')
const file=path.join(directory,'dist','context-source-trial.json')
const action=process.argv[2]??'status'
let source=sourceTrial({directory})
if(!['status','enable','disable'].includes(action))throw Error('仅支持 status、enable、disable')
if(action==='enable'&&!source){
  const workspace=require('node:crypto').createHash('sha256').update(directory).digest('hex')
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,JSON.stringify({workspace,enabled:true}),{flag:'wx'})
  source=sourceTrial({directory})
  if(!source)throw Error('未能验证试用标记')
}
if(source&&action!=='status'&&source.enabled!==(action==='enable'))source.set(action==='enable')
if(!source&&fs.existsSync(file))throw Error('试用标记无效或属于其他目录，未启用')
if(sourceTrial({directory,packaged:true})||sourceTrial({directory,portable:true}))throw Error('试用范围错误')
const report=source?monitor(source.healthFile,Date.now,{snapshot:true}).report():null
console.log(JSON.stringify({sourceEnabled:source?.enabled??false,packagedTrial:false,portableTrial:false,report},null,2))
if(report?.unavailable)process.exitCode=1
