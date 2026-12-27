const test=require('node:test'),assert=require('node:assert/strict')
const {upgrade}=require('./preference-migration.cjs')
const model={provider:'fixture',id:'alternate'}
test('旧设置仅填补未指定的模式项，预测模型保留端点绑定，升级不重复执行',()=>{
  const source={predictionModel:{...model,pin:'a'.repeat(64)},modeSettings:{1:{send:'enter',predict:false,prediction:null},2:{restore:true}}}
  const before=structuredClone(source)
  const migrated=upgrade(source,{values:{enter:false,predictions:true,codeWrap:true,toolLog:false,motion:false},drafts:false})
  assert.deepEqual(source,before)
  const data=migrated.modeSettings
  assert.deepEqual(data[0],{send:'ctrl',predict:true,prediction:source.predictionModel,codeWrap:'on',log:'status',restore:false})
  assert.equal(data[1].prediction,null)
  assert.equal(data[1].predict,false)
  assert.equal(data[1].send,'enter')
  assert.equal(data[2].restore,true)
  assert.notEqual(data[0].prediction,data[2].prediction)
  assert.equal(upgrade({...source,...migrated},{values:{enter:true}}),undefined)
})
test('旧备用模型去重且不扩大授权，已有开关优先',()=>{
  const generation={a:{fallback:model},b:{fallback:model},c:{fallback:{}},d:{fallback:{...model,id:'other'}}}
  const {modeSettings:data}=upgrade({generation})
  assert.deepEqual(data[0],{fallback:false,fallbacks:[model,{...model,id:'other'}]})
  assert.equal(data[1],undefined)
  assert.equal(data[2],undefined)
  for(const fallback of [false,true]){
    const modeSettings={0:{fallback,fallbacks:[]}}
    assert.deepEqual(upgrade({generation,modeSettings}).modeSettings,modeSettings)
  }
})
