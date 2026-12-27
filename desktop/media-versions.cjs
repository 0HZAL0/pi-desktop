const {createHash,randomUUID}=require('node:crypto')
function update(chat,{kind,source,message,position=0,copy='',op,revision,text,prior},persist){
  if(typeof message!=='string'||!message||message.length>1024||!['html','math','mermaid'].includes(kind)||typeof source!=='string'||source.length>500000||
    !Number.isSafeInteger(position)||position<0)throw Error('作品类型或长度无效')
  const key=createHash('sha256').update(JSON.stringify([message,kind,position,source])).digest('hex')
  const store=chat.mediaVersions||{}
  const group=store[key]||{}
  const copies=()=>Object.keys(group).filter(Boolean)
  const row=Object.hasOwn(group,copy)?group[copy]:null
  if(copy&&!row)throw Error('副本不存在')
  const state=row||{revision:'',versions:[source]}
  if(op==='get')return {...state,copies:copies(),key}
  if(!['save','copy'].includes(op)||typeof text!=='string'||text.length>500000)throw Error('源码过长或操作无效')
  if(revision!==state.revision)throw Error('版本已在其他窗口更新，请保留源码并重新打开')
  const id=op==='copy'?randomUUID():copy
  const versions=op==='copy'?[]:state.versions.slice()
  for(const value of [prior,text])if(typeof value==='string'&&value!==versions.at(-1))versions.push(value)
  if(versions.length>50)throw Error('已达 50 个版本，请保存独立副本')
  const next={versions,revision:randomUUID()}
  const mediaVersions={...store,[key]:{...group,[id]:next}}
  if(Buffer.byteLength(JSON.stringify(mediaVersions))>4194304)throw Error('本会话作品已达 4 MB，请下载源码')
  persist(chat,{mediaVersions})
  return {...next,copy:id,copies:Object.keys(mediaVersions[key]).filter(Boolean)}
}
module.exports={update}
