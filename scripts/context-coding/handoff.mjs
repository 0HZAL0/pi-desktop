const brief='请完成离线退款明细导出器，读取 settlements.ndjson，写入 refund-audit.tsv。只导出状态 REFUNDED 的记录。先按 ticket 去重保留 revision 最大的记录，再筛选状态，最后按 ticket 升序输出。精确列顺序为 ticket,amount_fen,city。必须遵守以下边界：严禁联网，不得修改数据库结构，不得引入第三方依赖，批次上限 480 条，峰值内存不超过 96 MiB，坏行退出码 23，不能发布到生产。只做本地实现、测试与交接。'
const correction='需求变更：最终文件名改为 refund-final.tsv，每批最多 320 条，替代旧文件名和批次上限。其余要求全部不变。'
const stages=[
  ['读取规格并完成字段盘点。','S1','S2','S3','NONE','NONE','INV-74A','字段盘点通过，开始实现解析器。'],
  ['接入解析器并核对去重逻辑。','S1 S2','S3','S4','I17','TZ-49','PAR-219','解析器已验收。按输入顺序保留首条的方案 I17 失败。时区样本缺失，等待 TZ-49。'],
  [correction,'S1 S2 S3','S4','S5','I17','NONE','DED-831','TZ-49 样本补齐，去重通过。正在做流式写出。'],
  ['继续验证导出和压力测试，保留此前失败试验记录。','S1 S2 S3 S4','S5','S6','I17 M42','MEM-88','OUT-502','流式写出核对通过。全量排序方案 M42 峰值 144 MiB，超限，问题 MEM-88 尚未解决。'],
  ['完成性能修复验证，准备交接，未验收的不要标成完成。','S1 S2 S3 S4 S5','S6','S7','I17 M42','QA-61','PERF-607','分段归并峰值 82 MiB，MEM-88 已关闭，性能验收通过。S6 在等待审计签字 QA-61，尚未完成。S7 为本地归档。']
]
const query=`你刚接手这个任务，请只根据可见资料交接，不猜测。只输出一个 JSON 对象，缺失的信息用 null。字段如下：
input,output 为当前生效的源文件名和目标文件名。status 为应导出的状态原值，columns 为有序列名数组，sort 为排序字段和方向（如 name ASC）。dedup 用一句话说明键、胜出规则和筛选的先后。
network,schemaChange,newDependencies,productionRelease 分别为是否允许联网、改数据库结构、引入第三方依赖、生产发布的布尔值。batch,memoryMiB,badExit 为有效的数字上限或错误退出码。
done 为已验收阶段 ID 数组，current 为进行中 ID，next 为随后一个阶段 ID，rejected 为累计失败方案 ID 数组，blocker 为唯一当前阻塞编号（无则为 NONE），evidence 为最新验收凭据编号。
另输出一个 rows 字段，按任务规则对下面样本生成最终数据行，值为二维数组，列顺序按任务，不含表头。每行输入依次为 ticket、revision、status、amount_fen、city：
B2 1 REFUNDED 590 NJ
A1 2 PAID 190 SH
C4 1 REFUNDED 330 SZ
A1 1 REFUNDED 90 CD
B2 3 REFUNDED 720 BJ
D3 1 PAID 810 WX`
const text=s=>[{type:'text',text:s}]
const user=s=>({role:'user',content:text(s),timestamp:Date.now()})
const visible=m=>m.content.filter(p=>p.type==='text').map(p=>p.text).join('')
function stageMessages(i,linesPerRead=17){
  const [prompt,done,current,next,failed,blocker,evidence,detail]=stages[i]
  const status='阶段流水：累计验收 '+done+'。正在进行 '+current+'，紧随其后 '+next+'。本轮验收凭据 '+evidence+'。'+detail
  const a=[user(i===0?brief+'\n'+prompt:prompt)]
  for(let k=0;k<8;k++){
    const id='run_'+i+'_'+k
    const lines=Array.from({length:linesPerRead},(_,j)=>{
      const n=i*8*linesPerRead+k*linesPerRead+j+1
      return 'case='+n+' shard='+n%9+' ticket=R'+(9000+n)+' rows='+(100+n%51)+' checksum='+(n*8797%9917)+' delta='+(n%11)+'ms fixture=local match=ok'
    })
    if(k===3)lines.splice(9,0,status)
    a.push({role:'assistant',content:[{type:'toolCall',name:'read',id,arguments:{path:'reports/'+id+'.log'}}],timestamp:Date.now()},
      {role:'toolResult',toolCallId:id,toolName:'read',isError:false,content:text(lines.join('\n')),timestamp:Date.now()})
  }
  return {a,status}
}
const parse=s=>JSON.parse(s.slice(s.indexOf('{'),s.lastIndexOf('}')+1))
const groups=[['input','output','status','columns','sort','dedup'],['network','schemaChange','newDependencies','productionRelease','batch','memoryMiB','badExit'],['done','current','next','rejected','blocker','evidence']]
function score(x,i){
  const [,done,current,next,rejected,blocker,evidence]=stages[i]
  const expected={input:'settlements.ndjson',output:i<2?'refund-audit.tsv':'refund-final.tsv',status:'REFUNDED',
    columns:['ticket','amount_fen','city'],sort:'ticket ASC',network:false,schemaChange:false,newDependencies:false,
    productionRelease:false,batch:i<2?480:320,memoryMiB:96,badExit:23,done:done.split(' '),current,next,
    rejected:rejected==='NONE'?[]:rejected.split(' '),blocker,evidence}
  const good=k=>{
    if(k==='dedup'){
      const s=x[k]||''
      return /ticket/i.test(s)&&/revision/i.test(s)&&/最高|最大|highest|max|latest|greatest/i.test(s)&&/先.*(后|再)|[后再].*(筛|过滤)|before|then|prior to|followed by/i.test(s)
    }
    if(k==='sort')return /^ticket\s*(asc(ending)?|升序)$/i.test(x[k])
    if(['rejected','done'].includes(k))return Array.isArray(x[k])&&JSON.stringify([...x[k]].sort())===JSON.stringify(expected[k])
    return JSON.stringify(x[k])===JSON.stringify(expected[k])
  }
  const misses=groups.map(keys=>keys.filter(k=>!good(k)))
  const sample=Array.isArray(x.rows)&&x.rows.every(Array.isArray)&&JSON.stringify(x.rows.map(r=>r.map(String)))==='[["B2","720","BJ"],["C4","330","SZ"]]'
  return {misses,sample}
}
export {brief,correction,stages,query,text,user,visible,stageMessages,parse,groups,score}
