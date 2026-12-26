// Holdouts are evaluator-only and are excluded from the development CLI.
import cases from '../../scripts/cu-cases.cjs'
const {tasks}=cases
const eq=s=>({answer})=>answer.trim()===s
const held={
  bookTitle:{group:'普通网页',scope:tasks.price.scope,
    prompt:'查看 web 首页，第一本书的英文标题是什么？只输出完整标题。',check:eq('A Light in the Attic')},
  dual:{group:'复杂网页',scope:{url:tasks.price.scope.url,second:tasks.docs.scope.url},
    prompt:'读取 web 的 Tipping the Velvet 数字价格与 other 的默认 npm 初始化命令。按价格|命令回答，仅两项。',
    check:({answer})=>answer.replace(/\s*\|\s*/g,'|').trim()==='53.74|npm init playwright@latest'},
  stock:{group:'Windows',scope:{electron:true,variant:true},
    prompt:'读取 editor 的测试资料，只回答仓库所在的城市。',check:eq('西安')},
  line:{group:'自绘',scope:tasks.rectangle.scope,prompt:'在 web 画布画一条从左上到右下的无箭头斜直线，水平和竖直跨度都大于 90 像素。',
    check:({drawing:d})=>d?.tool==='Line'&&d.pixels>=80&&d.X-d.x>90&&d.Y-d.y>90},
  bookcell:{group:'跨应用',scope:{url:tasks.price.scope.url,excel:true},
    prompt:'核实 web 中 Soumission 的标价，把数字部分写入 excel A1，保留两位小数并核实。',check:({app})=>app==='50.10'}
}
export const flash='deepseek-v4.1-flash'
export const models=['gemini-4-helium','gpt-6.2-sol','deepseek-v4.1-flash-1214']
export const engines=['freefall','computer_use']
export const limits={'普通网页':19,'复杂网页':17,'Windows':18,'自绘':14,'跨应用':15}
export const suite={...tasks,...held}
export const desktop=s=>!!(s.editor||s.notepad||s.electron||s.excel)
export function buildMatrix(selected=models){
  const matrix=[]
  for(let rep=1;rep<=4;rep++){
    for(const id of Object.keys(suite)){
      for(const model of selected){
        for(const engine of (rep%2?engines:engines.toReversed())){
          matrix.push({id,engine,rep,model,holdout:Object.hasOwn(held,id),group:suite[id].group})
        }
      }
    }
  }
  return matrix
}
export const matrix=buildMatrix()
export const identity=({id,engine,rep,model})=>[rep,id,model,engine].join('/')
export function score(rows,selected=models){
  const matrix=buildMatrix(selected)
  const map=new Map(matrix.map(row=>[identity(row),row]))
  const buckets=engines.flatMap(engine=>selected.flatMap(model=>Object.keys(limits).map(group=>({engine,model,group,pass:0,count:0,min:limits[group]}))))
  for(const row of rows){
    const key=identity(row)
    if(map.get(key)?.group!==row.group||!map.delete(key))throw Error('重复或无效记录 '+key)
    const bucket=buckets.find(b=>b.engine===row.engine&&b.model===row.model&&b.group===row.group)
    bucket.count++
    if(row.verified===true)bucket.pass++
  }
  const failures=buckets.filter(b=>b.pass+20-b.count<b.min)
  return {remaining:map.size,buckets,failures,eligible:map.size===0&&!rows.some(r=>r.review)&&
    !failures.some(b=>b.engine==='freefall')}
}
