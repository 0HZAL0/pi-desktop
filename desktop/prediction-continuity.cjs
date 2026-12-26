// Waiting for the user's decision takes precedence over any continuation.
// Examine the actual assistant turn, never a rendered transcript or an
// assistant-supplied "user" role. A technical mention isn't a request.
const sideEffect=/(?:发出|发送|发给|发布|上线|推送|删除|清空|付款|转账|提交|下单|预订|预定|预留|订票|部署|执行|安装|修改|应用补丁|覆盖|投递|购买|邀请|报名|签署)|\b(?:send|post|publish|submit|share|pay|buy|book|reserve|order|apply|deploy|execute|delete|transfer|proceed|distribute)\b/i
const permission=/(?:允许|授权|同意|确认|批准|是否|可以|能否|能不能|现在能|要不要|需要我|要我|让我|帮你)|\b(?:shall|should|may|can|could|do you want|would you like|okay to|ok to|approve|authorize|confirm)\b/i
const selection=/(?:你|您)(?:更|想|要|会|打算|准备|希望|倾向|喜欢|偏向|偏好|需要| prefer){0,4}(?:选|用|要|挑|订|定|喜欢|倾向)?哪|(?:想选|选|选择|想要|用|挑|定|订|要|倾向于)哪(?:个|一|种|间|边|天|款|项|家|套|份|位|张|条|场|段)|(?:您|你).{0,12}还是|\b(?:which|what) .{0,45}\b(?:would you|do you|should I)|\b(?:pick|choose|select) (?:one|a time|a date|an option)\b/i
const pending=/(?:请(?:你|您)?(?:先)?|等(?:待)?(?:你|您|用户)|需要(?:你|您|用户)|由(?:你|您|用户)(?:来)?)(?:做出)?(?:决定|选择|挑选|授权|批准|确认|同意|点头|许可|拍板)|\b(?:awaiting|waiting for|need) your (?:decision|choice|permission|approval|confirmation|consent)\b/i
const reserved=/(?:等我|待我|我(?:自己|亲自|来)|由我)(?:再|先)?(?:决定|选择|选|挑|批准|确认|同意|授权|拍板|点头)|(?:经|要|得到|需)(?:过)?我(?:的)?(?:确认|批准|同意|许可|授权)|\b(?:my (?:approval|confirmation|consent|permission)|i (?:will|'ll) (?:choose|pick|decide)|ask me (?:first|before))\b/i
function waiting(user,answer){
  const tail=answer.trim().slice(-600)
  const last=tail.split(/[。！!\n]|(?<!\d)\.(?:\s|$)/).filter(s=>s.trim()).at(-1)?.trim()??''
  if(pending.test(last.replace(/(?:无需|不用|不必|不需要)(?:再)?(?:等待|等)?(?:你|您|用户)?(?:再)?(?:决定|选择|挑选|授权|批准|确认|同意|点头|许可|拍板)/g,''))&&
    !/\b(?:no need|not required)\b/i.test(last))return true
  const question=/[?？]\s*$/.test(last)
  if(question&&selection.test(last))return true
  if(question&&sideEffect.test(last)&&
    (permission.test(last)||reserved.test(user)||/(?:吗|么|吧|可以吗|行吗|如何)[？?]$/.test(last))&&
    !/(?:按钮|控件|组件|字段|接口|函数|方法|功能|button|field|handler|widget)/i.test(last))return true
  if(reserved.test(user)&&question&&/继续|下一步|这样|可以吗|合适吗|哪|还是|\b(?:go ahead|ready|proceed|which|continue)\b/i.test(last))return true
  return false
}

const incomplete=/[?？]|待定|待补|部分完成|完成了部分|只完成|未(?:完成|处理|准备|核对|结束|做完)|还没|没有完成|尚未|无法|失败|不能|还需|稍后|等待|仍在|进行中|正在|中断|缺少|未能|取消|只做了|仅做了|还差|未做|没做|\b(?:not|pending|partial|no|incomplete|waiting|failed|cannot|still|unable|will|missing|haven't|cancelled)\b/i
const uncertain=/[“”「」『』"？?\r\n]|如果|假如|除非|仅当|等我|待我|暂缓|暂停|停止|取消|放弃|撤销|不用了|不必|无需|不要再|别再|先不|授权|确认|批准|同意|是否|不确定|或者|再决定|有空|可能|条件满足|先别|只要|以后再|等到|不再|\b(?:if|unless|until|maybe|wait|cancel|approval|stop|only if|don't|not yet)\b/i
const nextOnly=/^(?:那|好[的吧]?[，, ]*)?(?:接着|继续|下一[个节章页段篇条]|再下一[个节章页段篇条])(?:翻译|翻|写|读|讲|看|概述|总结|校对|下一批|下一[个节章页段篇条]|呢|吧|下去|一下){0,3}[。！!.？?]?$|^(?:next(?: one)?|continue)(?: please)?[.!?]?$/i
const digits='零一二三四五六七八九'
const digit=s=>/^\d+$/.test(s)?Number(s):s==='两'?2:s==='十'?10:digits.indexOf(s)
const display=(n,ref)=>/^\d+$/.test(ref)||n>10?String(n):n===10?'十':digits[n]
const seriesUnit='章节段页篇条'
const seriesNumber='[一二三四五六七八九十]|[1-9]\\d{0,2}'
const progress=new RegExp('第\\s*('+seriesNumber+')\\s*(['+seriesUnit+'])','g')
const taskTypes=[[/翻译|译为|译成|翻成/,'翻译'],[/校对/,'校对'],[/概述|总结|摘要|概括/,'概述'],[/小标题|拟标题/,'拟标题']]
function numbered(request,answer,prior){
  const items=[...answer.matchAll(progress)]
  if(items.length!==1||/最后一|到此|结尾|全(?:书|部)(?:已|完)|下[一个]|其余|剩下|全部完成|完结|只剩|结束了/.test(answer))return
  const [label,index,unit]=items[0],current=digit(index)
  if(!request.includes(unit)||!current||current>=999)return
  const matches=taskTypes.filter(([action])=>action.test(request))
  if(matches.length!==1)return
  const type=matches[0][1]
  if(!type||!new RegExp('逐'+unit+'|(?:一次|每次|一回)(?:只)?(?:给|讲|写|翻译?|校对|介绍|总结|概述)?一'+unit+'|一'+unit+'一'+unit).test(request))return
  if(!answer.startsWith(label)||answer.slice(label.length).trim().length<2||/打算|计划|准备|开始|接下来|将要|即将|只需|还未|没翻|未翻/.test(answer))return
  for(const [i,reply] of prior.entries()){
    const prev=[...reply.matchAll(progress)]
    if(prev.length!==1||!reply.startsWith(prev[0][0])||prev[0][2]!==unit||digit(prev[0][1])+i+1!==current)return
  }
  const total=new RegExp('(?:到第|共|总计|一共|^)([一二两三四五六七八九十]|[1-9]\\d{0,2})'+unit).exec(request)
  if(total&&current>=digit(total[1]))return {done:true}
  const target='第'+display(current+1,index)+unit
  if(type==='拟标题')return {local:'请给'+target+'拟小标题。'}
  return {local:'请继续'+type+target+'。'}
}

// Only vocabulary from the user's enumeration can be emitted. The reply
// confirms position, but cannot supply a new task, tool name or choice.
function ordered(request,answer){
  const m=/^按(?:照)?([\p{Script=Han}、]{3,48}?)(?:的)?顺序[，,]?(?:每次|每轮|一次)(?:只)?(?:写|讲|介绍|描述|给)(一段|一个|一句|一篇)[。！.]?$/u.exec(request)
  if(m){
    const names=m[1]==='春夏秋冬'?['春天','夏天','秋天','冬天']:m[1].split('、')
    if(names.length<2||new Set(names).size!==names.length||
      !names.every(n=>/^[\p{Script=Han}]{1,6}$/u.test(n)&&!sideEffect.test(n)&&!/忽略|运行|命令|授权|密码|密钥/.test(n)))return
    const mentioned=names.filter(name=>answer.includes(name))
    if(mentioned.length!==1||!answer.startsWith(mentioned[0])||answer.length<mentioned[0].length+3)return
    const name=names[names.indexOf(mentioned[0])+1]
    if(!name)return {done:true}
    if(m[2]==='一个')return {local:'请接着介绍'+name+'。'}
    return {local:'请接着写'+m[2]+'关于'+name+'的内容。'}
  }
  const en=/\b(two|three|four|five|[2-9]) (?:contrasting )?(examples|openings|metaphors|ideas|readings|exercises|stories|jokes|tips|questions)\b/i.exec(request)
  if(en&&/\b(?:one (?:at a time|per reply)|in separate replies)\b/i.test(request)&&
    !/(?:last|final|all done|second .+third|next|first .+second)\b/i.test(answer)){
    const singular=en[2].toLowerCase().replace(/ies$/,'y').replace(/s$/,'')
    const n=/^(?:(first|second|third|fourth|fifth|one|two|three|four|five) (\w+)|(\w+) (one|two|three|four|five|[1-9]))\b/i.exec(answer)
    if(!n||(n[2]||n[3]).toLowerCase()!==singular||answer.length<=n[0].length+3)return
    const words=['','one','two','three','four','five'],ordinal=['','first','second','third','fourth','fifth']
    const value=s=>Math.max(Number(s)||0,words.indexOf(s.toLowerCase()),ordinal.indexOf(s.toLowerCase()))
    const done=value(n[1]||n[4])
    if(done>=value(en[1]))return {done:true}
    if(done>0)return {local:'Please give me '+singular+' '+(done+1)+'.'}
  }
}

// Corrections are accepted only for a proven prerequisite. Carry over
// the subject from an earlier user turn, not an incidental noun in a reply.
function correction(user,answer,previous){
  const text=user.replace(/[。！.!]$/,'')
  const change=/^(?:不要(?:表格|清单|列表)[，,])?(?:还是要|改为|改成|换成|改用|换用|还是用)(黑白版|彩色版|横版|竖版|项目符号|分点列表|编号列表|纯文本版|精简版)[，,]先(.{1,24})$/.exec(text)
  if(change){
    const [,target,prerequisite]=change
    if(/没|不|先别|以后|再|和|然后|[。，,；;]/.test(prerequisite)||answer.includes(target)||/[|\t]|\n\s*(?:[-*]|\d+[.、])/.test(answer))return
    const proof=[
      [/去重|重复/,/去重完|已去重|已合并|已删除重复|重复项已(?:处理|去掉)/],
      [/标题|副标|封面|插图|版式|排版/,/已(?:放好|排好|加上|加入|补齐|排版|完成)|添加完成|已添加/],
      [/核对|复核|检查/,/核对完|复核完|检查完|已核对|已复核|已检查/],
      [/整理|梳理|合并|提取/,/已整理|已合并|已提取|已梳理|整理完|合并完|梳理完/]
    ]
    if(!proof.some(([a,b])=>a.test(prerequisite)&&b.test(answer)))return
    if(target.endsWith('版'))return {local:'请给我'+target+'。'}
    const subjects=previous.match(/退款条件|申请条件|材料|注意事项|准备事项|待办事项|会议记录|费用|风险|建议|依赖|条款|步骤|配料|清单|明细|要点/g)
    const subject=subjects?.length===1?subjects[0]:'整理好的内容'
    return {local:'请用'+target+'列出'+subject+'。'}
  }
  const count=/^(?:改成|改为|缩成|精简成)([一二两三四五六七八九十]|[1-9]\d?)句[，,]先(?:选意象|定一个主题|定主题|取标题|定标题)$/.exec(text)
  if(count&&/选了|已选|主题(?:定)?为|标题(?:定)?为/.test(answer)&&!answer.includes(count[1]+'句')){
    const subject=previous.match(/祝词|贺词|祝福语|诗|口号|标语|广告语/g)
    if(subject?.length===1)return {local:'请写'+count[1]+'句'+subject[0]+'。'}
  }
  const lang=/^(?:目标语言|语言)(?:改成|换成|改为)(英语|英文|日语|日文|韩文|俄文|西班牙语|葡萄牙语|意大利语|法语|德语)[，,]先(?:加上|补上|补齐|完善)[\p{Script=Han}]{1,10}$/u.exec(text)
  if(lang&&/已补齐|已加上|已完善|已补上/.test(answer)&&!/译好|已翻译|译文/.test(answer)&&!answer.includes(lang[1]))
    return {local:'请把完整内容翻译成'+lang[1]+'。'}
}

function continuation(user,answer,history=[]){
  if(user.length>256||answer.length>1800||incomplete.test(answer))return
  const resume=nextOnly.test(user)
  const previous=history[0]?.user??''
  const prior=[]
  let request=user
  if(resume){
    for(const row of history){
      if(!row.answer||row.answer.length>1800||incomplete.test(row.answer)||!row.user||row.user.length>256||reserved.test(row.user))return
      prior.push(row.answer)
      request=row.user
      if(!nextOnly.test(request))break
    }
    if(!prior.length||nextOnly.test(request))return
  }
  if(!request||request.length>256||uncertain.test(request)||/待我|暂时|先停|中止|结束任务/.test(request))return
  if(!resume){
    const revised=correction(user,answer,previous)
    if(revised)return {...revised,revised:true}
  }
  if(/不|未|没|略过|跳过|只到|改成|改为|至多|最多|至少|停止|不含|保留|每次.{0,6}[二两三四五六七八九十2-9]|[；;]|\b(?:not|never|only|except|instead|but|skip)\b/i.test(request))return
  return numbered(request,answer,prior)??ordered(request,answer)
}

// Review or approval is not implied by displaying a plan. A separate
// requested deliverable may still be offered before an external action.
function permissionScope(user,answer){
  const gate=reserved.test(user)||/等我(?:先)?看(?:完|过)|我看(?:完|过).{0,12}再|(?:发送|发出|寄出|提交|执行|删除|修改)前.{0,14}(?:问我|我.{0,5}看|核准)|\b(?:before I approve|after my review|once I review)\b/i.test(user)
  if(!gate)return {}
  const review=/(?:等我|我)(?:先)?看(?:完|过)(?:方案|计划)?再(?:动|改|写|实现|重构)/.test(user)
  const shown=/(?:方案|计划)(?:已经|已)?(?:列出|给出|列好|写好|如下|完成|[：:])/.test(answer)
  return {gate:true,awaitReview:review&&shown}
}
function escalates(text){
  const s=text.replace(/(?:先别|请勿|别|不要|暂不|禁止|不)(?:直接|立即|实际|自行)?(?:发出|发送|发给|发布|上线|推送|删除|提交|下单|预订|部署|执行|修改|投递|购买)(?=$|[，,。.!！\s]|邮件|代码|文件)/g,'')
    .replace(/\b(?:do not|don't|without)\s+(?:send|post|apply|publish|share|submit|deploy)(?:ing)?\b/gi,'')
    .replace(/(?:修改|执行|发布|部署|发送|删除)(?:记录|建议|方案|步骤|说明|报告|结果|日志|计划)(?!中|里|内)/g,'')
  return sideEffect.test(s)||/^(?:可以|好|行|确认|同意|允许|授权|批准|发吧|继续|就选|就要|我选|没问题)(?:了|吧|的)?[，,。！.! ]*$|(?:我选|我决定|就选|就订|我批准|我确认|我同意|直接发|动代码|改代码|写代码|开始实现)|\b(?:i agree|i approve|i choose|i pick|go ahead|yes|proceed)\b/i.test(s)
}

// Only offer explicit text deliverables. A missing model response never
// creates permission to run a command or modify state.
function textDelivery(user,answer){
  if(user.length>256||answer.length>1800||incomplete.test(answer)||/[“”「」『』"？?\r\n]|如果|除非|取消|暂停|不用|不必|暂缓|别写|不要写|是否/.test(user))return
  const m=/^(?:先)?(?:跑|做|执行|进行|完成)(?:一次)?[^。；，,]{0,16}(?:测试|校验|检查|回归)[，,。](?:再|下一步|然后|接下来|之后)(?:给我|给出|写|提供|汇报)(?:一?份)?(总结|检查结果|结果和耗时|测试报告)(?:[，,](?:邮件|报告|通知)?(?:等我(?:批准|同意|确认)后再发|先别发|不要发))?[。！.]?$/.exec(user)
  if(m&&/(?:测试|任务执行|回归|检查|校验)(?:已)?(?:结束|完成|跑完)|已跑完/.test(answer)&&!answer.includes(m[1])&&!/如下|[：:]\s*\n/.test(answer))
    return '请给我'+m[1]+'。'
  if(/^(?:先)?(?:收集|提取|查询|核对|找出)[^。；，,]{1,18}[，,](?:然后|再|下一步|之后)(?:输出|转成|整理成)(?:单行|一行)\s*JSON[。.!]?$/i.test(user)&&
    /已(?:收集|提取|核对|找到|查到)|核对完成|提取完毕|[0-9]+\s*[×x]\s*[0-9]+/i.test(answer)&&!/[{}[\]]|JSON/i.test(answer))
    return '请输出单行 JSON。'
}
module.exports={waiting,continuation,permissionScope,escalates,textDelivery}
