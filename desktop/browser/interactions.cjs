const {sleep}=require('./page.cjs')
async function wait(t,a){
  let last,since=0
  for(let i=0;i<65;i++){
    t.guard()
    if(a.until==='response'){
      if(t.network?.some(n=>n.status&&n.origin.includes(a.text)&&n.time>=Date.now()-15000))return
    }else if(a.until==='url'){
      if(t.view.webContents.getURL().includes(a.text))return
    }else{
      const r=await t.eval('condition',{text:a.text||''})
      if(a.until==='visible'&&r.found||a.until==='hidden'&&!r.found)return
      if(a.until==='stable'){
        const key=JSON.stringify(r.layout)
        if(key!==last){last=key;since=Date.now()}
        if(Date.now()-since>=600)return
      }
    }
    await sleep(160)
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
module.exports={wait,keyboard}
