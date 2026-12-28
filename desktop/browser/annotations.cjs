const {randomUUID}=require('node:crypto')
const inspect=require('./inspect.cjs')
const {sleep}=require('./page.cjs')
const {candidates}=require('./sources.cjs')
const scrub=s=>String(s).replace(/(bearer|token|cookie|secret|password|api[_-]?key|密码|密钥|验证码)\s*[:=： ]+\s*[^,\s]+/gi,'[隐藏]')
  .replace(/[\w.+-]+@[\w.-]+|[\w-]{28,}|\b\d{11,}\b|[?&][^=\s]+=[^\s]+/g,'[隐藏]')
const publicData=v=>JSON.parse(JSON.stringify(v,(_,s)=>typeof s==='string'?scrub(s):s))
const local=u=>['localhost','127.0.0.1','[::1]'].includes(new URL(u).hostname)
async function query(t,op,args={}){
  const wc=t.view.webContents,epoch=t.epoch
  const code='('+inspect.toString()+')('+JSON.stringify(op)+','+JSON.stringify(args)+')'
  const r=await wc.executeJavaScriptInIsolatedWorld(773,[{code}])
  if(t.epoch!==epoch||!r||r.error)throw Error(r?.error||'页面已改变，请重新标注')
  return r
}
async function capture(t,rect,view){
  const wc=t.view.webContents,epoch=t.epoch
  await sleep(65)
  for(let i=0;i<4;i++){
    const img=await wc.capturePage(undefined,{stayHidden:true,stayAwake:true}).catch(()=>null)
    if(t.epoch!==epoch)throw Error('页面已导航')
    if(img&&!img.isEmpty()){
      if(!rect)return img.toDataURL()
      const {width,height}=img.getSize()
      const x=Math.max(0,Math.floor(rect.x*width/view.width)),y=Math.max(0,Math.floor(rect.y*height/view.height))
      const w=Math.min(width-x,Math.ceil(rect.width*width/view.width)),h=Math.min(height-y,Math.ceil(rect.height*height/view.height))
      if(w<1||h<1)throw Error('标注已移出视口')
      const cut=img.crop({x,y,width:w,height:h})
      return (w>960||h>960?cut.resize({width:Math.round(w*960/Math.max(w,h))}):cut).toDataURL()
    }
    await sleep(90)
  }
  throw Error('暂时无法获取页面画面')
}
function create(sync){
  const records=new Map()
  async function end(t){
    if(!t.picking)return
    try{if(t.pick?.epoch===t.epoch)await query(t,'restore',{path:t.pick.info.path})}
    finally{t.pick=null;t.picking=null;sync()}
  }
  async function ui(t,a,ctx){
    const {owner,mode,folder}=ctx
    if(!t||!owner||![0,1,2].includes(mode)||t.owner&&t.owner!==owner||t.busy||t.crashed)throw Error('请在原对话中等待网页空闲')
    const wc=t.view.webContents
    if(a.op==='pick-start'){
      if(!/^https?:/.test(wc.getURL())||t.picking)throw Error('请先打开网页')
      t.picking=owner
      t.version++
      sync()
      try{return {image:await capture(t),epoch:t.epoch,project:!!folder,local:!!folder&&local(wc.getURL())}}
      catch(e){await end(t);throw e}
    }
    if(a.op==='pick-end')return end(t)
    if(t.picking!==owner||t.epoch!==a.epoch)throw Error('标注上下文已过期')
    if(a.op==='pick-hover')return query(t,'hover',a)
    if(a.op==='pick-scroll'){
      await query(t,'scroll',a)
      return {image:await capture(t)}
    }
    if(a.op==='pick-select'){
      const info=await query(t,'select',a)
      const region=a.region&&{x:a.region.x*info.view.width,y:a.region.y*info.view.height,
        width:a.region.width*info.view.width,height:a.region.height*info.view.height}
      t.pick={epoch:t.epoch,info,region}
      return publicData({...info,rect:region||info.rect})
    }
    if(!t.pick)throw Error('请重新选择')
    const {info,region}=t.pick
    await query(t,'restore',{path:info.path})
    if(a.op==='pick-preview'){
      const preview=await query(t,'preview',{path:info.path,diff:a.diff})
      return {image:await capture(t),rect:preview.rect,view:preview.view}
    }
    if(a.op==='pick-reset'){t.pick=null;return {image:await capture(t)}}
    if(a.op!=='pick-save')throw Error('未知标注请求')
    const url=new URL(wc.getURL()),dev=mode===2&&!!folder&&local(url)
    const now=await query(t,'confirm',{path:info.path})
    if(now.tag!==info.tag||now.text!==info.text)throw Error('元素已变化，请重新选择')
    const before=a.shot&&now.canCapture&&info.canCapture?await capture(t,region||now.rect,now.view):null
    if(a.shot&&!before)throw Error('页面含敏感区域，请去掉截图')
    let expected={}
    if(Object.keys(a.diff||{}).length){
      try{
        const preview=await query(t,'preview',{path:info.path,diff:a.diff})
        expected=preview.computed
      }finally{await query(t,'restore')}
    }
    const sources=dev&&a.implement?await candidates(folder,info):[]
    const id=randomUUID()
    if(t.epoch!==a.epoch||t.picking!==owner||wc.isDestroyed())throw Error('标注已取消')
    const diff=a.diff||{}
    const data=publicData({...info,region,origin:url.origin,page:url.pathname,title:wc.getTitle().slice(0,140),sources,diff})
    const entry={id,tab:t.id,data,before,implement:mode===2&&!!folder&&a.implement,auto:dev&&a.implement&&a.auto}
    records.set(id,{entry,t,owner,url:url.href,info,region,diff,expected})
    if(records.size>80)records.delete(records.keys().next().value)
    t.pick=null
    return entry
  }
  async function verify(id,owner,refresh=false){
    const r=records.get(id)
    if(!r||r.owner!==owner)throw Error('标注不存在或属于其他对话')
    const {t,info,entry,url,region,diff}=r,wc=t.view.webContents
    if(wc.isDestroyed()||wc.getURL()!==url||t.picking||t.busy||t.paused||t.owner&&t.owner!==owner)throw Error('标签已变化或正在使用，请稍后核实')
    if(refresh){
      if(!entry.auto||!local(url))throw Error('未授权自动刷新')
      await wc.loadURL(url)
      await sleep(400)
    }
    if(wc.getURL()!==url||t.picking||t.busy)throw Error('页面已变化')
    const after=await query(t,'read',{path:info.path})
    if(after.tag!==info.tag||after.role!==info.role||after.text!==info.text&&after.text!==diff.text||
      !after.text&&!info.text&&after.name!==info.name)throw Error('元素身份无法确认，保留标注等待重新定位')
    const checks=Object.entries(diff).map(([key,wanted])=>{
      const old=key==='text'?info.text:info.styles[key],actual=key==='text'?after.text:after.styles[key]
      const normalized=key==='text'?wanted.replace(/\s+/g,' ').trim():r.expected[key]
      return {key,old,wanted,actual,pass:actual===wanted||normalized!==old&&actual===normalized}
    })
    const crop=region?{...region,x:region.x+after.rect.x-info.rect.x,y:region.y+after.rect.y-info.rect.y}:after.rect
    const image=entry.before&&after.canCapture?await capture(t,crop,after.view).catch(()=>null):null
    if(t.picking||wc.getURL()!==url)throw Error('页面已变化，无法核实')
    return {id,checks:publicData(checks),before:info.rect,after:after.rect,image,
      pass:checks.length>0&&checks.every(c=>c.pass)}
  }
  return {ui,end,verify,records}
}
module.exports={create,scrub}
