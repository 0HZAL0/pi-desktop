const modes=require('./mode-settings.js')

// Import only fields that moved from device preferences to individual modes.
function legacy(values={},drafts){
  const out={}
  if(!values||typeof values!=='object')values={}
  if(typeof drafts==='boolean')out.restore=drafts
  if(typeof values.enter==='boolean')out.send=values.enter?'enter':'ctrl'
  if(typeof values.predictions==='boolean')out.predict=values.predictions
  for(const k of ['syntax','tokens','speed','cost','foldTools','codeFold'])
    if(typeof values[k]==='boolean')out[k]=values[k]
  for(const k of ['lineNumbers','codeWrap'])
    if(typeof values[k]==='boolean')out[k]=values[k]?'on':'off'
  if(values.publicSummary===false)out.reasoning='hidden'
  if(values.toolLog===false)out.log='status'
  return out
}
function upgrade(library,{values,drafts}={}){
  if(library.modePreferenceVersion>=1)return
  const data={...library.modeSettings},base=legacy(values,drafts)
  for(const i of [0,1,2]){
    const patch={...base,...data[i]}
    if(!Object.hasOwn(patch,'prediction')&&library.predictionModel)
      patch.prediction={...library.predictionModel}
    if(i===0)importFallbacks(patch,library.generation)
    if(Object.keys(patch).length)data[i]=patch
  }
  return {modeSettings:data,modePreferenceVersion:1}
}
// A per-model fallback cannot grant permission for every model in chat.
function importFallbacks(patch,generation,remap=p=>p){
  if(Object.hasOwn(patch,'fallback')||Object.hasOwn(patch,'fallbacks'))return
  const candidates=[]
  for(const old of Object.values(generation||{})){
    if(!old?.fallback)continue
    let m
    try{m=modes.clean(0,{defaultModel:old.fallback}).defaultModel}catch{continue}
    candidates.push({...m,provider:remap(m.provider)})
  }
  if(candidates.length){
    patch.fallbacks=modes.clean(0,{fallbacks:candidates}).fallbacks
    patch.fallback=false
  }
}
module.exports={upgrade,legacy,importFallbacks}
