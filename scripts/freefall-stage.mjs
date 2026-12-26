import path from 'node:path'
import fs from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {fingerprint} from '../prototypes/freefall/revision.mjs'

// Stage reproducible sources independently of concurrent desktop development.
// Dependencies stay local to the checkout. Never copy a user profile or credentials.
const root=fileURLToPath(new URL('../',import.meta.url))
const revision=fingerprint()
const dir=fs.mkdtempSync(path.join(root,'dist','freefall-candidate-'+revision.slice(0,12)+'-'))
for(const item of ['prototypes/freefall','desktop/desktop-agent','desktop/cu','desktop/provider-headers.cjs',
  'desktop/freefall.cjs','desktop/freefall-transfer.cjs','scripts/freefall-installed-matrix.mjs',
  'desktop/freefall-tool.mjs','scripts/freefall-current-install.cjs','scripts/test-freefall-chat.mjs','scripts/test-freefall-transfer.mjs',
  'desktop/plugin-market.cjs','desktop/plugin-format.cjs','desktop/plugin-source.cjs',
  'scripts/freefall-installed-modules.cjs','scripts/cu-cases.cjs','scripts/cu-fixtures.mjs','scripts/cu-reference.mjs','scripts/freefall-opened.mjs',
  'scripts/freefall-report.mjs','plugins/computer-use','package.json','package-lock.json',
  'dist/freefall-rust/target/release/pi-freefall.exe']){
  fs.cpSync(path.join(root,item),path.join(dir,item),{recursive:true,filter:source=>path.basename(source)!=='node_modules'})
}
for(const sub of ['node_modules','plugins/computer-use/node_modules']){
  const source=path.join(root,sub)
  if(fs.existsSync(source))fs.symlinkSync(source,path.join(dir,sub),'junction')
}
if(process.argv.includes('--installed')){
  const {default:format}=await import('../desktop/plugin-format.cjs')
  const src=path.join(root,'dist/plugin-feed'),dest=path.join(dir,'dist/plugin-feed')
  fs.mkdirSync(dest,{recursive:true})
  const {items}=format.parseCatalog(JSON.parse(fs.readFileSync(path.join(src,'market.json'))),fs.readFileSync(path.join(src,'dev-key.pem')))
  for(const file of ['market.json',...fs.readdirSync(src).filter(f=>/^dev-key(?:-[a-f0-9]{16})?\.pem$/.test(f)),...items.map(i=>i.file)])fs.copyFileSync(path.join(src,file),path.join(dest,file))
}
const snapshot=await import(pathToFileURL(path.join(dir,'prototypes/freefall/revision.mjs')))
if(snapshot.fingerprint()!==revision||revision!==fingerprint())throw Error('快照与工作区不一致')
console.log(dir)
console.log(revision)
