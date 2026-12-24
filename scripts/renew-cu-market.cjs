// Installed in a separate directory. Never check out or execute remote files.
const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const {spawnSync}=require('node:child_process')
const {parseCatalog,hash}=require('../desktop/plugin-format.cjs')
const {readSigningKey}=require('./market-signing-key.cjs')
const day=86400000
const branch='refs/heads/plugin-market'
const tracked='refs/pi/verified'
const remote='https://github.com/0HZAL0/pi-desktop.git'

function renew({dir,git,repo,publicKey,sign,now=Date.now(),probe=false,anchor}){
  fs.mkdirSync(dir,{recursive:true})
  const env={...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never',GIT_NO_REPLACE_OBJECTS:'1'}
  env.GIT_AUTHOR_NAME=env.GIT_COMMITTER_NAME='Pi Desktop Plugin Renewal'
  env.GIT_AUTHOR_EMAIL=env.GIT_COMMITTER_EMAIL='renewal@pi-desktop.invalid'
  for(const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES'])delete env[k]
  function run(args,input,limit=1024*1024){
    const r=spawnSync(git,['-c','core.hooksPath='+path.join(dir,'no-hooks'),'-c','credential.interactive=false',
      '-c','gc.auto=0',...args],{cwd:dir,env,input,windowsHide:true,maxBuffer:limit,timeout:120000})
    if(r.status!==0)throw Error('Git '+args[0]+' 未完成，检查网络、分支状态和凭据。退出状态 '+(r.error?.code||r.status))
    return r.stdout
  }
  const text=(...args)=>run(args).toString().trim()
  if(!fs.existsSync(path.join(dir,'HEAD')))text('init','--bare','--quiet')
  if(text('rev-parse','--is-bare-repository')!=='true')throw Error('续签必须使用独立的裸仓库')
  text('fetch','--quiet','--no-tags','--no-recurse-submodules',repo,branch)
  const head=text('rev-parse','FETCH_HEAD^{commit}')
  const last=text('for-each-ref','--format=%(objectname)',tracked)||anchor
  const read=commit=>{
    const envelope=JSON.parse(run(['cat-file','blob',commit+':market.json']))
    const catalog=parseCatalog(envelope,publicKey)
    const original=JSON.parse(envelope.payload)
    if(!catalog.items.length||Object.keys(original).sort().join()!=='expires,items,published')
      throw Error('目录结构已变更，需人工检查')
    return catalog
  }
  if(last)text('merge-base','--is-ancestor',last,head)
  const catalog=read(head)
  if(last&&last!==head&&read(last).published>=catalog.published)
    throw Error('目录时间未前进，拒绝续签')
  const {published,expires,items}=catalog
  for(const item of items){
    const object=head+':'+item.file
    if(Number(text('cat-file','-s',object))!==item.size||
        hash(run(['cat-file','blob',object],undefined,item.size+1))!==item.sha256)
      throw Error('已发布插件与签名摘要不一致')
  }
  text('update-ref',tracked,head)
  const due=expires-now<=14*day
  if(!due&&!probe)return {status:'current',head,published,expires}
  if(now<=published&&!probe)throw Error('本机时钟早于目录发布时间')
  const payload=JSON.stringify({published:now,expires:now+30*day,items})
  const next={payload,signature:sign(Buffer.from(payload)).toString('base64')}
  parseCatalog(next,publicKey)
  const blob=run(['hash-object','-w','--stdin'],JSON.stringify(next,null,2)).toString().trim()
  text('read-tree',head)
  text('update-index','--cacheinfo','100644,'+blob+',market.json')
  const tree=text('write-tree')
  const commit=text('commit-tree',tree,'-p',head,'-m','chore: 自动续签已发布的插件目录')
  if(text('diff-tree','--no-commit-id','--name-only','-r',head,commit)!=='market.json')
    throw Error('变更范围不符合续签要求')
  // A concurrent update will reject this ordinary fast-forward push.
  text('push','--quiet',...(probe?['--dry-run']:[]),repo,commit+':'+branch)
  if(probe)return {status:'probe',head,published,expires}
  if(text('ls-remote',repo,branch).split(/\s/)[0]!==commit)throw Error('远程提交尚未核实')
  text('update-ref',tracked,commit)
  return {status:'renewed',head:commit,published:now,expires:now+30*day}
}

if(require.main===module){
  const root=path.join(process.env.USERPROFILE,'.pi-desktop-release')
  const log=path.join(root,'renewal.log')
  const record={checked:new Date().toISOString()}
  try{
    const config=require('../desktop/plugin-origin.json')
    if(config.keys.length!==1||config.url!=='https://raw.githubusercontent.com/0HZAL0/pi-desktop/plugin-market/')
      throw Error('发行配置变更，需人工核对')
    const result=renew({dir:path.join(root,'catalog.git'),repo:remote,publicKey:config.keys[0],
      git:path.join(process.env.ProgramFiles,'Git','cmd','git.exe'),
      anchor:'5fed17074dd415035c172946cfb4b8d003beef22',probe:process.argv.includes('--probe'),
      sign:data=>crypto.sign(null,data,readSigningKey(path.join(root,'plugin-signing.dpapi')))})
    Object.assign(record,result,{published:new Date(result.published).toISOString(),expires:new Date(result.expires).toISOString()})
  }catch(error){
    record.status='failed'
    record.message=error.message.slice(0,220)
    process.exitCode=1
  }
  fs.appendFileSync(log,JSON.stringify(record)+'\n')
  console.log(JSON.stringify(record))
}
module.exports={renew}
