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

test('复制和恢复只写入双方可用的模式项，默认入口与工作面板一致',()=>{
  const study={...prefs.defaults(1),observation:'ocr',send:'ctrl'}
  const chat={...prefs.defaults(0),externalEditor:'cursor'}
  const copy=prefs.compatible(study,chat,0,[],1)
  assert.equal(copy.next.observation,chat.observation)
  assert.equal(copy.next.externalEditor,'cursor')
  assert.equal(copy.next.send,'ctrl')
  assert.match(copy.skipped.join(' '),/仅适用于查阅/)
  assert.equal(prefs.compatible(chat,study,1,[],0).next.observation,'ocr')
  assert.equal(prefs.compatible(prefs.defaults(0),chat,0,[]).next.externalEditor,'cursor')
  const code={...prefs.defaults(2),fileLink:'editor',externalEditor:'code'}
  const other=prefs.compatible(code,study,1,[],2)
  assert.equal(other.next.externalEditor,study.externalEditor)
  assert.equal(other.next.fileLink,study.fileLink)
  assert.deepEqual(prefs.quickTools(2,[]),['side','file','terminal','git','log','star'])
  assert.deepEqual(prefs.quickTools(1,[]),['side','file','star'])
  assert.deepEqual(prefs.quickTools(0,['side','log']),['side'])
})

test('项目快捷入口支持排序和去重，复制到非编程模式时保留可用入口',()=>{
  const {quickTools}=prefs.clean(2,{quickTools:['git','side','terminal','git','log']})
  assert.deepEqual(quickTools,['git','side','terminal','log'])
  assert.deepEqual(prefs.quickTools(2,['file','bench','star']),['file','terminal','git','star'])
  assert.equal(prefs.launcher('file',2)[1],'项目文件')
  assert.equal(prefs.launcher('file',2,false)[1],'文件预览')
  assert.deepEqual(prefs.quickTools(2,quickTools),quickTools)
  assert.deepEqual(prefs.quickTools(2,['file','star']),['file','star'])
  for(const mode of [0,1]){
    assert.deepEqual(prefs.quickTools(mode,quickTools),['side'])
    const target={quickTools:['star','file']}
    const {next,skipped}=prefs.compatible({quickTools:['terminal','git','log']},target,mode,[],2)
    assert.deepEqual(next.quickTools,target.quickTools)
    assert.notEqual(next.quickTools,target.quickTools)
    for(const name of ['终端','Git','执行记录'])assert.ok(skipped.some(s=>s.includes(name)))
  }
  for(const k of ['toString','unknown',['git']])assert.throws(()=>prefs.clean(2,{quickTools:[k]}),/工具无效/)
})

test('恢复交互限制只接受通用范围内仍与预览一致的数值',()=>{
  const saved={attachmentMB:15,concurrency:5}
  const apply=(v,scope=-1)=>prefs.changeLimits(scope,v,saved,100)
  const ok={attachmentMB:{from:15,to:5},concurrency:{from:5,to:3}}
  assert.deepEqual(apply(ok),{attachmentMB:5,concurrency:3})
  assert.throws(()=>apply(ok,0))
  for(const value of [null,{},false,0,7,1.3,'3'])assert.throws(()=>apply({concurrency:{from:5,to:value}}))
  assert.throws(()=>apply({other:{from:15,to:1}}))
  assert.throws(()=>apply({attachmentMB:{from:15,to:101}}))
  assert.throws(()=>apply({...ok,concurrency:{from:4,to:3}}),/已更新/)
  assert.deepEqual(saved,{attachmentMB:15,concurrency:5})
})
