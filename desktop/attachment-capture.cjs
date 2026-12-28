// The picker grants a single still image, never a computer-control session.
const {randomUUID}=require('node:crypto')
function create(win,owner,api=require('electron')){
  let grant,busy=false,serial=0
  return async({id,action,token})=>{
    const request=serial,session=owner()
    const active=()=>request===serial&&!win.isDestroyed()&&session?.id===id&&owner()?.id===id
    if(!id||!active())throw Error('会话已切换')
    if(action==='cancel'){++serial;grant=null;return}
    if(busy||!win.isFocused())throw Error('请回到当前窗口再截图')
    busy=true
    try{
      if(action==='list'||action==='observe'){
        const observe=action==='observe'
        if(observe&&session.mode!==1)throw Error('仅限查阅模式')
        grant=null
        const {response}=await api.dialog.showMessageBox(win,{type:'question',title:'添加截图',
          message:observe?'只观察一次选定的窗口？':'选择要截取的屏幕或窗口？',detail:'仅在本次选择时读取可用窗口列表。截图在本地预览，确认后加入草稿。',
          buttons:['继续','取消'],defaultId:0,cancelId:1})
        if(response!==0||!active())return
        const rows=await api.desktopCapturer.getSources({types:observe?['window']:['screen','window'],thumbnailSize:{width:0,height:0}})
        if(!active())return
        const choices=rows.filter(s=>!observe||s.id.startsWith('window:')).map(s=>({token:randomUUID(),name:s.name,screen:s.id.startsWith('screen:'),id:s.id,display:s.display_id}))
        grant={id,choices,until:Date.now()+120000}
        return choices.map(({token,name,screen})=>({token,name,screen}))
      }
      const entry=grant?.choices.find(s=>s.token===token)
      if(action!=='capture'||!entry||grant.id!==id||grant.until<Date.now())throw Error('请重新选择截图目标')
      const count=grant.choices.filter(s=>s.screen===entry.screen).length
      grant=null
      const display=entry.screen&&api.screen.getAllDisplays().find(d=>String(d.id)===entry.display)
      const width=display?Math.round(display.size.width*display.scaleFactor):2560
      const height=display?Math.round(display.size.height*display.scaleFactor):1600
      const scale=Math.min(1,4096/Math.max(width,height),Math.sqrt(48000000/(count*width*height)))
      const thumbnailSize={width:Math.round(width*scale),height:Math.round(height*scale)}
      const read=()=>api.desktopCapturer.getSources({types:[entry.screen?'screen':'window'],thumbnailSize})
      let rows
      if(entry.screen){
        win.minimize()
        try{
          await new Promise(r=>setTimeout(r,400))
          if(!active())return
          rows=await read()
        }finally{if(!win.isDestroyed()&&win.isMinimized())win.restore()}
      }else rows=await read()
      if(!active())return
      const target=rows.find(s=>s.id===entry.id&&s.name===entry.name&&s.display_id===entry.display)
      if(!target||target.thumbnail.isEmpty())throw Error('目标已变化或无法获取画面，请重新选择')
      return target.thumbnail.toDataURL()
    }finally{busy=false}
  }
}
module.exports={create}
