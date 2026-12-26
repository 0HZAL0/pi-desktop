import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'

const root=fileURLToPath(new URL('../../',import.meta.url))
// The matrix, additional runs and takeover checks must describe one candidate.
export function fingerprint(){
  const hash=createHash('sha256')
  for(const file of ['desktop/freefall-tool.mjs','scripts/freefall-current-install.cjs','scripts/test-freefall-chat.mjs','scripts/test-freefall-transfer.mjs'])
    hash.update(file).update(fs.readFileSync(path.join(root,file)))
  for(const name of ['desktop/desktop-agent','desktop/cu','plugins/computer-use','prototypes/freefall']){
    const base=path.join(root,name)
    const files=fs.readdirSync(base)
    if(name==='prototypes/freefall')files.push(...fs.readdirSync(path.join(base,'native'),{recursive:true}).map(f=>'native/'+f))
    for(const file of files.sort()){
      if(!/\.(js|html|mjs|cjs|ps1|cs|rs|lock|toml)$/.test(file)||file.includes('.test.')||file.startsWith('node_modules'))continue
      hash.update(name+'/'+file).update(fs.readFileSync(path.join(base,file)))
    }
  }
  for(const name of ['desktop/freefall.cjs','desktop/freefall-transfer.cjs','scripts/freefall-installed-matrix.mjs','scripts/freefall-installed-modules.cjs','desktop/plugin-market.cjs','desktop/plugin-format.cjs','desktop/plugin-source.cjs','scripts/freefall-opened.mjs','desktop/provider-headers.cjs','package.json','scripts/cu-cases.cjs','scripts/cu-fixtures.mjs','scripts/cu-reference.mjs','package-lock.json','dist/freefall-rust/target/release/pi-freefall.exe'])
    hash.update(fs.readFileSync(path.join(root,name)))
  return hash.digest('hex')
}

export function assertCandidate(revision){
  if(fingerprint()!==revision)throw Error('评测版本已变化，请停止当前批次')
}

export function checkRows(rows,revision,source){
  if(!/^[a-f0-9]{64}$/.test(revision))throw Error('请选择唯一候选版本的完整指纹')
  if(!rows.length)throw Error(source+'日志为空')
  const index=rows.findIndex(row=>row?.revision!==revision)
  if(index!==-1)throw Error(source+'第 '+(index+1)+' 条记录缺少版本指纹或与候选版本不匹配')
  return rows
}
