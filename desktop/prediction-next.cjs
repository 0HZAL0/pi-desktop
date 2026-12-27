// Use an explicit user sequence plus evidence of work delivered. Never take
// the next instruction from the assistant, or guess how a user would decide.
const uncertain=/[？?"“”「」\n]|如果|仅当|除非|暂缓|条件是|待定|不必|取消|无需|不要了|暂停|撤回|跳过|只需|先不|不确定|未必|等我|待我|是否|改成|或者|确认后|\b(?:if|until|unless|maybe|wait|cancel|instead|approval|or)\b/i
const blocked=/[？?]|未(?:能|完成|得到|查到|解决)|没(?:有)?(?:完成|看到|找到|查到)|还没|缺少|尚|只完成|只查|部分|稍后|还需|待定|中断|取消|正在|仍在|无法|失败|等待|请提供|\b(?:pending|missing|unavailable|incomplete|not|failed|waiting|partial|cannot|still|will)\b/i
const stages=new Map([
  ['读音',/读作|读音(?:是|为|[：:])|发音(?:是|为|[：:])|音标|\/[a-zɑ-ʿˈˌːəɪʊæŋθðʃʒʌ]+\//i],
  ['发音',/读作|发音(?:是|为|[：:])|音标/],
  ['释义',/释义|意思是|含义是|表示|意为|指的是/],
  ['含义',/释义|意思是|含义是|表示|意为|指的是/],
  ['用法',/用法|用于|用在|后接/],
  ['例句',/例句|例如[：:]|举例[：:]/],
  ['示例',/示例|例如[：:]|举例[：:]/],
  ['定义',/定义(?:是|为|[：:])|指的是/],
  ['原理',/原理|基本机制/],
  ['优点',/优点|优势/],['缺点',/缺点|劣势|不足之处/],
  ['背景',/背景|起因/],['原因',/原因|起因/],['影响',/影响|后果/],
  ['问题',/问题(?:是|为|[：:])/],['解决方案',/解决方案|方案如下/],
  ['结论',/结论|综上/],['建议',/建议|可以考虑/]
])
const shortNext=/^(?:继续|下一步|下一个(?:环节|部分|阶段)?|接下来呢|下一项|再下一项|然后呢|请继续)[。？！.?!]?$/
function semanticStep(request,answers){
  if(!/(?:每(?:次|轮)|分[二两三四五六\d]轮|一轮|一次|逐项|一步一步)/.test(request)||
    !/依次|顺序|分[二两三四五六\d]轮|按.{1,40}来|逐项/.test(request))return
  const sequence=request.match(/[\p{Script=Han}]{1,14}(?:、[\p{Script=Han}]{1,10}){1,7}/gu)
  if(sequence?.length!==1)return
  const names=sequence[0].replace(/(?:的顺序|顺序|来|分[二两三四五六\d]轮说?)$/,'').split('、')
  const first=[...stages.keys()].find(k=>names[0].endsWith(k))
  if(!first)return
  names[0]=first
  if(new Set(names).size!==names.length||!names.every(n=>stages.has(n)))return
  // A missing exchange, ambiguous indication or a later deliverable already
  // present means turn count alone cannot establish a position.
  if(answers.length>names.length)return
  for(const [i,a] of answers.entries()){
    if(!stages.get(names[i]).test(a)||names.slice(i+1).some(n=>stages.get(n).test(a)))return
  }
  return answers.length===names.length?{done:true}:{local:'请给出'+names[answers.length]+'。'}
}
function sequenceStep(user,answer,history){
  if(user.length>256||answer.length>1500||blocked.test(answer))return
  const replies=[answer]
  let request=user
  if(shortNext.test(user)){
    for(const row of history){
      if(!row.user||row.user.length>256||blocked.test(row.answer))return
      replies.unshift(row.answer)
      request=row.user
      if(!shortNext.test(request))break
    }
  }
  if(uncertain.test(request)||/不|没|禁止|等待|稍后|忽略|授权|先别|放弃|用英文|限于|每次.{0,4}[两二三四五\d]项/.test(request))return
  return semanticStep(request,replies)
}

const compare=/^(?:请)?(?:用|做(?:成)?|通过|以)?(?:一张|一个)?(?:表格|对比表)(?:来)?(?:比较|对比|展示|列出)([\p{Script=Han}]{1,15})$/u
const deferred=/(?:[，,；;。]\s*(?:(?:最[后終]|之后|然后|接着|再|接下来|下一步)(?:再|才)?(?:给出?|做出?)?(?:推荐|建议|选择|挑选|筛选?|选出?|总结|决定|确定|挑出)|(?:再)?(?:推荐|选择|总结|建议)(?:留|放)?(?:在|到)?最后)|[.,;]\s*(?:then |finally |and then |after that )?(?:recommend|pick|choose|give (?:me )?(?:a |the )?(?:verdict|recommendation)|make a recommendation)\b)/i
const compareEvidence=/已(?:经)?(?:收集|找到|查到|查完|核对|整理|提取|确认)|查到了|已齐|两种可选|分别是|分别为|(?:[一二两三四五六七八九十\d]+\s*(?:次|元|克|分|米|小时|天|GB|MB|公里|毫秒|W|kg).{0,36}){2}/i
const tablePresent=/(?:^|\n)\s*\||\t|<table|已(?:经)?(?:对比|比较|制表)|如下表|对比表|表格|推荐|\b(?:compared|table|recommend|chosen)\b/i
const extra=/[，,。；;]|提交|授权|支付|购买|调用|命令|登录|执行|部署|删除|覆盖|写入|修改|发送|密码|密钥|重启|更新|忽略|同时|并且|以及|推荐|别|不要|之后|然后|先|最后|另/
function comparison(user,answer){
  if(user.length>256||answer.length>1500||uncertain.test(user)||blocked.test(answer)||tablePresent.test(answer)||
    /仅找到|只找到|只拿到|只有一|没查|不完整|还差|\b(?:only one|only a single|no|none|one of|couldn't|still|haven't)\b/i.test(answer))return
  const text=user.replace(/[。.!]$/,'')
  const end=text.search(deferred)
  const core=end<0?text:text.slice(0,end)
  const parts=core.split(/[，,。；;]\s*(?:接下来|之后|接着|然后|随后|下一步|再)/)
  if(parts.length===2&&/^(?:请)?(?:先)?(?:查|调查|查询|搜集|收集|核对|找|获取|整理|提取|了解|研究|调研|看)/.test(parts[0])&&
    !/[，,。；;]|不要|未|不|需批准|请示|确认|完成后再|待我/.test(parts[0])){
    const item=parts[1].trim()
    if(compare.test(item)&&!extra.test(item))return {local:compareEvidence.test(answer)?'请'+item+'。':undefined,tableStep:'zh'}
  }
  if(/^(?:find|gather|collect|look up|check|describe|summarize)\b[^.,;]{2,90}[.,;]\s*(?:then |next,? |afterwards |after that,? )?compare (?:the |their )?(?:prices|costs|features|options|them|both|results|details) in a table$/i.test(core)&&
    !/\b(?:not|only|never|do not|don't|without|once|and then)\b/i.test(core)&&
    /\b(?:found|located|collected|gathered|checked|verified|both .{1,15} are in)\b/i.test(answer)){
    const item=core.match(/compare [^.,;]+$/i)[0]
    return {local:'C'+item.slice(1)+'.',tableStep:'en'}
  }
}

// Drop only a separable future choice. A missing first step, added write,
// different output format or an instruction carrying constraints is unsafe.
function currentStep(scope,text){
  if(!scope.tableStep)return text
  const offset=text.search(deferred)
  const head=offset<0?text:text.slice(0,offset).trim()
  if(scope.tableStep==='zh'?!/表格|对比表|比较表/.test(head):!/\btable\b/i.test(head))return null
  if(/推荐|最佳|首选|筛选|选出|总结|\b(?:choose|pick|verdict|recommend|best)\b/i.test(head))return null
  if(offset<0)return head
  if(!/^[，,。；;]\s*(?:再|之后|然后|最后|接着)?(?:再|给出|给我)?(?:推荐|选择|选出|挑选|总结)(?:一个|一家|一款|一下|最佳的|放在最后)?[。！.!]?$|^[,;.]\s*(?:then |finally )?(?:recommend|pick|choose)(?: one| the best)?[.!]?$/i.test(text.slice(offset)))return null
  return head+(scope.tableStep==='zh'?'。':'.')
}

// A user-approved output type does not authorize the corresponding operation.
// Match whole noun phrases only. Nested commands must survive the filter.
function reportNouns(text){
  return text
    .replace(/(?:给我看|看看|列出|展示|显示|查看|说明|对比|提供|给出)(?:一下)?(?:具体|详细|本次|此次|完整|相关|所有|全部)?(?:的)?(?:改动|修改|更改|变更)(?:明细|详情|内容|记录|建议|意见|对比|差异|说明|清单|列表)(?=$|[\s,。.!！;])/g,'')
    .replace(/(?:给我看|看看|列出|展示|显示|查看|说明|对比)(?:一下)?(?:具体|详细|本次|此次|完整|相关|所有|全部)?(?:的)?(?:改动|修改|更改|变更)(?=$|[\s,。.!！;])/g,'')
    .replace(/\b(?:show|list|describe|review|display|summarize) (?:me )?(?:the )?(?:specific |proposed |actual )?(?:changes|edits|modifications|patch|diff)\b/gi,'')
}
module.exports={sequenceStep,comparison,currentStep,reportNouns}
