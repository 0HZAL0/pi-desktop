// Fetch only the pinned Rust sources. No upstream install scripts or binaries.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {download,vendor} from './vendor.mjs'
const here=fileURLToPath(new URL('.',import.meta.url))
const root=path.resolve(here,'../../../dist/freefall-rust')
const commit='7d21e802079f8db765276db84d18df75ba20fc1b'
const entries=fs.readFileSync(path.join(here,'upstream.lock'),'utf8').trim().split(/\r?\n/)
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
async function stage(){
  while(entries.length){
    const [expected,name]=entries.shift().split('\t')
    const dest=path.join(root,name)
    const cache=dest+'.upstream'
    const match=file=>fs.existsSync(file)&&blob(fs.readFileSync(file))===expected
    if(match(dest))continue
    if(!match(cache)){
      const bytes=await download('https://raw.githubusercontent.com/BenjaminHornung/freefall-windows/'+commit+'/'+name)
      if(blob(bytes)!==expected)throw Error('源码校验失败 '+name)
      fs.mkdirSync(path.dirname(cache),{recursive:true})
      fs.writeFileSync(cache,bytes)
    }
    fs.copyFileSync(cache,dest)
  }
}
await Promise.all(Array.from({length:5},stage))
const ws=path.join(root,'app-win')
function patch(name,from,to){
  const dest=path.join(ws,name)
  const src=fs.readFileSync(dest,'utf8')
  if(src.split(from).length!==2)throw Error('上游接口已变化 '+name)
  if(!fs.existsSync(dest+'.upstream'))fs.copyFileSync(dest,dest+'.upstream')
  fs.writeFileSync(dest,src.replace(from,to))
}
patch('Cargo.toml','"crates/freefall-app"','"crates/pi-freefall"')
// The original "preferred" target can fall back to a popup or a namesake.
// For this prototype a missing or disabled target must never rebind.
patch('crates/freefall-win-sys/src/input_bg.rs','            if !is_foreground_target(target_app) {',[
  '            if preferred_hwnd != 0 {',
  '                let h = HWND(preferred_hwnd as *mut core::ffi::c_void);',
  '                return (IsWindow(h).as_bool() && IsWindowVisible(h).as_bool() && super::resolve_active_popup_hwnd(h)==h)',
  '                    .then(|| window_rect(h).map(|r| (h,r))).flatten();',
  '            }',
  '            if !is_foreground_target(target_app) {'].join('\n'))
patch('crates/freefall-win-sys/src/input_bg.rs','if !budget.is_spent() && array.as_ref().map_or(true, |a| a.Length().unwrap_or(0) == 0) {',
 'if preferred_hwnd == 0 && !budget.is_spent() && array.as_ref().map_or(true, |a| a.Length().unwrap_or(0) == 0) {')
const out=path.join(ws,'crates/pi-freefall')
fs.mkdirSync(path.join(out,'src'),{recursive:true})
for(const f of ['Cargo.toml','src/main.rs','src/control.rs'])fs.copyFileSync(path.join(here,f),path.join(out,f))
const lock=path.join(here,'Cargo.lock')
const original=path.join(ws,'Cargo.lock')
fs.copyFileSync(original,original+'.upstream')
fs.copyFileSync(lock,original)
const local=process.argv.includes('--vendored')?await vendor(root,lock):null
try{
  for(const cmd of ['test','build']){
    execFileSync('cargo',[cmd,'--locked','--release','-p','pi-freefall',...(local?.args||[])],{cwd:ws,stdio:'inherit',
      env:{...process.env,CARGO_TARGET_DIR:path.join(root,'target')}})
  }
}finally{local?.close()}
