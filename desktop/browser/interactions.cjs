const {sleep}=require('./page.cjs')
function matches(row,a,after){
  if(!(row.seq>after)||!row.status||a.status&&row.status!==a.status)return false
  if(!a.text)return true
  const [path,query]=a.text.split(/\?(.*)/s)
  if(!(row.origin+row.path).includes(path))return false
  if(!query)return true
  // Only compare the sanitized metadata. A bare key tests presence, never its secret value.
  return query.split('&').every(part=>{
    const [key,value]=new URLSearchParams(part).entries().next().value||[]
    return !!key&&Object.hasOwn(row.query||{},key)&&(!part.includes('=')||value!=='***'&&row.query[key]===value)
  })
}
async function wait(t,a,popupBefore){
  const start=Date.now(),end=start+Math.max(100,Math.min(a.timeout||12000,120000))
  const after=a.action==='click'?Math.max(a.after??0,t.beforeSeq??0):a.after??t.beforeSeq??t.seq??0
  let last,since=0
  while(Date.now()<end){
    t.guard()
    if(t.dialog)return {dialog:t.dialog}
    const wc=t.view.webContents,k=a.until
    if(k==='response'){
      if(t.network?.some(n=>matches(n,a,after)))return
    }else if(k==='idle'){
      const lastActivity=Math.max(t.activity||0,a.action==='click'?start:0)
      if(!t.inflight?.()&&Date.now()-lastActivity>=500)return
    }else if(k==='loaded'){if(!wc.isLoading())return}
    else if(k==='popup'){
      if((t.popup||t.lastPopup)&&(popupBefore===undefined||t.popupSeq>popupBefore))return
    }
    else if(k==='url'){
      const parts=String(a.text).split('*')
      let start=0
      if(parts.every(part=>{const i=wc.getURL().indexOf(part,start);start=i+part.length;return i>=0}))return
    }else if(k==='download'){
      return t.files.run({...a,ref:a.action==='click'?undefined:a.ref,tab:t.id,action:'wait_for_download',after:t.beforeTime,timeout:end-Date.now()},
        {owner:t.owner,job:t.job?.id,valid:()=>!t.cancelled(),dialog:()=>t.dialog,afterDownload:a.action==='click'?t.beforeDownload:undefined})
    }else{
      // Navigation can invalidate the isolated world while polling. Only
      // retry the read, never the input that initiated the navigation.
      const epoch=t.epoch
      let r
      try{r=await t.eval('condition',{text:a.text||''})}
      catch(error){
        t.guard()
        if(t.epoch===epoch||!/^(?:网页正在切换|页面已更新)/.test(error.message))throw error
        last=undefined
        await sleep(100)
        continue
      }
      if(r.dialog)return r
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
async function keyboard(t,a,dispatch=()=>{}){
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
    dispatch()
    if(typing){await t.command('Input.insertText',{text:char});await sleep(28)}
    else{
      await t.command('Input.dispatchKeyEvent',{...args,type:'keyDown',text:modifiers&2?'':key==='Enter'?'\r':key==='Space'?' ':key.length===1?key:''})
      await t.command('Input.dispatchKeyEvent',{...args,type:'keyUp'})
    }
  }
}
module.exports={wait,keyboard,matches}
