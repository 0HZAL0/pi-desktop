const slashRules=(()=>{
  const {pinyin}=typeof module==='object'?require('pinyin-pro'):pinyinPro
  const groups=[
    ['添加',[
      ['file','文件','paperclip','添加文件或图片','附件 图片'],
      ['folder','文件夹','folder-plus','引用整个文件夹','目录'],
      ['workspace','工作区','folder-open','切换工作目录','项目'],
      ['goal','目标','target','设置长期任务目标'],
      ['plan','计划','list-checks','先制定方案，再执行','规划']
    ]],
    ['指令',[
      ['model','模型','blocks','切换当前模型','模型切换'],
      ['effort','思考强度','brain','调整推理强度','推理 思考'],
      ['permission','权限','shield-check','切换执行权限','审批'],
      ['context','上下文','circle-gauge','查看上下文用量','token'],
      ['compact','压缩','minimize-2','压缩当前上下文','上下文'],
      ['btw','旁问','message-circle-question-mark','沿用上下文，单独提问','侧聊'],
      ['fork','分支','git-fork','从当前会话创建分支'],
      ['changes','修改记录','file-diff','查看文件修改记录','变更 修改'],
      ['queue','消息队列','list-plus','管理排队消息','队列 排队'],
      ['review','审查','scan-search','审查工作区变更','代码检查'],
      ['diff','差异','git-compare','查看 Git 文件差异','git'],
      ['rewind','回退','history','选择要恢复的节点','undo 撤销'],
      ['status','状态','activity','查看当前会话配置'],
      ['init','初始化','file-plus-2','生成项目开发说明'],
      ['assistant','助手','user-round','切换当前助手'],
      ['export','导出','download','导出当前会话'],
    ]],
    ['会话与设置',[
      ['new','新建会话','plus','开始新对话','新建'],
      ['search','搜索会话','search','查找历史消息','搜索 查找'],
      ['memory','记忆','library','管理记忆与资料'],
      ['skills','技能管理','book-open','启用或停用技能','技能'],
      ['usage','使用统计','chart-column','查看模型用量','统计'],
      ['settings','设置','settings','调整会话偏好'],
      ['custom','自定义指令','square-pen','创建常用提示词','自定义'],
      ['help','帮助','circle-help','浏览指令与快捷键']
    ]]
  ]
  function index(item){
    const primary=[item.id,item.name].map(normalize)
    const keys=new Set((item.alias||'').split(' ').filter(Boolean))
    for(const name of new Set([...primary,...keys])){
      if(!/\p{Script=Han}/u.test(name))continue
      const parts=pinyin(name,{type:'array',toneType:'none'}).filter(s=>s.trim())
      keys.add(parts.join(''));keys.add(parts.map(s=>s[0]).join(''))
    }
    return {...item,primary,keys:[...keys].map(normalize)}
  }
  const commands=groups.flatMap(([group,rows])=>rows.map(([id,name,glyph,desc,alias])=>index({group,id,name,glyph,desc,alias})))
  function normalize(s){
    return s.normalize('NFKC').replace(/['’‘ʼ\u200b-\u200d\u2060\ufeff\s]/gu,'').toLowerCase()
  }
  function token(before){
    const match=before.match(/(?:^|[\s，。！？、（(])[/／]([\p{L}\p{N}_'’‘ʼ\u200b-\u200d\u2060\ufeff-]{0,100})$/u)
    return match?{start:before.length-1-match[1].length,end:before.length,q:normalize(match[1])}:null
  }
  function score(item,q){
    if(!q)return 1
    if(item.primary.includes(q))return 100
    if(item.keys.includes(q))return 95
    if(item.primary.some(k=>k.startsWith(q)))return 86
    if(item.keys.some(k=>k.startsWith(q)))return 78
    const keys=item.primary.concat(item.keys)
    if(keys.some(k=>k.includes(q)))return 65
    if(normalize(item.desc||'').includes(q))return 40
    for(const key of keys){
      let i=0
      for(const c of key)if(c===q[i])i++
      if(i===q.length)return 25
    }
    return 0
  }
  function rank(rows,q){
    return rows.map(row=>({row,score:score(row,q)})).filter(x=>x.score)
      .sort((a,b)=>b.score-a.score).map(x=>x.row)
  }
  function skill({id,title,description}){
    return index({group:'技能',skill:id,id:normalize(title).replace(/[^\p{L}\p{N}_-]/gu,'')||id,
      name:title,glyph:'book-open',desc:description})
  }
  return {commands,normalize,index,token,rank,skill}
})()
if(typeof module==='object')module.exports=slashRules
