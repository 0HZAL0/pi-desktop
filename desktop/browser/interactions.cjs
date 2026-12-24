const {sleep}=require('./page.cjs')
function matches(row,a,after){
  return row.seq>after&&row.status&&(!a.status||row.status===a.status)&&(!a.text||(row.origin+row.path).includes(a.text))
}
async function wait(t,a){
  const end=Date.now()+Math.max(100,Math.min(a.timeout||12000,120000)),after=a.after??t.beforeSeq??t.seq??0
  let last,since=0
  while(Date.now()<end){
    t.guard()
    const wc=t.view.webContents,k=a.until
    if(k==='response'){
      if(t.network?.some(n=>matches(n,a,after)))return
    }else if(k==='idle'){
      if(!t.inflight?.()&&Date.now()-(t.activity||0)>500)return
    }else if(k==='loaded'){if(!wc.isLoading())return}
    else if(k==='popup'){if(t.popup||t.lastPopup)return}
    else if(k==='url'){
      const parts=String(a.text).split('*')
      let start=0
      if(parts.every(part=>{const i=wc.getURL().indexOf(part,start);start=i+part.length;return i>=0}))return
    }else if(k==='download'){
      return t.files.run({...a,tab:t.id,action:'wait_for_download',after:t.beforeTime,timeout:end-Date.now()},{owner:t.owner,job:t.job?.id,valid:()=>!t.cancelled()})
    }else{
      const r=await t.eval('condition',{text:a.text||''})
      if(({visible:r.found,hidden:!r.found,enabled:r.enabled,clickable:r.clickable,text:r.text,no_text:!r.text,spinner:!r.spinner})[k]===true)return
      if(k==='stable'){
        const key=JSON.stringify(r.layout)
        if(key!==last){last=key;since=Date.now()}
        if(Date.now()-since>=600)return
      }
    }
    await sleep(180)
  }
  throw Error('等待条件超时')
}
async function keyboard(t,a){
  const typing=a.action==='type'
  if(!a.text||a.text.length>512)throw Error('请提供按键或最多 512 个字符')
  const parts=a.text.split('+'),key=parts.pop()
  const codes={Enter:13,Escape:27,Tab:9,Backspace:8,Delete:46,Home:36,End:35,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,PageUp:33,PageDown:34,Space:32}
  const modifiers=parts.reduce((m,k)=>m|({Ctrl:2,Shift:8}[k]||16),0)
  if(!typing&&(modifiers>10||!(Object.hasOwn(codes,key)||/^[a-z0-9]$/i.test(key))||modifiers&2&&!/^(a|z|y|ArrowLeft|ArrowRight|Home|End)$/i.test(key)))throw Error('不支持该快捷键')
  if(!typing&&key==='Enter'&&(await t.eval('submitRisk',{ref:a.ref})).sensitive)throw Error('表单提交需用户接管')
  const epoch=t.epoch
  await t.eval(typing?'typing':'focus',{ref:a.ref})
  const args={key:key==='Space'?' ':key,modifiers,windowsVirtualKeyCode:codes[key]||key.toUpperCase().charCodeAt(0)}
  for(const char of typing?[...a.text]:[key]){
    await t.eval('focused',{ref:a.ref})
    t.guard()
    if(epoch!==t.epoch)throw Error('页面已更新')
    if(typing){await t.command('Input.insertText',{text:char});await sleep(28)}
    else{
      await t.command('Input.dispatchKeyEvent',{...args,type:'keyDown',text:modifiers&2?'':key==='Enter'?'\r':key==='Space'?' ':key.length===1?key:''})
      await t.command('Input.dispatchKeyEvent',{...args,type:'keyUp'})
    }
  }
}
module.exports={wait,keyboard,matches}
