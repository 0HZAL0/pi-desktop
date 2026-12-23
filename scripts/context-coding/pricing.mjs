import assert from 'node:assert/strict'

// USD per million tokens, inferred and checked against all nine post-change
// requests. The gateway rounds each request to the nearest whole quota unit.
export const pricing={
  model:'deepseek-v4.1-flash-1214',quotaPerUSD:500000,
  usdPerMillion:{input:0.15,cacheRead:0.003,output:0.60}
}
export function pricedQuota(id,{input,output,cacheRead,quota}){
  if(id!==pricing.model)return quota
  for(const v of [input,output,cacheRead])assert.ok(Number.isSafeInteger(v)&&v>=0)
  assert.ok(cacheRead<=input)
  const rate=pricing.usdPerMillion
  const units=k=>rate[k]*pricing.quotaPerUSD
  return Math.round(((input-cacheRead)*units('input')+cacheRead*units('cacheRead')+output*units('output'))/1e6)
}

// Use only for provisional reporting while gateway billing is unavailable.
// Cache discounts in the fixture history are observed on Gemini and DeepSeek.
export function estimatedQuota(id,usage){
  const {input,output,cacheRead}=usage
  if(id===pricing.model)return pricedQuota(id,usage)
  assert.ok(['gpt-6.2-sol','gemini-4-helium'].includes(id))
  assert.ok([input,output,cacheRead].every(v=>Number.isSafeInteger(v)&&v>=0)&&input>=cacheRead)
  if(id==='gpt-6.2-sol')return input+5*output
  return Math.round((input+5*output)*0.75-cacheRead*0.7125)
}
