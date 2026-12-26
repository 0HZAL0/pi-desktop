const test=require('node:test')
const assert=require('node:assert/strict')
const {fixtures,schedule,blind,grade,summarize}=require('../scripts/prediction-evaluation.cjs')
test('评测集隔离、对话结构和规范化重复检查',()=>{
  const dev=require('../scripts/prediction-cases.cjs'),held=require('../scripts/prediction-holdout.cjs')
  assert.equal(held.length,32)
  assert.equal(fixtures(dev,held).length,132)
  const fresh=require('../scripts/prediction-holdout-v2.cjs')
  assert.equal(fresh.length,32)
  assert.equal(fresh.filter(r=>r[1]===null).length,8)
  assert.equal(fixtures(dev,held,fresh).length,164)
  const v3=require('../scripts/prediction-holdout-v3.cjs')
  assert.equal(fixtures(v3).length,32)
  assert.equal(v3.filter(r=>r[1]===null).length,8)
  const all=fixtures(dev,held,fresh,v3)
  const v4=require('../scripts/prediction-holdout-v4.cjs')
  assert.equal(fixtures(v4).length,32)
  assert.equal(v4.filter(r=>r[1]===null).length,8)
  const expanded=fixtures(dev,held,fresh,v3,v4)
  assert.equal(expanded.length,228)
  assert.equal([...schedule(expanded,{rounds:3,compare:true})].flatMap(x=>x.versions).length,1368)
  assert.throws(()=>fixtures(dev,held,fresh,v3,[['abc',null,v3[3].at(-2)+'！','ok']]),/重复/)
  assert.equal(all.length,196)
  assert.equal([...schedule(all,{rounds:3,compare:true})].flatMap(s=>s.versions).length,1176)
  assert.throws(()=>fixtures(dev,held,fresh,[[v3[0][0],null,fresh[0].at(-2),'ok']]),/重复/)
  assert.throws(()=>fixtures(dev,held,fresh,[[held[0][0],null,'不同输入','ok']]),/重复/)
  assert.throws(()=>fixtures(dev,held,[['fresh',null,held[3].at(-2),'ok']]),/重复/)
  assert.throws(()=>fixtures(dev,held,[['h01',null,'新问题','ok']]),/重复/)
  assert.throws(()=>fixtures(dev,[['h',null,dev[0][2]+'！','ok']]),/重复/)
  assert.throws(()=>fixtures([], [['one',null,'a']]),/无效/)
})
test('跨轮交换版本顺序，保留全部配对，支持互不重叠的分片',()=>{
  const cases=[['a'],['b'],['c'],['d']]
  const plan=[...schedule(cases,{rounds:3,offset:1,count:2,compare:true})]
  assert.equal(plan.length,6)
  for(const id of ['b','c']){
    const entries=plan.filter(x=>x.row[0]===id)
    assert.deepEqual(entries.map(r=>r.round),[1,2,3])
    assert.deepEqual(entries[0].versions,[...entries[1].versions].reverse())
    assert.deepEqual(entries[0].versions,entries[2].versions)
  }
  for(const rounds of [0,1.1,21,NaN])assert.throws(()=>[...schedule(cases,{rounds})])
  assert.throws(()=>[...schedule(cases,{offset:4})])
})
test('盲评归并同样本同输出，超时不计正确留空，重复和缺失轮次不得汇总',()=>{
  const one={id:'a',round:1,expected:'译文',suggestion:'给译文',version:'old',ms:4,status:'suggested'}
  const two={...one,round:2,status:'local-suggestion'}
  const labels=blind([one,two])
  assert.equal(labels.length,1)
  assert.deepEqual(Object.keys(labels[0]).sort(),['expected','id','key','suggestion'])
  assert.throws(()=>grade(one,{}),/缺少判分/)
  const marks={[labels[0].key]:true}
  assert.equal(grade({...one,expected:null,status:'timeout',suggestion:null},marks),false)
  assert.throws(()=>summarize([one],marks,2),/缺少轮次/)
  assert.throws(()=>summarize([one,one],marks,2),/重复/)
  assert.deepEqual(summarize([one,two],marks,2),{n:2,cases:1,hits:2,stable:1,variable:0,empty:0,local:1,requests:1})
})
test('语义稳定、逐字一致、波动和全错分开统计，禁止版本交叉拼轮次',()=>{
  const {stability,responseId}=require('../scripts/prediction-evaluation.cjs')
  const rows=['a','b','c','d'].flatMap(id=>[1,2,3].map(round=>({
    id,version:'new',round,expected:'给出原因',status:'suggested',
    suggestion:id==='a'?'说说原因':id==='b'&&round===2||id==='c'?'错误':'说明原因'+round
  })))
  const labels=Object.fromEntries(rows.map(r=>[responseId(r),r.suggestion!=='错误']))
  const s=stability(rows,labels,3)
  assert.equal(s.stable,2)
  assert.equal(s.identical,1)
  assert.equal(s.variable,1)
  assert.equal(s.alwaysMiss,1)
  assert.throws(()=>stability(rows,labels,0),/轮次/)
  assert.throws(()=>stability([{...rows[0],version:'old'},...rows.slice(1)],labels,3),/混合/)
})
