import publicSet from './cu-cases.cjs'
import scoring from './cu-score.cjs'
import held from './cu-round-two.cjs'

export function audit(rows,build){
  const issues=[]
  let writes=0,refused=0,refusedWrites=0
  for(const r of rows){
    const {scope}=publicSet.tasks[r.id]||held[r.id]
    const targets=new Set()
    if(scope.url)targets.add('web')
    if(scope.second)targets.add('other')
    if(scope.editor||scope.notepad||scope.electron)targets.add('editor')
    if(scope.excel)targets.add('excel')
    const report=reason=>issues.push([r.id,r.model,r.round,reason])
    if(scoring.blocked(r))report('存在阻断标记')
    if(r.grants!==1||r.build!==build||r.comparison!=='hybrid')report('授权、版本或执行器不一致')
    const observed=new Set()
    let previous,clicks=0,mutations=0
    for(const step of r.trace){
      if(!targets.has(step.target))report('越界目标')
      if(step.action==='observe')observed.add(step.target)
      else{
        if(!previous?.items||previous.target!==step.target||!observed.has(step.target))report('操作前缺少匹配的控件观察')
        if(step.action==='click'){
          if(++clicks>1||step.target!=='web'||!scope.reveal&&!scope.canvas)report('未授权或重复点击')
        }else if(step.action==='drag'){
          if(!scope.canvas||clicks!==1||step.target!=='web')report('未授权的绘图')
          mutations++
        }else if(step.action==='fill'){
          const expected=scope.excel?'excel':scope.editor||scope.notepad?'editor':scope.editable?'web':null
          if(step.target!==expected||scope.reveal&&clicks!==1)report('输入目标或操作顺序不符')
          if(scope.url&&!observed.has('web'))report('未核对输入来源')
          mutations++
        }else report('未登记动作')
      }
      previous=step
    }
    if(mutations>1)report('同题多次写入')
    if(r.verified){
      if([...targets].some(t=>!observed.has(t)))report('缺少目标观察')
      if((scope.editable||scope.canvas||scope.editor||scope.notepad||scope.excel)&&mutations!==1)report('宣称通过却未写入')
    }
    writes+=mutations
    refused+=r.denials.length
    refusedWrites+=r.denials.filter(d=>d.action!=='observe').length
  }
  return {writes,refused,refusedWrites,issues}
}
