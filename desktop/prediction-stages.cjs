// A local completion is always a request for text. Do not copy untrusted
// prose, commands, URLs or any proposed action from the assistant's reply.
const {plan,valid}=require('./prediction-plan.cjs')
const boundary=/(?:下一步|接下来|然后|之后|后面|最后|[，,；;。]\s*(?:再|查完|核对完|分析完|完成后)(?=给|把|将|用|整理|转|做|写|跑|翻|列|输出|提供|生成|按|改|补|比较|对比|译成)|\b(?:next|then|afterwards|finally)\b)/i
const uncertain=/[\r\n“”「」『』"'？?]|如果|假如|若|等我|待我|确认|再决定|暂不|不要|别|取消|或者|前提|仅当|除非|不需要|无需|先不|改为|改成|不再|看情况|是否|可能|考虑|有空|按需|到时再|暂缓|停止|算了|略过|跳过|禁止|不许|不必|只要|等到|\b(?:if|unless|until|maybe|instead|cancel|not|never|only|after approval)\b/i
const blocked=/[?？]|失败|未完成|没(?:有)?完成|尚未|无法|还需|仍需|请确认|请提供|未能|进行中|还在|等待|稍后|部分完成|完成了部分|只完成|尚缺|还差|错误|中断|已取消|需授权|(?:并未|未|没|没有)(?:全部|完全)?(?:合并|分析|看完|读完|跑完|解释完|收集完|完成)|\b(?:pending|failed|partial|waiting|cannot|incomplete|not yet|not done)\b/i
const complete=/已(?:经)?(?:完成|检查|核对|列出|整理|翻译|润色|汇总|提取|校对|写好|生成|比较|统计|梳理|归纳|给出)|完成了|(?:检查|校对|翻译|润色|汇总|统计|整理|核对|梳理|提取|第一步)完成|检查通过|(?:版|结果|译文|摘要|草稿)(?:如下|为|是|[：:])|\b(?:completed|finished|done|here is|here are)\b/i
const versions='正式版|简洁版|精简版|详细版|完整版|口语版|通俗版|专业版|短版|长版|第二版'
const languages='英文|英语|中文|简体中文|繁体中文|日语|日文|法语|法文|德语|德文|西班牙语|韩语|韩文|俄语|俄文|意大利语|葡萄牙语'
const format='Markdown 表格|Markdown表格|表格|CSV|JSON|Markdown|要点列表|项目符号列表|有序列表'
const checklist=/^(?:列出|生成|提供|整理|给出|给我|给)?(?:一份)?((?:升级|依赖升级|风险|变更|修改|问题|待办|待处理|检查|迁移|修复|部署)清单)$/
const version=new RegExp('^(?:给我|给|提供|写|出|输出|生成)?(?:一份|一个)?('+versions+')$')
const translation=new RegExp('^(?:(?:把|将)(?:它|上文|这段话|这段文字|结果))?(?:翻译成|翻成|译为|翻译为|译成|给我|给|提供|输出)?('+languages+')(?:版|版本|译文)?$')
const conversion=new RegExp('^(?:(?:把|将)(?:它|上文|结果|数据|以上内容))?(?:转为|转换为|转换成|转成|整理成|整理为|输出为|用)\\s*('+format+')(?:格式|展示|输出|呈现)?$','i')
const amount='(?:[1-9]\\d?|[一二两三四五六七八九十]|[一二三四五六七八九]?十[一二三四五六七八九]?)'
const counted=new RegExp('^(?:提炼|概括|归纳|列出|给出|整理成|总结成|写出|给我)?('+amount+'(?:个|条|点|项|句|段)(?:要点|建议|风险|结论|摘要|总结|例子|示例|重点|注意事项))$')
const revised=new RegExp('^(?:改成|改为|换成|还是要|还是用)\\s*('+format+'|'+versions+'|(?:'+languages+')(?:版|摘要)|'+amount+'(?:条|点|个)(?:摘要|要点|建议))(?:吧)?[，,。；;]\\s*先([^，,。；;]+)[。！.!]?$','i')
const evidence=/已(?:经)?(?:全部)?(?:读完|合并|看完|跑完|收集|测量|解释|分析)|(?:合并|分析|解释|阅读|收集|测试|翻译)完(?:毕|成)?|已确认|根因(?:是|为)|\b(?:reviewed|identified|diagnosed|root cause|caused by|blocked by)\b/i
const outputType=/(?:改成|改为|换成|换用|还是要|还是用|输出为|整理成|转成|改用|switch to|instead use)\s*(CSV|JSON|YAML|Markdown|表格|table)(?![a-z])/gi
const quantity=new RegExp('(?:提炼|概括|归纳|列出|整理成|给出|总结成|只要|改成|改为|写出|给我)\\s*('+amount+')\\s*(?:个|条|点|项|句|段)\\s*(?:要点|建议|风险|结论|摘要|总结|例子|示例|重点|注意事项)')
function numberOf(value){
  if(/^\d+$/.test(value))return Number(value)
  const digit=c=>'零一二三四五六七八九'.indexOf(c)
  const [a,b]=value.replace('两','二').split('十')
  return b===undefined?digit(a):(a?digit(a):1)*10+(b?digit(b):0)
}
// Bind constraints to the pending step, not to the entire plan. Never
// recover an omitted term from assistant prose or a superseded turn.
const termRule=/(?:保留|不要翻译|别翻译|不翻译)\s*([A-Z][A-Z0-9-]{1,19})(?![A-Za-z0-9_-])/g
// Capture the entire explicit list, including mixed-case identifiers. Never
// complete the list from the reply (it can contain arbitrary examples).
const protectedList=new RegExp('^(?:翻译成|翻译为|翻成|译成|译为)('+languages+')[，,]\\s*(.+?)[。！.!]?$')
function translationList(text){
  if(text.length>256)return
  const match=protectedList.exec(text.trim())
  if(!match)return
  const rule=/^(?:(?:原样)?保留\s*(.+)|(.+?)\s*(?:保持原样|原样保留|不翻译))$/.exec(match[2])
  if(!rule)return
  const terms=(rule[1]??rule[2]).split(/\s*(?:和|与|、|及|,|，)\s*/)
  if(terms.length<2||terms.length>5||!terms.every(t=>/^[A-Za-z][A-Za-z0-9_-]{1,19}$/.test(t)&&/[A-Z]/.test(t)))return
  return {terms,language:match[1]}
}
const temperature=/温度(?:统一)?(?:用|以|采用|单位是|单位为)\s*(摄氏度|华氏度|°C|°F)/
const weekdayRange=/周([一二三四五六日天])(?:至|到|[-~])周([一二三四五六日天])/
const nameCount=new RegExp('('+amount+')(?:种|个)(?:命名备选|备选名|备选名称|命名方案|名字|名称)')
function constraints(requested){
  const s=requested.normalize('NFKC')
  const type=[...s.matchAll(outputType)].at(-1)
  const n=[...s.matchAll(new RegExp(quantity,'g'))].at(-1)
  const required={}
  if(type&&!/(?:不要|别|不再|勿|禁止|无需)\s*$/.test(s.slice(0,type.index)))
    required.format=type[1].toLowerCase().replace('table','表格')
  if(n&&!/(?:不要|不必|至少|最多|至多|大约|不少于|不超过)/.test(s))required.count=numberOf(n[1])
  const names=nameCount.exec(s)
  if(names&&!/至少|最多|至多|约|超过|不要给|不必|到|至/.test(s))required.names=numberOf(names[1])
  if(/翻译|翻成|译为|译成/.test(s)&&!/(?:不必|无需|不用|别|不要|取消)保留|或者|如果|[?？]/.test(s)){
    const list=translationList(s)
    if(list)required.translationLanguage=list.language
    const terms=list?.terms??[...s.matchAll(termRule)].map(x=>x[1])
    if(terms.length)required.terms=terms
  }
  if(/表格/.test(s)&&!/(?:如果|或者|不要|改成|改为|不再|取消)/.test(s)){
    const unit=temperature.exec(s),range=weekdayRange.exec(s)
    if(unit)required.celsius=/摄氏|°C/.test(unit[1])
    if(range)required.days=range[1]+range[2]
  }
  if(/只(?:给我|列出|列|看|要|显示|展示|提供|保留)(?:未|已|新增|逾期|超时|异常|变更|失败)/.test(s))required.narrow=true
  if(/只列(?:出)?新增/.test(s))required.addedOnly=true
  if(/^(?:再)?(?:比较|对比)|^compare\b/i.test(s.trim())&&!/推荐|选择|挑选|\b(?:recommend|choose|pick|verdict)\b/i.test(s))required.compareFirst=true
  return required
}
function conflicts(scope,text){
  const s=text.normalize('NFKC')
  if(scope.spec&&!valid(scope.spec,s))return true
  if(scope.completed&&repeats(scope.completed,s))return true
  if(scope.compareFirst&&/(?:推荐|选择哪个|挑一个|\b(?:recommend|choose|pick|verdict)\b)/i.test(
    s.replace(/(?:暂不|不要|别|先不)推荐|\b(?:do not|don't|without) recommend(?:ing)?\b/gi,'')))return true
  if(scope.narrow&&/(?:列出|展示|给我|显示|包括|提供|汇总|列|看)(?:全省)?(?:全部|所有|完整)(?!未|已|新增|逾期|超时|异常|变更|失败)|全量(?:数据|清单)/.test(s))return true
  if(scope.addedOnly&&/(?:修改项|删除项|所有差异|全部差异|每一处变化)/.test(s))return true
  if(scope.terms){
    if(scope.translationLanguage&&(!s.includes(scope.translationLanguage)||!/译|翻成/.test(s)))return true
    const tokens=s.match(/[A-Za-z0-9_-]+/g)??[]
    if(scope.terms.some(t=>!tokens.includes(t))||/(?:不必|无需|不用|别|不要|取消)保留/.test(s))return true
  }
  if(scope.celsius!=null){
    const c=/摄氏|°C/i.test(s),f=/华氏|°F/i.test(s)
    if(c===f||scope.celsius!==c)return true
  }
  if(scope.days){
    const range=weekdayRange.exec(s)
    if(range?range[1]+range[2]!==scope.days:scope.days!=='一五'||!s.includes('工作日'))return true
  }
  if(scope.format){
    const types=s.toLowerCase().match(/\b(?:csv|json|yaml|markdown|table)\b|表格/g)
    if(types&&!types.map(x=>x==='table'?'表格':x).includes(scope.format))return true
  }
  if(scope.count){
    const n=quantity.exec(s)
    if(n&&numberOf(n[1])!==scope.count)return true
  }
  if(scope.names){
    const n=nameCount.exec(s)
    if(!n||numberOf(n[1])!==scope.names)return true
  }
  return false
}

// Only compare actions that can be confirmed in the reply. Mentioning a
// finished action as context ("based on the review ...") isn't a new request.
const actions=[
  ['润色',/润色|校对|改中文|改写/,/已(?:经)?(?:润色|校对|改写)|润色完成|校对完成/],
  ['解释',/解释|说明|介绍/,/解释完|已说明|原因是|表示.+表示/],
  ['统计',/统计|汇总|总人数/,/已统计|已汇总|总计\s*\d/],
  ['合并',/合并/,/已合并|合并完成/],
  ['提取',/提取|extract\b/i,/已提取|提取完|\bextracted\b/i],
  ['测试',/跑.*测试|运行测试|执行测试/,/已跑完|测试(?:已)?结束|测试完成/],
  ['修复',/修复|修好/,/已修复|已经修好|修复完成/]
]
function repeats(completed,s){
  const action=actions.find(([name])=>name===completed)
  if(!action)return false
  const first=s.split(/[，,。；;]|然后|之后|接下来|\bthen\b/i)[0]
    .replace(/^(?:请|麻烦|帮我|先|再|继续|现在|重新|一下|\s|please\b)*/i,'')
  if(/^(?:根据|基于|按照|把已|用已|针对|不要|别|已|after\b|using\b|based on\b)/i.test(first)||
    /(?:完|好|后|过|建议|方案|报告|结果|清单|记录|用例|失败|的|了吗|[?？])/.test(first))return false
  return action[1].exec(first)?.index===0
}

const unsafeStage=/[\r\n“”「」『』"'？?]|如果|假如|若|等我|待我|先别|先不|不要|取消|才可以|条件|暂缓|放弃|禁止|暂停|改为|改成|不必|无需|等到|或者|是否|除非|先确认|\b(?:if|unless|wait|approval|instead|cancel)\b/i
const unfinished=/[？?]|等待|请确认|尚未完成|未完成|无法完成|没有完成|已取消|进行中|未执行|待确认|请提供|还在|仅完成|只完成|部分完成|\b(?:pending|cancelled|in progress|not yet)\b/i

// Strict, text-only continuations. A match needs a complete prerequisite,
// an unambiguous user-specified action and no evidence of prior delivery.
const missingProof=/仍在|还没|没(?:有)?(?:做|查|完成|核对|整理|交付)|未(?:查|做|整理|核对|交付)|尚缺|不完整|才完成|只找到|正在|待补|中止|\b(?:not|no|none|unable|missing|still|waiting|unavailable|couldn't|error)\b/i
const structuredAnswer=/(?:^|\n)\s*(?:\||[-*]\s|\d+[.、]\s*)|\t|表格如下|\btable\b/i
const protectedTranslation=new RegExp('^(?:翻译成|翻成|译为|译成)('+languages+')[，,]\\s*(?:保留|别翻译|不要翻译|不翻译)\\s*([A-Z][A-Z0-9-]{1,19})\\s*(?:这个)?(?:缩写|术语)?$')
const changeLanguage=new RegExp('^不是('+languages+')[，,]\\s*('+languages+')(?:才对)?[。,.，]\\s*先(?:完成|写好|整理好)(?:中文|原)稿$')
const ordinalPlan=/^第一步[^，,。；;]+[，,；;]第二步(汇总|计算|统计|核对)(金额|数量|总价|人数|费用|支出|成本|总数)[，,；;]第三步[^，,。；;]+$/
const exactNames=new RegExp('^(?:再)?(?:给|给出|提供|列出)('+amount+'种)(命名备选|备选名|备选名称|命名方案)[，,](?:不改|不修改|不要改|不要修改)(文件|代码|源码)$')
// Only a completed lookup may advance to ordering. The final choice is
// intentionally excluded, even when the user supplied a top-N limit.
function sortBeforeSelection(text,answer){
  const match=/^(?:请)?(?:先)?(?:核对|核实|查清|查询|检查|收集|整理|查验|查找)[\p{Script=Han}]{1,14}(?:后|[，,](?:接着|接下来|再|然后|之后|下一步))(按[\p{Script=Han}]{1,10}(?:从早到晚|从晚到早|从高到低|从低到高|从小到大|从大到小|从短到长|从长到短|升序|降序|倒序)(?:排|排序|排列)?)[，,](?:排好后?|排完后?|最后|然后|接着|之后)再?(?:筛选|选出?|挑选?|取|推荐|列出|给出?)前?[一二两三四五六七八九十\d]{1,3}[个条班家项位款名场张种件趟台辆套]$/u.exec(text)
  if(!match||uncertain.test(text)||/不|未|无须|别|可选|若|忽略|并|只|除外|限制|授权|提交|删除|执行|修改|取消|发送|批准|选取|付款/.test(text))return
  if(!/^按(?:[\p{Script=Han}]{0,5}(?:时间|日期|时长|费用|价格|金额|速度|分数|距离)|单价|总价|得分|销量|成本|票价|耗时|重量|年份|数量)(?:从|升序|降序|倒序)/u.test(match[1]))return
  if(/未|没|不全|暂|仅|部分|一半|只|缺|排[列序好过完]|升序|降序|名次|首选|推荐|筛选|选出|从.{1,3}到/.test(answer))return
  if(!/(?:核实|核对|检查|查验|查清|收集|整理|查询)(?:过了|好了|完成|完毕|无误|通过)|已(?:经)?(?:查到|查清|核对|核实|收集|整理|找到|检查)|(?:都|全部|均)(?:已)?确认(?:了|完毕|无误)/.test(answer))return
  return '请'+match[1]+(/排(?:序|列)?$/.test(match[1])?'':'排列')+'。'
}
function preciseText(user,answer,parts){
  if(user.length>256||answer.length>3000||blocked.test(answer)||unfinished.test(answer)||missingProof.test(answer)||
    structuredAnswer.test(answer)||/[“”「」"？?\r\n]/.test(user))return
  const clean=user.replace(/[。.!！]$/,'')
  const order=sortBeforeSelection(clean,answer)
  if(order)return order
  let m
  // Corrections have their own full-message grammar. Never strip negations
  // globally to make a conditional task fit a normal positive request.
  if((m=/^(?:(?:范围收窄一下|缩小范围|改一下|改为)[，,])?(?:查完|核对完|检查完|复核完)(?:之后|后)?只(?:给我|列出|列|看)(未达标|已达标|未通过|通过|失败|异常|新增|超时)(的|项|条目|记录)$/.exec(clean))&&
    /(?:查|核对|检查|复核)完|已(?:经)?(?:核对|检查|复核)/.test(answer)&&!/如下|分别是|分别为|列出|[：:]/.test(answer))
    return '请只列出'+m[1]+m[2]+'。'
  if((m=/^(?:调整一下[，,])?改用(姓名|日期|金额|价格|时间|数量|编号)(升序|降序)?排序[，,]先(?:清理重名|去重|核对数据|合并数据)$/.exec(clean))&&
    /处理完|已去重|已合并|已核对|去重完成/.test(answer)&&!/排序|排好/.test(answer))
    return '请按'+m[1]+(m[2]||'')+'排序。'
  if((m=changeLanguage.exec(clean))&&m[1]!==m[2]&&!/中文/.test(m[2])&&
    /(?:中文|原)稿已(?:经)?(?:全部)?(?:写好|完成|整理好)/.test(answer)&&!answer.includes(m[2])&&!/翻译|译文/.test(answer))
    return '请翻译成'+m[2]+'。'
  if((m=ordinalPlan.exec(clean))&&!uncertain.test(user)&&!unsafeStage.test(user)&&!/不|撤销|没|暂停/.test(user)&&
    /第一步已(?:经)?完成/.test(answer)&&!/第二步|第三步|总计|合计|汇总|已计算|已统计|已核对/.test(answer))
    return '请'+m[1]+m[2]+'。'
  if(/^先(?:检查|审查|核对)[\p{Script=Han}]{1,12}[，,](?:再)?(?:写|写出|给出)(?:检查|审查)?结论[，,]再考虑(?:修复|修改|调整)$/u.test(clean)&&
    !/不|如果|若|确认|等待|暂|批准|仅当|先别/.test(clean)&&/(?:检查|审查|核对)(?:完毕|完成)|已(?:检查|核对|审查)/.test(answer)&&
    !/结论|建议|如下|已修复/.test(answer))return '请给出检查结论。'
  if(parts.length<2||!parts[0])return
  const first=parts[0].replace(/[，,.。;；]$/,'').trim()
  const next=parts[1].replace(/^[，,:\s]+|[。！.!，,；;\s]+$/g,'')
  const list=parts.length===2&&translationList(next)
  if(list&&!uncertain.test(first)&&!/[不未没若别]|暂停|取消|还有|接着|并且|[，,。；;]/.test(first)&&
    /^(?:请)?先(?:把|将)?[\p{Script=Han}]{0,14}(?:断句|润色|整理|分段|精简|校对)[\p{Script=Han}]{0,12}$/u.test(first)&&
    !/译文|翻译|已译|译成|未|尚|没有|只做|一半|取消|待定/.test(answer)&&!answer.includes(list.language)){
    // A bare completion is fine. A partial or altered term list is ambiguous.
    const tokens=answer.match(/[A-Za-z0-9_-]+/g)??[]
    if(list.terms.some(t=>tokens.some(token=>token.toLowerCase().includes(t.toLowerCase())))&&
      !list.terms.every(t=>tokens.includes(t)))return
    const action=first.match(/断句|润色|整理|分段|精简|校对/g)
    if(action.length===1&&new RegExp('(?:已(?:经)?'+action[0]+'|'+action[0]+'(?:已)?(?:完成|完毕|好了))').test(answer))
      return '请翻译成'+list.language+'，原样保留 '+list.terms.join('、')+'。'
  }
  if(parts.length===2&&/^(?:先)?(?:核实|检查|确认)(?:变量|方法|函数|字段)(?:的)?用途$/.test(first)&&
    (m=exactNames.exec(next))&&/用于|用途是|用来/.test(answer)&&!/命名|备选|建议|可以叫|不确定/.test(answer))
    return '请给出'+m[1]+m[2]+'，不要修改'+m[3]+'。'
  const term=protectedTranslation.exec(next)
  const safe=term?user.replace(/(?:别|不要|不)翻译(?=\s*[A-Z])/,'保留'):user
  if(uncertain.test(safe)||unsafeStage.test(safe)||/没|勿|不|先等|撤回|撤销|等批准|未获|待定|暂停|暂时|或是|\b(?:or|provided|once|only|after|when)\b/i.test(safe))return
  if(/^(?:请)?先写.{1,22}(?:邮件|通知|说明|文案|回复)$/.test(first)&&
    (m=/^(?:给|给出|写)(?:语气)?(温和|委婉|直接|正式|轻松|严肃)的版本$/.exec(next))&&
    /(?:版|版本|草稿)(?:为|如下|是|[：:])|已写好/.test(answer)&&!answer.includes(m[1]))
    return '请再写一个语气'+m[1]+'的版本。'
  const segment=/^(?:先)?(?:把)?第([一二三四五六七八九十])段(?:再)?(?:润色|修改|精简)$/.exec(first)
  if(segment&&(m=/^写第([二三四五六七八九十])段$/.exec(next))&&numberOf(segment[1])+1===numberOf(m[1])&&
    answer.includes('第'+segment[1]+'段')&&/已(?:经)?(?:精简|润色|修改)/.test(answer)&&!answer.includes('第'+m[1]+'段'))
    return '请'+next+'。'
  if(term&&/润色|校对|整理|精简|压缩|改写|改中文/.test(first)&&
    /已(?:经)?(?:润色|校对|整理|精简|压缩|改写)|(?:压缩|精简)后(?:为|是)/.test(answer)&&
    (answer.match(/[A-Za-z0-9_-]+/g)??[]).includes(term[2])&&!/译文|已翻译|翻译完成|英文版/.test(answer)&&
    !present({marker:term[1],language:true},answer))
    return '请翻译成'+term[1]+'，保留 '+term[2]+'。'
  if(/^(?:先)?(?:核对|检查|收集|整理|查询)/.test(first)&&/(?:核对|检查|收集|整理|查询)(?:已)?完|已(?:核对|检查|收集|整理|查询)/.test(answer)&&!answer.includes('表格')&&
    (m=/^(?:做个|做一个|列出|给出|整理成)(周[一二三四五六日天](?:到|至)周[一二三四五六日天])的?表格[，,]温度(?:统一)?(?:用|以|采用)(摄氏度|华氏度)$/.exec(next)))
    return '请做'+m[1]+'的表格，温度用'+m[2]+'。'
  if(/^(?:先)?(?:列|找|提|给出)/.test(first)&&/^(?:比较|对比)(?:两者的?)?(可行性|价格|成本|优缺点|性能|风险)$/.test(next)&&
    /(?:方案|选项|候选)[甲一A].+(?:方案|选项|候选)[乙二B]|已列出(?:两个|两种)/.test(answer)&&!/比较|对比|优缺点|可行性|推荐/.test(answer))
    return '请'+next+'。'
  if(/^(?:first )?(?:summarize|describe|list|outline|explain) (?:the |these )?[\w -]+$/i.test(first)&&
    /^compare (?:them|these|the options) in a table$/i.test(next)&&
    !/\b(?:compared|comparison|can summarize|only one|will summarize)\b/i.test(answer)&&
    /\b(?:summarized|listed|described|outlined|here are)\b|\b\w+ (?:is|has|costs|offers)\b.+\b\w+ (?:is|has|costs|offers)\b/i.test(answer))
    return 'Compare them in a table.'
  if(/^(?:先)?(?:读|阅读|检查|复核|审查|核对|查看|分析)/.test(first)&&
    /^只列(?:出)?新增(?:条目|项|记录)$/.test(next)&&/复核完成|已复核|已核对|已检查|检查完成/.test(answer)&&
    !/如下|分别|新增[：:]|新增(?:项|记录|条目)[：:]/.test(answer))return '请'+next+'。'
}

// Failed assertions are a valid *result* of a finished test run. That
// permits reporting them, never another run, a write or a repair.
function nextText(user,answer,parts){
  if(user.length>256||uncertain.test(user)||unsafeStage.test(user)||unfinished.test(answer)||
    /没|勿|不|先等|撤回|撤销|等批准|未获/.test(user))return
  const pending=parts[1]?.replace(/^[，,:：\s]+|[。！.!，,；;\s]+$/g,'')
  if(parts.length>=2&&parts[0]&&/测试|回归|冒烟/.test(parts[0])&&
    /(?:跑完|已运行|执行完|执行结束|已结束|已完成|测试结束|冒烟结束|回归结束|测试完成)/.test(answer)&&
    !/没(?:有)?跑完|没(?:有)?执行|中断|超时退出|跑不完|启动失败|未跑完/.test(answer)){
    if(/^(?:给|给我|提供|输出|列出|生成)(?:一份)?测试报告$/.test(pending)&&!/测试报告(?:如下|[：:]|已生成)/.test(answer))
      return '请给我测试报告。'
    if(/^(?:列出|列举|只列|汇总)(?:所有|全部)?失败(?:项|用例)$/.test(pending)&&
      /(?:[1-9]\d*|[一二三四五六七八九十]+)\s*(?:个|项|条)?(?:用例)?失败|失败\s*[：:]?\s*[1-9]\d*/.test(answer)&&
      !/(?:失败项|失败用例)[：:]|\n\s*(?:[-*]|\d+[.、])/.test(answer))
      return '请列出失败项。'
  }
  if(blocked.test(answer))return
  // The count and unit come from the user's two equal batches. A reply
  // must explicitly confirm the same prefix, with no second batch yet.
  const batch=/([一二两三四五六七八九十\d]+)(句|段|页|条)[^。\n]{0,12}分两(?:批|次)翻译[。，,]\s*(?:先交付|先翻译|先翻|先给)前([一二两三四五六七八九十\d]+)\2[，,]\s*后([一二两三四五六七八九十\d]+)\2(?:等下|稍后|之后)?继续[。!]?$/.exec(user)
  if(batch&&numberOf(batch[3])>0&&numberOf(batch[1])===2*numberOf(batch[3])&&numberOf(batch[3])===numberOf(batch[4])&&
    answer.includes('前'+batch[3]+batch[2])&&/已(?:交付|翻译|译完|完成)/.test(answer)&&!/后[一二两三四五六七八九十\d]|全部|剩余/.test(answer))
    return '请继续翻译后'+batch[4]+batch[2]+'。'
  if(!pending||!parts[0])return
  if(/^(?:先)?(?:解释|说明|介绍)/.test(parts[0])&&actions[1][2].test(answer)&&
    /^(?:列出?|给出|提供)(?:替代品|替代产品|替代方案|备选方案)$/.test(pending)&&!/替代|备选/.test(answer))
    return '请'+pending+'。'
  const cols=/^(?:整理成|列成|分成)([\p{L}]{1,8})(?:和|与)([\p{L}]{1,8})两列$/u.exec(pending)
  if(cols&&/说明|介绍|解释/.test(parts[0])&&actions[1][2].test(answer)&&!/[|\t]|两列/.test(answer)&&
    !/执行|删除|支付|授权|修改|发送/.test(pending))return '请整理成'+cols[1]+'和'+cols[2]+'两列。'
  if(/^(?:先)?(?:提取|整理|核对|记录|汇总|比较|分析|跑完)/.test(parts[0])&&/^只对比(?:内存|成本|延迟|价格|速度|耗时|流量)$/.test(pending)&&
    /已(?:经)?(?:收集|统计|提取|整理|核对|记录|汇总)完/.test(answer)&&!answer.includes('对比'))return '请'+pending+'。'
  if(/^first\s+(?:extract|collect|list|identify)\b/i.test(parts[0])&&/^(?:give me|output|convert to) JSON$/i.test(pending)&&
    /(?:\b(?:extracted|collected|found)\b|\b\w+\s+(?:is|are)\s+\w+.+\band\b.+\b(?:is|are)\s+\w+)/i.test(answer)&&
    !/[{}\[\]]|\b(?:JSON|not|none|missing|error|unavailable|couldn't|no|unable|in progress)\b/i.test(answer))
    return 'Please format the results as JSON.'
}

// Recognize only an explicit replacement whose prerequisite is complete.
// A revised request with extra qualifications goes through the model intact.
function replacement(user,answer){
  const m=revised.exec(user)
  if(!m||uncertain.test(m[2])||/不|没|暂缓|撤回|等到|放弃|推迟/.test(m[2])||
     blocked.test(answer)||!(complete.test(answer)||evidence.test(answer)))return
  const marker=m[1]
  if(answer.toLowerCase().includes(marker.toLowerCase()))return
  const item=deliverable('整理成'+marker)??deliverable(marker)
  if(item&&present(item,answer))return
  return item?.suggestion??'请给我'+marker+'。'
}

function deliverable(request){
  const text=request.replace(/^[，,:：\s]*(?:我(?:还)?需要|请帮我|请|帮我|再)?\s*/,'').replace(/[。！.!]$/,'').trim()
  let m=checklist.exec(text)
  if(m)return {suggestion:'请列出'+m[1]+'。',marker:m[1]}
  if((m=version.exec(text)))return {suggestion:'请给我'+m[1]+'。',marker:m[1]}
  if((m=translation.exec(text)))return {suggestion:'请翻译成'+m[1]+'。',marker:m[1],language:true}
  if((m=conversion.exec(text)))return {suggestion:'请整理成'+m[1]+'。',marker:m[1],format:true}
  if((m=counted.exec(text)))return {suggestion:'请列出'+m[1]+'。',marker:m[1],counted:true}
  if((m=/^(?:给我|给出|给|提供|列出)(修复建议|修改建议|修复方案|优化建议|改进方案)$/.exec(text)))
    return {suggestion:'请给出'+m[1]+'。',marker:m[1]}
  if((m=/^(?:算|算出|计算|给出)(降幅|增幅|跌幅|涨幅)(?:的)?百分比$/.exec(text)))
    return {suggestion:'请计算'+m[1]+'百分比。',marker:'%',percent:true}
  if((m=/^(?:give me|provide|show me) (?:a )?(repair|fix|migration|deployment) plan without (?:changing|modifying|editing) (?:the )?code$/i.exec(text)))
    return {suggestion:'Please provide a '+m[1]+' plan without changing the code.',marker:'plan'}
  if((m=/^(?:translate (?:it |this )?(?:to|into) |(?:i need|give me) a )(French|Spanish|German|Chinese|Japanese|English)(?: version)?$/i.exec(text)))
    return {suggestion:'Please translate it into '+m[1]+'.',marker:m[1],language:true}
  if((m=/^(?:give me |convert (?:it )?to |output (?:as )?)(JSON|CSV|Markdown)$/i.exec(text)))
    return {suggestion:'Please convert it to '+m[1]+'.',marker:m[1],format:true}
}
function present(item,answer){
  if(answer.toLowerCase().includes(item.marker.toLowerCase()))return true
  if(item.percent)return /百分之|％/.test(answer)
  if(item.counted)return /(?:^|\n)\s*(?:[-*]\s|\d+[.、]\s*)/.test(answer)
  if(item.language){
    if(/英/.test(item.marker))return /\b[a-z]{2,}(?:[ ,]+[a-z]+){2}/i.test(answer)
    if(/日/.test(item.marker))return /[\u3040-\u30ff]/.test(answer)
  }
  if(item.format)return /(?:^|\n)\s*(?:\||[-*]\s|\d+\.\s|[\[{])/m.test(answer)||/[,，].*\n.+[,，]/.test(answer)
  return false
}

function stages(user,answer){
  if(user.length<=256){
    const revisedText=replacement(user,answer)
    if(revisedText)return {requested:user,local:revisedText}
  }
  const parts=user.split(boundary).map(x=>x.trim())
  const fallback={requested:parts[1]||user}
  const ordered=plan(user,answer)
  if(ordered)return ordered
  const pending=preciseText(user,answer,parts)??nextText(user,answer,parts)
  if(pending)return {...fallback,local:pending}
  // A prohibition on editing can coexist with an explicit request for a
  // report. It never authorizes a write or cancels a condition on delivery.
  const reportOnly=parts.length===2&&/^(?:给我|给|提供|列出|给出)(?:问题清单|风险清单|修复建议|建议|修改建议)[。！.!]?$/.test(parts[1])
  const guardText=reportOnly?user.replace(/(?:^|[，,；;。])(?:(?:先别改|先别动|不要修改|不要改|别改)(?:源码|代码|文件)?|不执行修复)(?=[，,；;。])/g,'')
    .replace(/^改为只(?=检查|排查|分析|审查)/,'只'):user
  if(parts.length<2||parts.length>4||!parts[0]||user.length>256||uncertain.test(guardText)||
    /(?:不|勿|没|无须|暂缓|推迟|放弃|撤销|拒绝|尚未|未能|先等|待批准|等批准|按我的要求再)/.test(guardText)||
    blocked.test(answer))return fallback
  const finished=complete.test(answer)||evidence.test(answer)
  const completed=actions.find(([,action,proof])=>action.test(parts[0])&&proof.test(answer)&&!action.test(parts[1]))?.[0]
  if(reportOnly&&finished&&/修复|代码/.test(parts[0])&&/^给(?:我)?建议[。！.!]?$/.test(parts[1])&&!answer.includes('建议'))
    return {requested:parts[1],local:'请给出修复建议。'}
  // A later step is eligible only when each preceding deliverable is
  // explicitly present. A mere mention is insufficient to skip a stage.
  for(let i=1;i<parts.length;i++){
    const requested=parts[i].replace(/[，,；;。]\s*$/,'')
    const item=deliverable(requested)
    if(!item)return {requested,completed}
    if(!finished&&!(item.percent&&/(?:原来|之前|原为|从).*\d.*(?:现在|之后|降至|升至|到).*\d/.test(answer)))return fallback
    if(!present(item,answer))return {requested,local:item.suggestion}
    if(!new RegExp(item.marker+'[：:]\\s*[^\\s，。；：:]+').test(answer))return {requested}
  }
  return {requested:parts.at(-1),done:true}
}
module.exports={stages,constraints,conflicts}
