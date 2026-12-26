import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {environment} from './runtime.mjs'
import {lockDesktop} from './lock.mjs'

const bin=fileURLToPath(new URL('../../dist/freefall-rust/target/release/pi-freefall.exe',import.meta.url))
export const actions={
  inspect:'仅观察空白状态和字数',background:'后台填写空白正文',type:'前台单击并输入',
  click:'前台单击正文中央',select:'前台 Ctrl+A 全选',drag:'前台向右拖动 72 像素',scroll:'前台向下滚动一格'
}
export function validate(action,text=''){
  if(!Object.hasOwn(actions,action)||typeof action!=='string'||typeof text!=='string')throw Error('未知操作')
  if(['type','background'].includes(action)){
    if(!text.trim()||text.length>180||/\p{Cc}/u.test(text))throw Error('请提供 1–180 字的单行文本')
  }else if(text)throw Error('此次未授权文字输入')
}
async function request(input,signal,onEvent){
  signal.throwIfAborted()
  // Closing stdin revokes the permit; never terminate a process holding a button.
  const child=spawn(bin,input?['--control',...(onEvent?['--trace']:[])]:['--windows'],
    {stdio:['pipe','pipe','ignore'],windowsHide:true,env:environment})
  const abort=()=>child.stdin.end()
  child.stdin.on('error',()=>{})
  signal.addEventListener('abort',abort,{once:true})
  try{
    const result=await new Promise((resolve,reject)=>{
      let receipt
      child.once('error',reject)
      child.once('close',code=>code===0&&receipt?resolve(receipt):reject(Error('原生助手未返回结果，禁止重放')))
      createInterface({input:child.stdout}).on('line',line=>{
        try{
          const row=JSON.parse(line)
          if(row.event)onEvent?.(row.event)
          else receipt=row
        }catch{abort()}
      })
      if(input)child.stdin.write(JSON.stringify(input)+'\n')
      else abort()
    })
    return result
  }finally{signal.removeEventListener('abort',abort)}
}
export async function windows(signal=AbortSignal.timeout(5000)){
  return (await request(null,signal)).windows
}
export function picker(){
  const rows=new Map()
  return {present(list){
    rows.clear()
    return list.map(row=>{
      const id=randomUUID()
      rows.set(id,row)
      const [x,y]=row.bounds
      return {id,kind:row.kind||'wordpad',label:(row.kind||'WordPad')+' · '+row.title+' · PID '+row.pid+' · ('+x+', '+y+')'}
    })
  },peek(id){return rows.get(id)},take(id){
    const choice=rows.get(id)
    rows.clear()
    if(!choice)throw Error('目标已失效，请重新选择')
    return choice
  }}
}
export async function perform(choice,action,text,signal,onEvent){
  validate(action,text)
  const unlock=lockDesktop()
  try{return await request({...choice,action,text},signal,onEvent)}
  finally{unlock()}
}
