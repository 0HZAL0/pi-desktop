const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm'),fs=require('node:fs')
const source=fs.readFileSync(require.resolve('./memory.js'),'utf8')
function setup(memoryWrite){
  const adds=[],suggestions=[],node={dataset:{messageKey:'m1'}}
  const questions=[node]
  const scope={chat:{id:'test',mode:0},studio:{register(){}},article:{querySelectorAll:()=>questions},
    preferencesUI:{active:()=>({memoryWrite})},note:text=>suggestions.push(text),by:()=>({append(){}}),button(){},
    call:async(_,args)=>{
      if(args.op==='get')return {choices:{global:'全局'}}
      if(args.op==='add')adds.push(args.body)
    }}
  const api=vm.runInNewContext(source+'\nmemorySuggestions',scope)
  return {adds,suggestions,questions,after:key=>api.scan(key),async scan(text){node.authored=text;await api.scan()}}
}
test('negative, temporary and sensitive preferences never enter a memory draft or write',async()=>{
  for(const mode of ['auto','ask','manual','explicit']){
    for(const text of ['我希望你不要保存这条消息','我喜欢短答，但禁止保存','我希望这次只用英文回答','我希望仅本次按表格输出','请记住全局：我的身份证号是测试123456','记住全局：private key 测试','请记住全局：本轮只用简体中文','请记住全局：do not store this','记住全局：API_KEY=测试测试','记住全局：API-Key=测试测试','记住全局：private.key 测试','我希望只在这个会话使用英文','我希望不可以持久化这条消息']){
      const ctx=setup(mode)
      await ctx.scan(text)
      assert.deepEqual([ctx.adds,ctx.suggestions],[[],[]],mode+' '+text)
    }
  }
})
test('policy controls explicit scope and each user message is considered once',async()=>{
  for(const mode of ['auto','ask','manual','explicit']){
    const ctx=setup(mode)
    for(let i=0;i<2;i++)await ctx.scan('请记住全局：偏好短答')
    assert.deepEqual(ctx.adds,['auto','explicit'].includes(mode)?['偏好短答']:[])
    assert.equal(ctx.suggestions.length,mode==='ask'?1:0)
  }
})
test('scan includes an explicit preference before a queued follow-up, never past messages',async()=>{
  const ctx=setup('explicit')
  ctx.questions[0].authored='记住全局：过去偏好'
  ctx.questions.push({dataset:{messageKey:'m2'},authored:'请记住全局：偏好短答'},{dataset:{messageKey:'m3'},authored:'下一条问题'})
  await ctx.after('m1')
  await ctx.after('m3')
  assert.deepEqual(ctx.adds,['偏好短答'])
})
