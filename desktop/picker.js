const get=id=>document.getElementById(id)
let config
document.body.classList.toggle('dark',localStorage.theme==='dark')
async function init(){
  config=await window.pick('init')
  if(config.kind==='sound'){
    const decoder=new OfflineAudioContext(1,1,22050)
    await decoder.decodeAudioData(new Uint8Array(config.audio).buffer)
    return window.pick('accept')
  }
  const approved=await ask(config.kind,config.kind==='project'?config.start:config.url)
  return window.pick(approved?'accept':'cancel')
}
init().catch(()=>window.pick('cancel'))
