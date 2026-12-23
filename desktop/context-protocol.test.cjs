const test=require('node:test'),assert=require('node:assert/strict')
const limits=require('./context-budget.cjs')
for(const api of ['openai-completions','openai-responses','anthropic-messages','google-generative-ai'])
  test('T11 '+api+' 真实适配器序列化普通、摘要和工具续接请求',async()=>{
    const {streamSimple}=await import('../node_modules/@earendil-works/pi-ai/dist/api/'+api+'.js')
    const model={id:'fixture',name:'local',provider:'fixture',api,baseUrl:'http://127.0.0.1:1/v1',input:['text'],
      reasoning:false,contextWindow:16384,maxTokens:8192,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}
    const user={role:'user',content:'REQUIRED_EXIT_23',timestamp:1}
    const assistant={role:'assistant',content:[{type:'toolCall',name:'read',id:'call_one',arguments:{path:'sample'}}],
      api,provider:model.provider,model:model.id,usage:{totalTokens:60},stopReason:'toolUse',timestamp:2}
    const tool={role:'toolResult',toolName:'read',toolCallId:'call_one',content:[{type:'text',text:'TRACE_45'}],isError:false,timestamp:3}
    const work={limit:16384,max:8192,reserve:2048,explicit:2048}
    for(const kind of ['work','summary','resume']){
      const messages=kind==='resume'?[user,assistant,tool]:[user]
      const budget=kind==='summary'?limits.summaryBudget(work,5200):work
      let checked
      const result=await streamSimple(model,{messages,systemPrompt:'system'},{
        apiKey:'fixture',maxRetries:0,maxTokens:8192,onPayload(payload){
          limits.fitRequest(payload,api,budget)
          checked=payload
          throw Error('local only')
        }}).result()
      assert.ok(checked,result.errorMessage)
      const {field}=limits.measureRequest(checked,api,budget)
      assert.equal((checked.config??checked)[field],budget.reserve)
      const body=JSON.stringify(checked)
      assert.match(body,/REQUIRED_EXIT_23/)
      if(kind==='resume'){assert.match(body,/TRACE_45/);assert.match(body,/read/)}
    }
  })
