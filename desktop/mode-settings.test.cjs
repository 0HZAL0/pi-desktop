const {test}=require('node:test')
const assert=require('node:assert/strict')
const prefs=require('./mode-settings.js')
const a={provider:'p',id:'a'},b={provider:'p',id:'b'},c={provider:'q',id:'a'}
test('输入默认值、忙时反转与三个模式独立',()=>{
  for(const i of [0,1,2]){
    const p=prefs.defaults(i)
    assert.equal(prefs.sendKey(p,false,false),i===2?'newline':'send')
    assert.equal(prefs.sendKey(p,false,true),'send')
    assert.equal(prefs.sendKey(p,true,false),'followUp')
    assert.equal(prefs.sendKey(p,true,true),'steering')
    p.during='steering'
    assert.equal(prefs.sendKey(p,true,false),'steering')
    assert.equal(prefs.sendKey(p,true,true),'followUp')
    assert.equal(prefs.defaults(i).during,'followUp')
  }
})
test('跨模式只复制兼容的偏好，模型引用无额外信息',()=>{
  const p={defaultModel:{...a,key:'private'},fallbacks:[b,c,b],send:'ctrl'}
  const copy=prefs.clean(2,p)
  assert.deepEqual(copy,{defaultModel:a,fallbacks:[b,c],send:'ctrl'})
  copy.fallbacks.pop()
  assert.equal(p.fallbacks.length,3)
  for(const patch of [{permission:'full'},{token:'x'},{name:'secret'},{theme:'dark'},{predict:1},{output:0},{topP:2}]){
    assert.throws(()=>prefs.clean(1,patch))
  }
  assert.throws(()=>prefs.clean(-1,{prediction:a}))
  assert.throws(()=>prefs.clean(3,{send:'ctrl'}))
  for(const i of [-1,0,1,2])assert.deepEqual(prefs.clean(i,prefs.defaults(i)),prefs.defaults(i))
})
test('会话模型优先级独立于默认、隐藏与排序',()=>{
  const p={...prefs.defaults(0),defaultModel:a,hidden:[a],order:[c,b]}
  const all=[a,b,c]
  assert.deepEqual(prefs.visible(all,p),[c,b])
  assert.deepEqual(all,[a,b,c])
  assert.equal(prefs.select({title:'旧对话',selectedModel:b},p,{model:c},a),b)
  assert.equal(prefs.select({assistantId:'assistant'},p,{model:c},b),c)
  assert.equal(prefs.select({},p,null,c),a)
  assert.equal(prefs.select({},prefs.defaults(1),null,c),c)
})

test('复制会跳过不可用的模型和目标模式不支持的入口',()=>{
  const source={...prefs.defaults(2),quickTools:['side','log'],prediction:c,predict:true,fallbacks:[b,c],defaultModel:c}
  const target={...prefs.defaults(0),defaultModel:a}
  const {next,skipped}=prefs.compatible(source,target,0,[a,b])
  assert.deepEqual(next.quickTools,['side'])
  assert.deepEqual(next.fallbacks,[b])
  assert.deepEqual(next.defaultModel,a)
  assert.equal(next.predict,false)
  assert.equal(skipped.length,2)
  assert.deepEqual(source.quickTools,['side','log'])
})

test('回答统计按模式保存及复制，拒绝未知显示规则',()=>{
  const data={0:prefs.clean(0,{statsView:'custom',statCache:true,statsWhen:'always'})}
  assert.equal(prefs.read(data,1).statsView,'hover')
  const copy=prefs.compatible(prefs.read(data,0),prefs.defaults(2),2,[]).next
  assert.equal(copy.statsWhen,'always')
  assert.equal(copy.statCache,true)
  assert.throws(()=>prefs.clean(1,{statsView:'broken'}))
})
