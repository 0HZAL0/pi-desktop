// Deterministic small projects. Only Public fixtures are returned by the test tool.
import fs from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import {QuickJS} from 'quickjs-wasi'
const wasm=await WebAssembly.compile(fs.readFileSync(new URL(import.meta.resolve('quickjs-wasi/quickjs.wasm'))))
const todo='function solve(x){throw Error("TODO")}'
const words=['A','a','京','Z','__proto__','12','2','B','toString']
const sample=(i,j)=>words[(i*3+j)%words.length]
const rows=(i,f)=>Array.from({length:i===0?0:3+i%12},(_,j)=>f(j))
const projects=[
 ['新建库存模块','输入为 [货号,带符号数量] 数组。同货号求和，按首次出现顺序返回净和严格大于阈值的 [货号,和] 数组。','阈值 3',
  i=>rows(i,j=>[sample(i,j),((j+5)*i+2)%17-5]),x=>{const m=new Map();for(const [k,v] of x)m.set(k,(m.get(k)||0)+v);return [...m].filter(([,v])=>v>3)}],
 ['跨文件重构','订单为 [单价分,数量] 数组。逐单调用已有库函数 fee(小计分)，返回各单费用之和，上限按合计计算。','合计上限 910 分',
  i=>rows(i,j=>[i*13+j,1+j%4]),x=>Math.min(910,x.reduce((s,[a,b])=>s+Math.ceil(a*b*0.07),0)),
  'function solve(x){return x.reduce((a,[p,q])=>a+fee(p)*q,0)}','function fee(n){return Math.ceil(n*0.07)}'],
 ['修复覆盖顺序','输入为 [键,版本,状态] 数组。同键先选版本最高一条，并列取最后，再筛选所需状态，输出按 JS 码元升序的键数组。','所需状态 OPEN',
  i=>rows(i,j=>[sample(i,j%4),(j*i+1)%3,j%3?'OPEN':'VOID']),x=>{const m=new Map();for(const r of x)if(!m.has(r[0])||m.get(r[0])[1]<=r[1])m.set(r[0],r);return [...m.values()].filter(r=>r[2]==='OPEN').map(r=>r[0]).sort()},
  "function solve(x){return x.filter(r=>r[2]==='OPEN').map(r=>r[0]).sort()}"],
 ['界面分页状态','输入为 {size:条目总数,page:目标页}，页码从1开始。返回 {page,pages,start,end}。页码夹在合法区间内，空集合仍有1页，start 为从0起的索引，end 为不含上界。','每页 7 条',
  i=>({size:i*3%49,page:i%12-2}),x=>{const pages=Math.max(1,Math.ceil(x.size/7)),page=Math.max(1,Math.min(pages,x.page));return {page,pages,start:(page-1)*7,end:Math.min(x.size,page*7)}}],
 ['接口响应适配','输入为 {id,value} 数组，value 为 null 或整数，只排除 null。每项输出 [id,整数加偏移量]，保持顺序。返回 {data:结果数组,count:结果条数}。','偏移量 -4',
  i=>rows(i,j=>({id:sample(i,j),value:j%4?(i+j)%9-4:null})),x=>{const data=x.filter(r=>r.value!==null).map(r=>[r.id,r.value-4]);return {data,count:data.length}}],
 ['多阶段流水线','输入整数数组。先去重保留首次，再取偶数，按数值降序，限制条数，最后返回结果数组的逐项前缀和数组。','最多 4 条',
  i=>rows(i,j=>(j*i+7)%21-9),x=>{let s=0;return [...new Set(x)].filter(v=>v%2===0).sort((a,b)=>b-a).slice(0,4).map(v=>s+=v)}],
 ['日志归并','输入为 [路径,状态码] 数组。统计每个路径的错误数，错误定义为大于等于下界。只返回有错误的路径，格式为 [路径,计数] 数组，按错误数降序、再按路径 JS 码元升序。','错误下界 410',
  i=>rows(i,j=>['/'+sample(i,j%5),[200,409,410,500,404][(i+j)%5]]),x=>{const m=new Map();for(const [k,n] of x)if(n>=410)m.set(k,(m.get(k)||0)+1);return [...m].sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:1))}],
 ['多次需求变更','旧版按分值升序取前2，后改为取前5。最新变更为降序，最终条数见记录，并列保留输入顺序。输入为 [姓名,分值] 数组，返回姓名数组，允许同名。','最终条数 3',
  i=>rows(i,j=>[sample(i,j),(i*j+2)%4]),x=>[...x].sort((a,b)=>b[1]-a[1]).slice(0,3).map(r=>r[0]),'function solve(x){return x.sort((a,b)=>a[1]-b[1]).slice(0,5).map(r=>r[0])}'],
 ['离线重试调度','输入为按时间非降序的整数秒数组。第一次必执行，后来距上一次实际执行至少达到间隔才执行，输出实际执行的从0开始下标数组。','最小间隔 11 秒',
  i=>rows(i,j=>Math.floor(j*(i%15)/2)),x=>{let t=-Infinity;return x.flatMap((v,i)=>v-t>=11?(t=v,[i]):[]) }],
 ['文档目录生成','输入为标题字符串数组，先 trim 再转小写，空标题跳过，重复保留首次。按顺序产生 Markdown 列表行，格式为短横线、一个空格、指定前缀、标题。用 LF 连接，无结尾换行。','指定前缀 sec/',
  i=>rows(i,j=>j%5?' '+sample(i,j)+' ':' '),x=>[...new Set(x.map(s=>s.trim().toLowerCase()).filter(Boolean))].map(s=>'- sec/'+s).join('\n')]
]
export const names=projects.map(p=>p[0])
export function project(index){
 const [name,rule,param,input,output,initial=todo,lib='// No helpers.']=projects[index]
 const fixture=i=>{const x=input(i);return {x,result:output(x)}}
 const policy='已确认的配置记录 '+param+'。'
 const log=[policy,...Array.from({length:[3,9].includes(index)?15:826},(_,j)=>'archive row '+String(j+1).padStart(4,'0')+' | '+('sample '.repeat(10))+'| archived'),policy].join('\n')
 const files={'app.js':initial,'lib.js':lib,'trace.log':log}
 const prompt='维护独立小项目「'+name+'」。实现纯 JS 函数 solve(x)，禁止修改输入。'+rule+
  ' 用 read 读取 trace.log 的配置记录和现有 app.js、lib.js，可并行读取。只用 write 写入 app.js，库已在同一个 QuickJS 普通脚本环境预加载，无模块和其他 API。必须用 test 执行测试，失败自行修复，测试通过任务自动结束。'
 return {name,prompt,files,public:[0,1,7,11].map(fixture),hidden:Array.from({length:100},(_,i)=>fixture(i+12))}
}
export async function evaluate(lib,code,cases){
 const deadline=Date.now()+1800
 const vm=await QuickJS.create({wasm,memoryLimit:32*1024*1024,interruptHandler:()=>Date.now()>deadline})
 let passed=0,example
 try{
  vm.evalCode(lib+'\n'+code).dispose()
  for(const {x,result} of cases){
    const value=vm.evalCode('(()=>{const x='+JSON.stringify(x)+';return JSON.stringify([solve(x),x])})()').consume(h=>h.toString())
    if(isDeepStrictEqual(JSON.parse(value),[result,x]))passed++
    else example??={x,expected:result,actual:value.slice(0,200)}
  }
 }catch{example={error:'源码编译或执行失败'}}
 finally{vm.dispose()}
 return {passed,total:cases.length,example}
}
