import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import {execFileSync} from 'node:child_process'
import renewal from '../../scripts/renew-cu-market.cjs'
import format from '../../desktop/plugin-format.cjs'

const day=86400000
function fixture(t,remaining){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-renewal-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519')
  const now=Date.now()
  const body=Buffer.from('test package')
  const item={id:'computer-use',name:'test',publisher:'test',api:1,version:'1.0.0',arch:'x64',
    minApp:'1.0.0',maxApp:'9.0.0',size:body.length,sha256:format.hash(body),indexHash:format.hash(body),
    file:'computer-use-1.0.0-x64.piplug',description:'test',permissions:['test'],changes:'test'}
  const repo=path.join(dir,'remote.git')
  const git=(...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid',
    '-c','core.autocrlf=false','-c','commit.gpgsign=false','-c','core.hooksPath='+path.join(dir,'no-hooks'),...args],
    {cwd:dir,encoding:'utf8',windowsHide:true}).trim()
  git('init','-q','-b','plugin-market')
  git('init','-q','--bare','-b','plugin-market',repo)
  const payload=JSON.stringify({published:now+(remaining-30)*day,expires:now+remaining*day,items:[item]})
  const sign=bytes=>crypto.sign(null,bytes,privateKey)
  const original={payload,signature:sign(Buffer.from(payload)).toString('base64')}
  const publish=(name,value)=>{
    fs.writeFileSync(path.join(dir,name),value)
    git('add','--',name)
    git('commit','-q','-m','fixture')
    git('push','-q',repo,'HEAD:refs/heads/plugin-market')
  }
  fs.writeFileSync(path.join(dir,item.file),body)
  git('add','--',item.file)
  publish('market.json',JSON.stringify(original))
  const options={git:'git',dir:path.join(dir,'private.git'),repo,now,publicKey,sign,anchor:git('rev-parse','HEAD')}
  const run=patch=>renewal.renew({...options,...patch})
  const remote=(...args)=>git('--git-dir='+repo,...args)
  return {run,remote,publish,options,original,item,now,sign}
}

test('目录剩余超过两周不读取签名密钥，预演也不会更新分支',t=>{
  const {run,remote,options}=fixture(t,15)
  assert.equal(run({sign:()=>assert.fail('不应签名')}).status,'current')
  assert.equal(run({probe:true}).status,'probe')
  assert.equal(remote('rev-parse','HEAD'),options.anchor)
})
test('到期前两周和离线错过到期后均可续签，只改目录并保持插件信息不变',t=>{
  for(const days of [14,-1]){
    const {run,remote,options,item,now}=fixture(t,days)
    const result=run()
    assert.equal(result.status,'renewed')
    assert.equal(remote('diff','--name-only',options.anchor,'HEAD'),'market.json')
    const next=JSON.parse(remote('show','HEAD:market.json'))
    assert.deepEqual(format.parseCatalog(next,options.publicKey),{published:now,expires:now+30*day,items:[item]})
    assert.equal(run().status,'current')
    assert.equal(remote('rev-parse','HEAD'),result.head)
    remote('update-ref','refs/heads/plugin-market',options.anchor)
    assert.throws(()=>run(),/merge-base/)
  }
})
test('拒绝错误签名、篡改的包和并发变更，保留远程原内容',t=>{
  const bad=fixture(t,1)
  bad.publish('market.json',JSON.stringify({...bad.original,signature:'invalid'}))
  assert.throws(()=>bad.run(),/签名/)
  const altered=fixture(t,1)
  altered.publish(altered.item.file,'wrong')
  assert.throws(()=>altered.run({anchor:null}),/摘要/)
  const race=fixture(t,1)
  assert.throws(()=>race.run({sign:data=>{
    race.publish('parallel.txt','authorized concurrent update')
    return race.sign(data)
  }}),/push/)
  assert.equal(race.remote('show','HEAD:parallel.txt'),'authorized concurrent update')
  assert.deepEqual(JSON.parse(race.remote('show','HEAD:market.json')),race.original)
})
