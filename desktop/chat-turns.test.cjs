const {test}=require('node:test')
const assert=require('node:assert/strict')
const {clock,timing,plan}=require('./chat-turns.js')
const {heading,outcome}=require('./tool-activity.js')
test('增量渲染只复用内容、附件、版本、工具结果都一致的已完成轮次',()=>{
  const {reusable}=require('./chat-turns.js')
  const messages=[
    {role:'user',content:'检查',entryId:'u',attachmentLayout:{files:[{name:'a'}]}},
    {role:'assistant',content:[{type:'toolCall',id:'r',name:'read'}],stopReason:'toolUse'},
    {role:'toolResult',tool:{id:'r',name:'read',output:'a'}},
    {role:'assistant',entryId:'a',content:'完成',versions:[{at:0,count:2}],stopReason:'stop'}]
  const [first]=plan(messages)
  assert.ok(reusable(first,plan(structuredClone(messages))[0]))
  assert.equal(reusable(first,plan(messages,{id:1})[0]),false)
  for(const change of [m=>m[0].attachmentLayout.files[0].name='b',m=>m[2].tool.output='b',
    m=>m[3].versions[0].at=1,m=>m[3].content='不同',m=>m[3].stopReason='aborted']){
    const next=structuredClone(messages)
    change(next)
    assert.equal(reusable(first,plan(next)[0]),false)
  }
})
test('长代码高亮只传递原文偏移和受限色彩类别，不接受其他标签或内容',()=>{
  const {syntaxTokens}=require('./highlight-worker.js')
  const hljs=require('highlight.js')
  for(const [language,source] of [['javascript','const 函数 = () => "<script>＆</script> 🧩"\n'.repeat(120)],
    ['xml','<script>if (a < b) alert("引用 &amp;")</script>'],['python',"def hello(): return '🦆'"]]){
    const tokens=syntaxTokens(source,hljs.highlight(source,{language}).value)
    assert.equal(tokens.filter(t=>typeof t==='number').at(-1),source.length)
    assert.ok(tokens.some(t=>typeof t==='string'&&t.startsWith('hljs-')))
  }
  for(const html of ['<img src=x>','<span class="x" onclick="run()">hi</span>','<span class="x">hi','other','hi</span>'])
    assert.equal(syntaxTokens('hi',html),null)
})
test('工具分组只计已经执行的调用，重复路径按次计，授权拒绝和中断分开显示',()=>{
  const counts={成功:1,失败:1,未执行:2,已中断:1}
  assert.equal(heading('bash',counts,0),'执行了 2 条命令')
  assert.equal(heading('read',counts,1),'读取了 2 次')
  assert.equal(heading('read',counts,2),'读取了 2 个文件')
  assert.equal(heading('custom',counts,0),'custom · 5 次')
  assert.equal(heading('bash',{...counts,成功:0,失败:0},0),'命令请求 · 3 次')
  assert.equal(outcome({phase:'end',error:true,output:'未授权执行'}),'未执行')
  assert.equal(outcome({phase:'end',error:true,output:'not found'}),'失败')
  assert.equal(outcome({phase:'end'}),'成功')
  assert.equal(outcome({}),'已中断')
})
test('同轮跨回复复用工具 ID 分别保留每次调用的参数和结果',()=>{
  const read=params=>({role:'assistant',content:[{type:'toolCall',id:'reuse',name:'read',arguments:{params}}]})
  const [turn]=plan([user,read('first'),result('reuse','a'),read('next'),result('reuse','b'),final])
  assert.deepEqual(turn.steps.flatMap(s=>Array.from(s.tools.values(),t=>[t.params,t.output])),[['first','a'],['next','b']])
})
const user={role:'user',content:'核对文件',timestamp:1000}
const step=(text,...ids)=>({role:'assistant',timestamp:2000,content:[
  {type:'text',text},...ids.map(id=>({type:'toolCall',id,name:'read',arguments:{path:id+'.txt'}}))
]})
const result=(id,output)=>({role:'toolResult',tool:{id,output,phase:'end'}})
const final={...step('已完成'),timestamp:71000,durationMs:2000}

test('连续错误只折叠已重试的请求，保留最后一次失败和中断后的手动续接',()=>{
  const failed={...step('不完整输出'),stopReason:'error',errorMessage:'503 overloaded'}
  const indexes=(rows,running)=>plan(rows,running,{备用:'备用模型'}).flatMap(t=>t.steps.map(s=>s.retryIndex||0))
  assert.deepEqual(indexes([user,failed,failed,failed]),[0,1,2,0])
  assert.deepEqual(indexes([user,failed,failed],{retryWait:{attempt:2}}),[0,1,2])
  assert.deepEqual(indexes([user,failed,failed,final]),[0,1,2,0])
  assert.deepEqual(indexes([user,failed,{role:'continuation'},failed,final]),[0,0,1,0])
  assert.deepEqual(indexes([user,failed,{...user,content:'备用'},failed,user,failed]),[0,0,0,0,0,0])
  assert.deepEqual(indexes([user,{...failed,stopReason:'aborted'},final]),[0,0,0])
})

test('整轮计时包含工具和等待时间，跨午夜按本地时间显示',()=>{
  assert.deepEqual(timing(user,final),{elapsed:72000,end:73000})
  const start=new Date(2026,0,1,23,59,59).getTime()
  assert.equal(clock(start),'23:59:59')
  assert.equal(clock(start+2000),'00:00:01')
  assert.equal(clock(null),'')
  assert.deepEqual(timing(user,step('缺少计时')), {})
  assert.deepEqual(timing(user,{timestamp:1,durationMs:30}),{})
})
test('状态所属工具组按发起顺序展示，晚到和重复的结果按调用 ID 归位',()=>{
  const [a,b]=plan([user,step('检查','a','b'),result('b','初次'),step('复核','c'),result('a','1'),result('c','3'),
    result('b','2'),final,user,step('另一轮','a'),result('a','4'),final])
  assert.equal(a.final.m,final)
  assert.equal(a.time.elapsed,72000)
  assert.deepEqual(a.steps.map(s=>[...s.tools.values()].map(t=>[t.path,t.output])),
    [[],[['a.txt','1'],['b.txt','2']],[['c.txt','3']],[]])
  assert.equal(b.steps[1].tools.get('a').output,'4')
})
test('未完成的工具请求和恢复中的会话保留展开状态，备用标记不切分轮次',()=>{
  const [first,last]=plan([user,step('进度'),{...user,content:'备用'},final,user,step('生成中')],true,{备用:'备用模型'})
  assert.equal(first.final.m,final)
  assert.equal(first.steps[2].fallback,true)
  assert.equal(last.final,undefined)
  assert.equal(plan([user,step('等候','a'),result('a','已完成')])[0].final,undefined)
  assert.equal(plan([user,{...final,stopReason:'aborted'}])[0].time,undefined)
})

test('中断的部分正文、无正文和仅工具的轮次均不替代最近的完整回答',()=>{
  const turns=plan([user,final,user,{...step('半条'),stopReason:'aborted'},
    user,step('执行中','a'),result('a','完成'),user,{...step(''),stopReason:'aborted',errorMessage:'Request aborted'},
    user,{...step('部分输出'),stopReason:'error'},user])
  assert.deepEqual(turns.map(t=>!!t.complete),[true,false,false,false,false,false])
  assert.equal(turns[1].final.text,'半条')
  assert.equal(plan([user,step('旧回复')])[0].complete,true)
  assert.ok(!plan([user,final],true)[0].complete)
})
