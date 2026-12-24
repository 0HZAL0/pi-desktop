const scenarios=require('./scenarios.cjs')

function release(text){
  const badge=/(?:\bLatest\b|最新)/i.exec(text)
  if(!badge)return
  const title=text.slice(Math.max(0,badge.index-180),badge.index)
  return [...title.matchAll(/\bv\d+\.\d+\.\d+\b/g)].at(-1)?.[0]
}
function prices(text){
  const lines=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean)
  const rows=[]
  for(const title of ['Soumission','Tipping the Velvet']){
    const index=lines.indexOf(title)
    if(index<0||lines.lastIndexOf(title)!==index)return
    const match=/^£(\d+\.\d{2})$/.exec(lines[index+1])
    if(!match)return
    rows.push([title,match[1]])
  }
  return rows.sort((a,b)=>Number(a[1])-Number(b[1]))
}
function parse(raw){
  try{return JSON.parse(raw)}catch{return null}
}

// Bind the value to the model's own successful source read, never to the task prompt.
function protectTransfer(scenario,dispatch){
  const destination=scenario.excel?'excel':scenario.editor||scenario.notepad?'editor':null
  if(!scenario.url||!destination)return dispatch
  const extract=scenario.table?prices:scenario.url===scenarios.release.url?release:null
  let source,written
  return async input=>{
    if(input.target==='web'&&input.action==='observe'){
      source=undefined
      const page=await dispatch(input)
      if(page.text?.trim())source=extract?extract(page.text):true
      return page
    }
    if(input.target!==destination||!['fill','observe'].includes(input.action))return dispatch(input)
    const fill=input.action==='fill'
    const expected=fill?source:written
    if(fill){
      if(!source)throw Error('请先观察 web 并核实来源数据，再观察目标应用')
      if(extract&&(scenario.table?JSON.stringify(parse(input.text))!==JSON.stringify(source):input.text!==source))
        throw Error('写入内容与网页数据不符，请重新观察并核实')
    }
    const state=await dispatch(input)
    if(fill)written=expected
    if(expected&&extract){
      let matches
      if(scenario.table){
        const sheet=parse(state.text)
        const values=JSON.stringify(expected.flat())
        matches=sheet?.range==='A1:B2'&&JSON.stringify(sheet.values)===values&&JSON.stringify(sheet.saved)===values
      }else matches=state.text===(scenario.excel?'A1=':'')+expected
      if(!matches)throw Error('操作结果待核对，应用回读与网页数据不符，禁止重放')
    }
    return state
  }
}
module.exports={protectTransfer}
