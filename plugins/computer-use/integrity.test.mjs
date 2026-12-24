import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PNG} from 'pngjs'
import {drawing} from './canvas.mjs'
import host from '../../desktop/cu/host.cjs'
import transfer from '../../desktop/cu/transfer.cjs'
import scoring from '../../scripts/cu-score.cjs'

const web={target:'web',action:'observe'}
test('写入固定任务前必须成功读取来源，更新失败后旧证据失效，最终回读必须与写入依据一致',async()=>{
  for(const name of ['excel','transfer']){
    const scenario=host.scenarios[name]
    const target=scenario.excel?'excel':'editor'
    const fill={target,action:'fill',text:'v5.4.3'}
    let source='v5.4.4-beta\nPre-release\nPi Desktop v5.4.3\nLatest\nv4.0.0',writes=0
    let value=(scenario.excel?'A1=':'')+fill.text
    const run=transfer.protectTransfer(scenario,async input=>{
      if(input.target==='web'){
        if(source===null)throw Error('网页不可读')
        return {text:source}
      }
      if(input.action==='fill')writes++
      return {text:value}
    })
    await assert.rejects(run(fill),/先观察 web/)
    await run(web)
    await assert.rejects(run({...fill,text:'v4.0.0'}),/与网页数据不符/)
    source=null
    await assert.rejects(run(web),/不可读/)
    await assert.rejects(run(fill),/先观察 web/)
    source='v5.4.3'
    await run(web)
    await assert.rejects(run(fill),/先观察 web/)
    assert.equal(writes,0)
    source+=' 最新'
    await run(web)
    await run(fill)
    assert.equal(writes,1)
    source='v1.2.3 Latest'
    await run(web)
    await run({target,action:'observe'})
    value=(scenario.excel?'A1=':'')+'v1.2.3'
    await assert.rejects(run({target,action:'observe'}),/操作结果待核对/)
  }
})

test('比价按实际价格排序，复查当前工作表和重新打开的副本',async()=>{
  let writes=0
  const rows=[['Tipping the Velvet','9.00'],['Soumission','14.20']]
  const sheet={range:'A1:B2',values:rows.flat(),saved:rows.flat()}
  const run=transfer.protectTransfer(host.scenarios.table,async input=>{
    if(input.target==='web')return {text:'Soumission\n£14.20\nIn stock\nTipping the Velvet\n\n£9.00'}
    if(input.action==='fill')writes++
    return {text:JSON.stringify(sheet)}
  })
  const fill={target:'excel',action:'fill',text:JSON.stringify(rows)}
  await run(web)
  for(const text of ['[]','invalid',JSON.stringify(rows.toReversed()),fill.text.replace('9.00','9.01')])
    await assert.rejects(run({...fill,text}),/与网页数据不符/)
  assert.equal(writes,0)
  await run(fill)
  assert.equal(writes,1)
  for(const field of ['values','saved']){
    sheet[field]=null
    await assert.rejects(run({target:'excel',action:'observe'}),/操作结果待核对/)
    sheet[field]=rows.flat()
  }
})

test('跨应用记事本先读网页，独立输入任务不受影响',async()=>{
  const scenario={notepad:true,url:'https://example.org/'}
  const dispatch=async()=>({text:'source'})
  const run=transfer.protectTransfer(scenario,dispatch)
  const fill={target:'editor',action:'fill',text:'source'}
  await assert.rejects(run(fill),/先观察 web/)
  await run(web)
  await run(fill)
  assert.equal(transfer.protectTransfer(host.scenarios.notepad,dispatch),dispatch)
})

test('仅观察保留模型回答和独立提示，操作模式未写入仍不能报告完成',()=>{
  for(const name of ['form','dynamic','canvas','transfer','editor','notepad','excel','table']){
    const scenario=host.scenarios[name]
    const target=scenario.excel?'excel':scenario.editor||scenario.notepad?'editor':null
    const result={answer:'原始观察回答',readback:''}
    host.checkOutcome(result,scenario,'observe',[web],target)
    assert.equal(result.answer,'原始观察回答')
    assert.match(result.notice,/仅观察/)
    for(const mode of ['task','confirm']){
      const missing={answer:'已完成',readback:'非空旧数据'}
      host.checkOutcome(missing,scenario,mode,[web],target)
      assert.match(missing.answer,/没有核实/)
    }
  }
})

test('绘制后每次核对实际图层，撤销或其他修改均使旧凭据永久失效',async()=>{
  for(const undo of [true,false]){
    let pixels=0,enabled=false
    const box={x:0,y:0,width:1280,height:720}
    const page={
      viewportSize:()=>box,
      getByRole:()=>({waitFor(){},getAttribute:()=> 'true',isEnabled:()=>enabled,all:()=>[]}),
      locator:()=>({evaluate:()=>String(pixels),click(){},boundingBox:()=>box}),
      screenshot:()=>{
        const img=new PNG({width:12,height:12})
        img.data.fill(pixels)
        return PNG.sync.write(img)
      }
    }
    const board=await drawing(page,()=>{},()=>{},{drag(){pixels=255;enabled=true}})
    await board.act({kind:'drag'},'500,240,900,450',new AbortController().signal)
    assert.equal(JSON.parse((await board.observe()).text).tool,'Rectangle')
    if(undo)enabled=false
    else pixels=80
    await assert.rejects(board.observe(),/画布已变化/)
    enabled=true
    pixels=255
    await assert.rejects(board.observe(),/画布已变化/)
  }
})

test('操作结果未知时即使还没有成功步骤也要持久化复核标记，旧日志同样阻断续跑和评分',()=>{
  const base={id:'release',group:'普通网页',comparison:'hybrid',model:scoring.models[0],trace:[]}
  const plan=[[base.id,base.comparison,base.model,1]]
  const legacy={...base,reason:'操作结果待核对，任务已停止，禁止重放'}
  const rows=[{...legacy},{...base,reason:'超时'},{...base,trace:[{action:'fill'}],reason:'最终回读失败'}]
  for(const row of rows){
    assert.ok(scoring.reviewFailure(row,row.reason==='超时'))
    assert.match(row.review,/禁止自动重放/)
  }
  for(const row of JSON.parse(JSON.stringify([...rows,legacy]))){
    assert.ok(scoring.blocked(row))
    assert.throws(()=>scoring.checkSet([row],plan),/阻断项/)
  }
  assert.equal(scoring.reviewFailure({...base,reason:'网页打开失败'},false),false)
})
