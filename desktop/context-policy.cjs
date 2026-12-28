// Suggestions only. B never executes a recovery or changes a hard limit.
function bounds({limit,reserve}){
  const capacity=limit-reserve
  const margin=Math.min(2048,Math.floor(capacity*0.03))
  return {capacity,margin,safe:capacity-margin}
}
const known=n=>Number.isSafeInteger(n)&&n>=0
function decide(snapshot,{input,fixed,reclaimable=0,hasCut}){
  const {limit,policy,enabled,threshold,automated,reduced}=snapshot
  const {capacity,margin,safe}=bounds(snapshot)
  const native=policy==='native'
  const configured=native?limit-Math.min(16384,Math.floor(limit/4)):Math.ceil(limit*(threshold??80)/100)
  const projected=snapshot.strategy==='smart'?Math.max(0,Math.min(snapshot.nextToolTokens||0,Math.floor(capacity*.25))):0
  const trigger=Math.min(configured,safe-projected)
  const status=known(fixed)&&fixed>capacity?'fixed':
    !known(input)||!known(fixed)||input<fixed?'unknown':input>capacity?'history':'send'
  const remaining=known(input)?capacity-input:null
  const target=known(fixed)?Math.max(fixed,Math.floor(trigger*0.7)):null
  const result=(action,reason,expectedRelease=0)=>({status,action,reason,capacity,margin,trigger,target,remaining,expectedRelease})
  if(status==='fixed')return result('block','fixed-overflow')
  if(status==='unknown')return result('measure','unknown-usage')
  const passive=status==='history'?'block':'send'
  if(automated||!enabled)return result(passive,automated?'automated':'disabled')
  if(native&&!reduced&&!snapshot.trialNative)return result('native','sdk-default')
  const due=input>=trigger
  const release=known(reclaimable)?Math.min(reclaimable,input-fixed):0
  if(release&&(due||input>=capacity*0.7))
    return result(policy==='ask'?'ask':'clean','recoverable-tools',release)
  if(due){
    if(hasCut===false)return result(passive,'no-cut')
    return result(policy==='ask'?'ask':'summarize','threshold',Math.max(0,input-target))
  }
  return input>=capacity*0.5?result('inspect','tool-pressure'):result('send','within-budget')
}
const managed=b=>!!b?.continuity&&!b.automated&&b.enabled&&(b.reduced||b.trialNative||b.policy!=='native')
module.exports={bounds,decide,managed}
