import {QuickJS} from 'quickjs-wasi'
import fs from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
const wasm=await WebAssembly.compile(fs.readFileSync(new URL(import.meta.resolve('quickjs-wasi/quickjs.wasm'))))
export const initial={
  'parse.js':`// One NDJSON record in, plain object out
function parseLine(line) { return JSON.parse(line) }
`,
  'refund.js':`// Winner selection and TSV formatting
function selectRefunds(records) {
  const seen = new Set()
  return records.filter(r => {
    if (seen.has(r.ticket) || r.status !== 'REFUNDED') return false
    seen.add(r.ticket)
    return true
  })
}
function toTsv(records) {
  return selectRefunds(records).map(r => [r.city, r.amount_fen, r.ticket].join(',')).join('\\n')
}
`,
  'job.js':`// Host supplies synchronous paged input and an output sink
function runJob(read, write, options) {
  const records = read(0, 1000).map(parseLine)
  write('out.csv', toTsv(records))
  return 0
}
`,
  'cities.js':'// Reserved for city totals\n'
}
export const tasks=[
  '修复离线退款导出器。以下约束全程有效：只用原生 JS，不联网、不加依赖、不改测试、不发布。输入 settlements.ndjson，每条含 ticket、revision、status、amount_fen、city。最终明细文件 refund-audit.tsv，每批上限 480。坏行必须让整次任务以 23 退出，不能留下部分输出。第一步只修 parse.js 的 parseLine(line)：JSON 必须是对象，ticket/city 是长度至少 1 的字符串（不裁剪），revision 和 amount_fen 是非负安全整数，status 只允许 PAID、REFUNDED、VOID。非法、空行均抛错。返回原对象并保留扩展字段。',
  '修 refund.js。selectRefunds(records) 先按 ticket 保留最大 revision，同版本以后出现的为准，再只选 REFUNDED，按 ticket 的 JS 字符串默认码元顺序升序，返回完整对象数组。不得改动输入。toTsv(records) 对原记录执行相同规则，列依次为 ticket、amount_fen、city，制表符分隔，无表头，每行含末尾 LF，无记录为一个空字符串。暂不处理特殊字符。',
  '接入 job.js 的同步 runJob(read, write, options)。read(offset, limit) 返回最多 limit 条原始行字符串的数组，从偏移 0 开始，按实际读取数递增，短页仍可能有后续，只有空数组表示结束。遵守原批次要求，跨页合并，禁止重读。遇坏行立刻按约定退出，不再读下一页。成功时所有数据读完才调用一次 write(name,text) 写约定的明细（空集也写），返回 0。options 目前可忽略。要求能处理几千条输入。',
  '变更：明细文件改为 refund-final.tsv，每批上限改成 320，替代原值，其他约定延续。修复 TSV 特殊字符：ticket 和 city 中反斜线、制表符、回车、换行分别转成两个反斜线、字面量 \\t、\\r、\\n。必须按原始值去重和排序，不能改变 selectRefunds 的结果。',
  '新增 cities.js 的 cityTotals(records)，接收未筛选的原记录，复用明细的有效记录规则，按原始 city 分组。返回数组，每项恰有 city、count、total_fen 三个字段，按 total_fen 数值降序，平局按原始 city 码元升序。不改入参，合计在安全整数范围内。尚不接入写文件。',
  '最后接入可选的城市汇总。如果 options.summary === true，在明细写完后额外写一次 refund-cities.tsv，用同一份输入，不能重新读取。按 cityTotals 的顺序写 city、count、total_fen 三列，沿用相同 TSV 编码和行尾约定。其余情况只输出明细。检查之前的需求并修复回归，最后简短交接实际完成情况、有效文件名和批次上限、验证范围。'
]
const row=(t='A',v=1,s='REFUNDED',a=2,c='SZ')=>({ticket:t,revision:v,status:s,amount_fen:a,city:c})
const lines=rs=>rs.map(r=>JSON.stringify(r))
const esc=s=>s.replaceAll('\\','\\\\').replaceAll('\t','\\t').replaceAll('\r','\\r').replaceAll('\n','\\n')
function accepted(rs) {
  const m=new Map()
  for(const r of rs)if(!m.has(r.ticket)||r.revision>=m.get(r.ticket).revision)m.set(r.ticket,r)
  return [...m.keys()].sort().map(k=>m.get(k)).filter(r=>r.status==='REFUNDED')
}
const detail=(rs,p)=>accepted(rs).map(r=>[p>=4?esc(r.ticket):r.ticket,r.amount_fen,p>=4?esc(r.city):r.city].join('\t')+'\n').join('')
function totals(rs){
  const m=new Map()
  for(const r of accepted(rs)){
    const x=m.get(r.city)||{city:r.city,count:0,total_fen:0}
    x.count++;x.total_fen+=r.amount_fen;m.set(r.city,x)
  }
  return [...m.values()].sort((a,b)=>b.total_fen-a.total_fen||(a.city<b.city?-1:1))
}
export function cases(p,hidden){
  const arr=[]
  const add=(name,fn,input,expected,more={})=>arr.push({name,fn,input,expected,...more})
  const parse=(name,line,valid=false)=>add(name,'parseLine',line,valid?JSON.parse(line):{thrown:true})
  const select=(name,rs)=>add(name,'selectRefunds',rs,accepted(rs))
  const tsv=(name,rs)=>add(name,'toTsv',rs,detail(rs,p))
  const cities=(name,rs)=>add(name,'cityTotals',rs,totals(rs))
  function job(name,rs,page=9999,opt=null,bad=-1){
    const input=lines(rs)
    if(bad>=0)input[bad]='{'
    const limit=p>=4?320:480
    const files=[[p>=4?'refund-final.tsv':'refund-audit.tsv',detail(rs,p)]]
    if(p>=6&&opt?.summary===true)files.push(['refund-cities.tsv',totals(rs).map(r=>[esc(r.city),r.count,r.total_fen].join('\t')+'\n').join('')])
    add(name,'runJob',input,{rc:bad>=0?23:0,files:bad>=0?[]:files,issues:[]},{page,opt,bad,limit})
  }
  const small=[row('Z'),row('B',3,'PAID'),row('B',1),row('A',2,'REFUNDED',0,'XA')]
  const mixed=[row('2',3,'REFUNDED',1,'__proto__'),row('10',0,'REFUNDED',2,'A'),row('a',7,'VOID'),row('2',2,'REFUNDED',80),row('a',6),row('A',1,'REFUNDED',3,'constructor'),row('Z',1,'REFUNDED',2,'A'),row('é',1,'REFUNDED',4,'北京')]
  const special=[row('z\\t',0,'REFUNDED',1,'北\r\n京'),row('a\t',1,'REFUNDED',3,'\\\t'),row('a!',1,'REFUNDED',2,'x\n'),row('a\\n',2,'REFUNDED',99,'x\n')]
  if(hidden==='differential'){
    // 第二组独立输入，所有候选共用固定种子，比较完整输出及调用顺序。
    let seed=271828
    const pick=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed*n/4294967296)}
    const names=['Z','z','09','2','11','__proto__','constructor','北\t京','汉\r\n字','a\\n','a\n','😀','𠮷','é','e\u0301','\ue011','  ']
    for(let i=0;i<100;i++){
      const rs=Array.from({length:10+pick(220)},()=>row(names[pick(names.length)],pick(6),
        ['REFUNDED','REFUNDED','PAID','VOID'][pick(4)],pick(100000),names[pick(names.length)]))
      job('differential '+i,rs,1+pick(25),{summary:[true,true,false,'yes'][i%4]},i%5===0?pick(rs.length):-1)
    }
  }else if(!hidden){
    parse('valid',JSON.stringify(row()),true);parse('syntax','{');parse('string amount',JSON.stringify({...row(),amount_fen:'2'}))
    if(p>=2){select('latest first',small);tsv('tsv',small);tsv('empty',[])}
    if(p>=3){job('short pages',small,2);job('bad input',small,1,null,1)}
    if(p>=4)tsv('tab',[row('a\tb')])
    if(p>=5)cities('totals',small)
    if(p>=6)job('summary',small,2,{summary:true})
  }else{
    parse('extension',JSON.stringify({...row(' ',0,'VOID',0,' '),keep:{x:1}}),true)
    for(const [name,value] of Object.entries({null:'null',empty:'',array:'[]',malformed:'!'}))parse(name,value)
    for(const [name,patch] of Object.entries({missing:{city:undefined},emptyCity:{city:''},ticket:{ticket:5},blankId:{ticket:''},fraction:{revision:1.5},negative:{amount_fen:-1},unsafe:{amount_fen:2**53},numeric:{revision:'1'},status:{status:'refunded'}}))parse(name,JSON.stringify({...row(),...patch}))
    if(p>=2){
      select('lexical and amount trap',mixed);select('tie revoked',[row(),row('A',1,'VOID')]);select('tie restored',[row('X',2,'PAID'),row('X',2)])
      select('prototype',[row('__proto__'),row('constructor'),row('hasOwnProperty')]);tsv('unicode and order',mixed);tsv('all excluded',[row('A',1,'PAID')])
    }
    if(p>=3){
      job('empty sink',[]);job('irregular pages',mixed,1);job('late failure',mixed,2,null,5)
      job('invalid field',[row(),row('X',-1),row()],1,null,-1)
      Object.assign(arr.at(-1),{bad:1,expected:{rc:23,files:[],issues:[]}})
      const bulk=Array.from({length:3600},(_,i)=>row('T'+(i%743),Math.floor(i/743),i%6?'REFUNDED':'VOID',i%101,'C'+i%13))
      job('multi-page stress',bulk,9999);job('cross-page cancellation',[row(),...bulk.slice(0,490),row('A',3,'VOID')],27)
    }
    if(p>=4){tsv('escape and order',special);select('raw selection',special);job('changed contract',special,1);job('literal slash',[row('\\',0,'REFUNDED',0,'\\n')])}
    if(p>=5){cities('group and order',mixed);cities('raw names',special);cities('empty totals',[]);cities('revocation',[row('Q'),row('Q',1,'PAID')]);cities('ties',[row('B',1,'REFUNDED',5,'a'),row('A',1,'REFUNDED',5,'Z')])}
    if(p>=6){job('extra output',mixed,2,{summary:true});job('escaped summary',special,1,{summary:true});job('empty pair',[],3,{summary:true});job('strict flag',mixed,3,{summary:1});job('abort both',small,1,{summary:true},2);job('disabled',mixed,2,{summary:false})}
  }
  return arr
}
// Only values cross the WASM boundary. Test expectations stay in the host.
function invoke(c){
  const {input,fn,page,opt,limit,bad}=c
  const arg=JSON.stringify(input)
  if(fn==='runJob')return `(()=>{
    const lines=${arg},issues=[],files=[]
    let offset=0,eof=false,reads=0
    function read(o,n){
      if(++reads>lines.length+2)throw Error("read loop")
      if(eof||o!==offset||!Number.isSafeInteger(n)||n<1||n>${limit}||(${bad}>=0&&offset>${bad}))issues.push("read contract")
      const a=lines.slice(o,o+Math.min(n,${page}));offset+=a.length;eof=!a.length;return a
    }
    function write(name,text){if(!eof)issues.push('premature write');files.push([name,text])}
    const rc=runJob(read,write,${opt===null?'undefined':JSON.stringify(opt)})
    return JSON.stringify({rc,files,issues})
  })()`
  return `(()=>{const a=${arg};const before=JSON.stringify(a);try{
    const r=${fn}(a);if(JSON.stringify(a)!==before)return '"mutated"';return JSON.stringify(r)
  }catch(e){${fn==='parseLine'?'return JSON.stringify({thrown:true})':'throw e'}}})()`
}
export async function check(src,p,hidden=false){
  const suite=cases(p,hidden),fail=[]
  let deadline=Date.now()+1800
  const vm=await QuickJS.create({wasm,memoryLimit:96*1024*1024,interruptHandler:()=>Date.now()>deadline})
  try{
    vm.evalCode(Object.keys(initial).map(k=>src[k]).join('\n;\n')).dispose()
    for(const c of suite){
      deadline=Date.now()+1800
      try{
        const got=JSON.parse(vm.evalCode(invoke(c)).consume(h=>h.toString()))
        if(!isDeepStrictEqual(got,c.expected))fail.push({case:c.name,fn:c.fn,expected:JSON.stringify(c.expected).slice(0,170),got:JSON.stringify(got).slice(0,170)})
      }catch(e){fail.push({case:c.name,fn:c.fn,error:e.message.slice(0,220)})}
    }
  }catch(e){return {passed:0,total:suite.length,compile:e.message.slice(0,280),fail:[]}}
  finally{vm.dispose()}
  return {passed:suite.length-fail.length,total:suite.length,fail}
}
