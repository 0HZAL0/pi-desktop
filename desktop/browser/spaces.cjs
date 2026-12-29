const {randomUUID}=require('node:crypto')
function spaces({data,save,tabs,slot}){
  const restore=data.sessions.slice()
  const slots=new Map()
  let current,mode=0
  data.modeIdentity??={}
  data.chatIdentity??={}
  const lookup=id=>data.people.find(p=>p.id===id)
  const belongs=t=>!!t&&(!current||(t.space??t.owner??current)===current)
  const list=()=>[...tabs.values()].filter(belongs)
  const remaining=()=>restore.filter(row=>row.space===current&&lookup(row.profile))
  function enter(id,nextMode,selected,visible,canReturn,release){
    if(!id||id===current)return {selected,visible}
    // Unsaved chats get a new UUID on every open. Release them only when the panel actually switches.
    if(current&&canReturn&&release&&!canReturn(current))release(current)
    else if(current)slots.set(current,{selected,visible})
    current=id;mode=nextMode
    // Legacy tabs had no chat association. Assign them once, to the first active chat.
    for(const row of restore)row.space??=id
    for(const t of tabs.values())t.space??=t.owner||id
    const last=slots.get(id)
    const target=belongs(tabs.get(last?.selected))?last.selected:list().at(-1)?.id
    return {selected:target,visible:!!(last?.visible&&target)}
  }
  function preference(id=current,i=mode){
    const choice=data.chatIdentity[id]
    return {modeIdentity:data.modeIdentity[i]||'shared',chatIdentity:choice==='isolated'||choice==='shared'||lookup(choice)?choice:'inherit'}
  }
  function configure(id,i,key,value){
    if(!id||![0,1,2].includes(i))throw Error('请选择当前会话')
    if(key==='mode'&&['shared','isolated'].includes(value))data.modeIdentity[i]=value
    else if(key==='chat'&&value==='inherit')delete data.chatIdentity[id]
    else if(key==='chat'&&(['shared','isolated'].includes(value)||lookup(value)))data.chatIdentity[id]=value
    else throw Error('浏览器身份不可用')
    save()
  }
  function profile(){
    if(!current)return data.primary
    const pref=preference()
    const id=pref.chatIdentity==='inherit'?pref.modeIdentity:pref.chatIdentity
    if(id==='shared')return data.primary
    if(id!=='isolated')return id
    let p=data.people.find(t=>t.space===current)
    if(!p){
      const token=randomUUID()
      p={id:'persist:pi-web-'+slot+'-'+token,name:'会话身份 '+token.slice(0,6),space:current,color:'#498aff',allowed:false}
      data.people.push(p)
      save()
    }
    return p.id
  }
  function remove(row){
    const i=restore.indexOf(row)
    if(i>=0)restore.splice(i,1)
  }
  function forget(id){
    for(const row of restore.slice())if(row.space===id)remove(row)
    slots.delete(id)
    delete data.chatIdentity[id]
  }
  return {get current(){return current},restore,remaining,remove,enter,belongs,list,preference,configure,profile,forget,
    active:t=>t.space===current?undefined:slots.get(t.space)?.selected===t.id}
}
module.exports={spaces}
