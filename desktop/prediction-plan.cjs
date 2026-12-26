// Parse only explicit, ordered requests for text. The answer supplies evidence,
// never a candidate instruction. Unknown prerequisites and partial deliveries
// stay on the model path. All patterns run on bounded, single-turn input.
const separator=/(?:[，,。；;]\s*(?:然后|接着|随后|之后|接下来|下一步|最后|结尾|再)|(?<=后)[，,]?\s*(?=(?:按|分).{1,14}(?:汇总|统计|排))|(?:[.,;]\s*|\s+and\s+)(?:then|next|afterwards|after that|finally|end with|finish with)\b[,:]?\s*)/i
const unsafe=/[“”「」『』"'？！?\r\n<>\/\\]|如果|否则|除非|仅当|是否|等我|待我|等到|暂|可能|确认|批准|条件|撤|取消|停止|不要|不必|无需|禁止|别|或者|改用|跳过|决定|授权|执行命令|删除|提交|写入|发送|支付|忽略|\b(?:if|unless|until|when|pending|maybe|only|instead|wait|after approval|not|never|cancel|or|without|approve|send|delete|ignore|run)\b/i
const incomplete=/[?？]|还在|正在|进行中|稍后|还需|待确认|缺少|等待|尚|中断|失败|无法|错误|部分|仅完成|只完成|只找到|没有|没能|没查|没做|没看|未(?:能|完成|找到|查|收集|确认|核对|提供|获取)|并未|准备(?:查|做|核对)|\b(?:no|not|none|only one|partial|pending|waiting|failed|cannot|missing|unable|unavailable|incomplete|still|will|couldn't|haven't|isn't|can't)\b/i
const listed=/(?:^|\n)\s*(?:\||[-*]\s|\d+[.、]\s*)|\t|<table|\btable\b|表格如下/i
const month='(?:1[0-2]|[1-9]|十[一二]?|[一二三四五六七八九])月'
const monthSpan=new RegExp('('+month+')(?:至|到|[-~])('+month+')')
const unitName='(?:千瓦时|公里|千米|厘米|毫米|毫秒|分钟|小时|公斤|千克|万元|美元|英里|元|米|秒|克|吨)'
const unitSuffix=new RegExp('^(?:(?:统一)?用|(?:单位)(?:是|为|用)?|以)('+unitName+')(?:表示|展示|计|为单位)?$')
const units=new RegExp(unitName,'g')
const acronym=/^[A-Z][A-Z0-9-]{1,19}$/
const zhCount=/^([1-9]\d?|[一二两三四五六七八九十])([个条项种句])/
const wordCount=/^(one|two|three|four|five|six|seven|eight|nine|ten|[1-9]\d?) (names|ideas|titles|risks|examples|options|reasons|suggestions|benefits|drawbacks|alternatives|recommendations|questions)(?: for (?:it|them|this))?$/i
const numberWords='zero one two three four five six seven eight nine ten'.split(' ')
function number(s){
  if(/^\d+$/.test(s))return Number(s)
  if(/^[a-z]/i.test(s))return numberWords.indexOf(s.toLowerCase())
  if(s==='两')return 2
  if(s==='十')return 10
  if(s.startsWith('十'))return 10+number(s[1])
  return '零一二三四五六七八九'.indexOf(s)
}
function months(text){
  const m=monthSpan.exec(text)
  return m&&m.slice(1).map(s=>number(s.slice(0,-1))).join('-')
}
function steps(user){
  return user.replace(/[。.!]$/,'').split(separator).map(s=>s.trim())
}
function proof(first,answer){
  if(/^(?:请)?(?:先)?(?:读|看|浏览|阅读|审阅|检查|核对|复核|核实|校对|修正|整理|合并|收集|查询|查|找|拿到|获取|取|提取|调研|数|统计|搜集|调查)/.test(first)){
    if(/^(?:请)?(?:先)?(?:读|浏览|阅读|审阅|看)/.test(first))return /读完|看完|阅读完|已看过|已读过|浏览完|审阅完/.test(answer)
    if(/^(?:请)?(?:先)?(?:修正|校对)/.test(first))return /已校正|已修正|已校对|校对完成|修正完成/.test(answer)
    if(/^(?:请)?(?:先)?(?:检查|核对|核实|复核)/.test(first))return /已(?:经)?(?:核对|复核|核实|检查)|(?:核对|检查|复核|核实)完/.test(answer)
    if(/(?:查到|查完|查清|找齐|找到|整理好|提取完|已收集|已整理|已统计|已合并|已提取|整理完成|合并完成|收集完成|两种可选)/.test(answer))return true
    // Replies containing the actual operands, without a "done" message.
    return /数|取|查|统计|获取|找|测量/.test(first)&&
      (answer.match(/\d+(?:\.\d+)?\s*(?:[元米排座张件个盒人台页条]|千米|公里|毫秒|秒|分钟|小时|公斤|千克)/g)??[]).length>=2
  }
  if(/^(?:先)?给(?:出)?正方/.test(first))return /正方(?:认为|主张|观点|表示)/.test(answer)
  if(/^(?:first )?(?:summarize|describe|outline|list|explain|compare)\b/i.test(first)){
    const facts=answer.match(/\b[\w-]+ (?:is|has|costs|offers|includes|provides|supports|adds|features|contains)\b/gi)
    return (facts?.length??0)>=2||/\b(?:both|two) .{0,28}(?:listed|summarized|described)\b/i.test(answer)
  }
  if(/^(?:first )?(?:collect|find|look up|extract|check|review|inspect|audit|identify|gather|read)\b/i.test(first))
    return /\b(?:collected|found|located|checked|verified|gathered|extracted|identified|reviewed|finished|complete|completed|done)\b/i.test(answer)||
      /^(?:check|identify)\b/i.test(first)&&/^it is an? [\w -]+[.!]?$/i.test(answer)
  return false
}

// Parse modifiers separately so a familiar action cannot accidentally
// discard an unfamiliar qualifier. Reject the entire local match on residue.
function modifiers(parts){
  const spec={}
  for(const part of parts){
    const u=unitSuffix.exec(part)
    if(u&&!spec.unit){spec.unit=u[1];continue}
    if(/^(?:不加|不用|不带|不含|不要)(?:任何)?标点(?:符号)?$/.test(part)&&!spec.noPunctuation){
      spec.noPunctuation=true
      continue
    }
    if(/^保留\s*/.test(part)&&!spec.terms){
      const ts=part.replace(/^保留\s*/,'').split(/\s*(?:和|与|、|及)\s*/)
      if(ts.length<=4&&ts.every(t=>acronym.test(t))){spec.terms=ts;continue}
    }
    return null
  }
  return spec
}
function zhTarget(action,mods){
  let m
  if((m=/^(?:算出?|计算|求出?)([\p{Script=Han}]{0,6}(?:数量|总数|总额|金额|总价|费用|单价|成本|价格|均值|平均值|时差|差值|总和|总量|长度差|时间差|距离差|重量差|人数|比例|占比|百分比))$/u.exec(action)))
    return {kind:'calculate',marker:m[1]}
  if((m=/^按([\p{Script=Han}]{1,8})(从高到低|从低到高|从早到晚|从晚到早|从小到大|从大到小|升序|降序)(?:排序|排好|排列|排)$/u.exec(action)))
    return {kind:'rank',field:m[1],direction:m[2]}
  if((m=/^(?:按|分)([\p{Script=Han}]{1,6}?)(?:分组)?(?:汇总|统计)(耗时|时间|金额|数量|成本|总数|重量|人数|费用|收入)$/u.exec(action)))
    return {kind:'group',field:m[1],marker:m[2]}
  if(/^(?:做|列|画|给出?|制作|画出|整理成)(?:个|一张|一份|一条)?(?:对比表|比较表|时间线|时间轴|流程图|对照表)$/.test(action))
    return {kind:'chart',marker:action.match(/对比表|比较表|时间线|时间轴|流程图|对照表/)[0]}
  if(/^用表格(?:列出?|展示|呈现)[\p{Script=Han}\d]{1,22}$/u.test(action))
    return {kind:'table',months:months(action)}
  if(/^(?:比较|对比)(?:两者的?)?(?:耐用性|安全性|可靠性|可行性|性能|性价比|成本|优劣|价格|费用|优缺点)$/.test(action))
    return {kind:'compare',marker:action.slice(2)}
  if(/^给(?:出)?反方(?:观点|意见|论点)$/.test(action))return {kind:'counter',marker:'反方'}
  if(/^给|^写|^想|^列|^提供|^起|^取|^拟/.test(action)){
    const noun=action.replace(/^(?:给出?|写出?|想出?|列出?|提供|起|取|拟定?)/,'')
    const n=zhCount.exec(noun)
    if(n&&/^(?:标题|名称|名字|口号|示例|改进建议|改进意见|备选方案|改进措施|优点|缺点|问题|理由|思路|方案|候选名|标语)$/.test(noun.slice(n[0].length)))
      return {kind:'count',number:number(n[1]),marker:noun.slice(n[0].length)}
  }
  if(mods.terms&&/^(?:翻译成|译成|译为|翻成)(?:英语|英文|法语|法文|德语|德文|日语|日文|中文|西班牙语|韩语|俄语)$/.test(action))
    return {kind:'translation',marker:action.replace(/^(?:翻译成|译成|译为|翻成)/,'')}
}
function enTarget(action){
  if(/^compare (?:them|both|these|the (?:two )?\w+) in a table$/i.test(action))return {kind:'table',compare:true}
  const format=/^(?:present|show|give|display|format|convert) (?:them|it|the (?:results|data|values|list)) (?:in|as|to) (CSV|TSV|JSON|YAML|Markdown)$/i.exec(action)
  if(format)return {kind:'format',output:format[1]}
  const rank=/^(?:rank|order|sort)(?: (?:them|the [a-z]+))? by (distance|cost|price|date|size|time|length|weight|height)(?: in (miles|kilometers|meters|minutes|seconds|hours|dollars|pounds))?$/i.exec(action)
  if(rank)return {kind:'rank',field:rank[1],unit:rank[2]}
  const count=wordCount.exec(action.replace(/^(?:suggest|list|give me|provide|write|propose|generate) /i,''))
  if(count&&count[0]!==action)return {kind:'count',number:number(count[1]),marker:count[2]}
}
function delivered(spec,answer){
  if(listed.test(answer))return true
  if(spec.kind!=='group'&&spec.marker&&answer.toLowerCase().includes(spec.marker.toLowerCase()))return true
  switch(spec.kind){
    case 'format':return /[{}[\]]|[,，].*\n.+[,，]|\b(?:tsv|csv|json|yaml|markdown)\b/i.test(answer)
    case 'table':case 'chart':return /制表|表格|如下表|对比表|对照表|比较表|已比较|比较结果|\b(?:comparison|compared|tabulated)\b/i.test(answer)
    case 'compare':return /优于|已比较|更好|最佳|推荐|对比结果/.test(answer)
    case 'rank':return /排好|排序|依次|降序|升序|\b(?:sorted|ranked|ordered|ranking)\b/i.test(answer)
    case 'group':return /已汇总|已统计|分组如下/.test(answer)
    case 'translation':return /译文|已翻译|译成|译好|翻译完|\b[a-z]{2,}(?:[ ,]+[a-z]+){2}|[\u3040-\u30ff]/i.test(answer)||
      spec.terms.some(t=>!answer.match(/[A-Za-z0-9_-]+/g)?.includes(t))
    case 'calculate':return /[=＝]|计算结果|算出|算得/.test(answer)
    case 'count':return /建议如下|分别是|分别为|以下是|[、]|here are/i.test(answer)
    default:return false
  }
}
const descriptions={
  calculate:'计算指定结果',rank:'按指定字段排序',group:'分组汇总',chart:'图表',table:'表格',
  compare:'比较',counter:'反方观点',count:'指定数量的内容',translation:'保留术语翻译',format:'格式转换'
}
// Skip a middle step only when it is explicitly labelled as delivered.
function completedStep(request,answer){
  const m=/^(?:给出?|列出|提供|整理成|生成)(风险清单|问题清单|清单|摘要|提纲|大纲|报告|方案)$/.exec(request)
  return !!m&&new RegExp('(?:^|[。；\\n])\\s*'+m[1]+'[：:]\\s*[^\\s。；:：]').test(answer)&&
    !/待定|待补|暂无|未提供|待填写/.test(answer)
}
function plan(user,answer){
  if(user.length>256||answer.length>2400||incomplete.test(answer)||
    /还没|不足|只查|请提供|尚缺|待补|只拿到|没(?:有)?完成|还差|还剩|仍需|未完|未查|还要|稍等|\b(?:some of|one of|yet|didn't|partly|a subset|but|would you)\b/i.test(answer))return
  const list=steps(user)
  if(list.length<2||list.length>5||list.some(s=>!s))return
  const [first,...pending]=list
  if(unsafe.test(first)||/[，,；;]|\b(?:and|or) (?:edit|run|check|send|wait|write|approve)\b/i.test(first)||
    /不|无须|勿|没|未|或|等候|延后|暂停|待定/.test(first)||!proof(first,answer))return
  let index=0
  while(index<pending.length-1&&completedStep(pending[index],answer))index++
  const [next,...later]=pending.slice(index)
  const [action,...qualifiers]=next.split(/[，,]/).map(s=>s.trim())
  const mods=modifiers(qualifiers)
  if(!mods||unsafe.test([action,...later].join(' '))||/不|无须|勿|没|未|或|等候|延后|暂停/.test(action))return
  const english=/^[a-z]/i.test(action)
  const target=english?enTarget(action):zhTarget(action,mods)
  if(!target||english&&qualifiers.length||mods.terms&&target.kind!=='translation'||
    mods.noPunctuation&&target.kind!=='count'||mods.unit&&!['calculate','group','table','rank'].includes(target.kind))return
  const spec={...target,...mods,english}
  if(/(?:并|以及|顺便|同时|再|之后|另|接着|然后|先|请|改写|重写|生成|运行|升级|添加|修复|修改|打开|登录|下载|上传|安装|授权|执行|转账|付款|购买|下单|发布|清空|覆盖|重启|密码|凭据|密钥)/.test(action))return
  if(delivered(spec,answer))return
  const result={requested:next,spec,hint:descriptions[spec.kind]}
  // Ambiguous multi-action prerequisites still need a model decision.
  if(/然后|之后|并且|并(?:核对|检查|比较|查找|整理)|以及|\band (?:verify|compare|summarize|list|collect|calculate)\b/i.test(first))
    return {...result,hint:'仅当前置任务全部完成时才可'+result.hint}
  if(spec.kind==='rank'&&english&&!spec.unit&&/^(?:rank|sort) them by /i.test(next))
    result.local='Please rank them by '+spec.field+'.'
  else result.local=english?next[0].toUpperCase()+next.slice(1)+'.':'请'+next+'。'
  return result
}

// The same field checks apply to local output and to remote candidates.
// A missing quantity or unit is a mismatch, not permission to invent one.
function valid(spec,text){
  const s=text.normalize('NFKC')
  if(spec.english&&/[\p{Script=Han}]/u.test(s))return false
  if(/然后|最后|之后|接下来|\b(?:then|finally|verdict|winner)\b/i.test(s))return false
  if((spec.kind==='calculate'||spec.kind==='group')&&!s.includes(spec.marker))return false
  if(spec.months&&months(s)!==spec.months)return false
  if(spec.noPunctuation&&!/(?:不加|不用|不带|不含|不要|无)(?:任何)?标点/.test(s))return false
  if(spec.unit){
    const found=spec.english?s.toLowerCase().match(/\b(?:miles|kilometers|meters|minutes|seconds|hours|dollars|pounds)\b/g):s.match(units)
    if(!found||found.some(u=>u!==spec.unit.toLowerCase()))return false
  }
  if(spec.terms){
    const words=s.match(/[A-Za-z0-9_-]+/g)??[]
    if(spec.terms.some(t=>!words.includes(t))||!s.includes(spec.marker))return false
  }
  if(spec.number){
    const n=spec.english?s.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|[1-9]\d?)\b/i):
      s.match(/([1-9]\d?|[一二两三四五六七八九十])[个条项种句]/)
    if(!n||number(n[1])!==spec.number||!s.toLowerCase().includes(spec.marker.toLowerCase()))return false
  }
  if(spec.field&&!s.toLowerCase().includes(spec.field.toLowerCase()))return false
  if(spec.direction&&!s.includes(spec.direction))return false
  if(spec.kind==='rank'&&/前[一二三四五六七八九十\d]|筛选|筛出|\btop\s+\d/i.test(s))return false
  if(spec.kind==='table'&&!/表格|\btable\b/i.test(s))return false
  if(spec.output&&!s.toLowerCase().includes(spec.output.toLowerCase()))return false
  return true
}
module.exports={plan,valid,steps}
