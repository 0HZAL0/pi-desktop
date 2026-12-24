// Development comparison only. Run in the actor without provider credentials.
import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const base=new URL('../dist/cu-comparison-260/node_modules/',import.meta.url)
async function source(name){
  const {tsImport}=await import(new URL('tsx/dist/esm/api/index.mjs',base))
  return tsImport(new URL('pi-agent-computer-use/src/'+name+'.ts',base).href,import.meta.url)
}
export async function referenceInput(){
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'pi-cu-ref-'))
  process.env.PI_CODING_AGENT_DIR=profile
  let driver
  async function close(){
    try{await driver?.close()}finally{fs.rmSync(profile,{recursive:true,force:true,maxRetries:3})}
  }
  try{
    const {loadComputerConfig}=await source('config')
    const config=await loadComputerConfig(profile)
    if(!config.bundled||config.endpoint)throw Error('只允许随对照包分发的本机驱动')
    const {McpDriver}=await source('driver')
    const {nativeInput}=await source('complete-input')
    driver=new McpDriver(config,undefined,undefined,undefined,undefined,false)
    return {close,async send({pid,windowId},command,signal){
      if(!pid||!windowId||!Number.isSafeInteger(Number(windowId))||
         !(command.action==='type_text'||command.action==='key'&&command.key==='enter'))throw Error('无效的对照目标')
      signal.throwIfAborted()
      const input=nativeInput(command,{pid,window_id:Number(windowId)},'background')
      const r=await driver.call(input.name,input.args,signal)
      if(r.isError||r.structuredContent?.effect==='refused')throw Error('对照驱动拒绝 '+input.name)
    }}
  }catch(e){await close();throw e}
}
export async function referenceBrowser(s,signal){
  const {WebBrowser}=await source('web-browser')
  const {browser}=await WebBrowser.launch({browser:'msedge',url:s.url},signal)
  if(s.canvas){
    const {referenceCanvas}=await import('./cu-ref-canvas.mjs')
    return referenceCanvas(browser,s.url,signal)
  }
  if(s.second){
    try{await browser.page('act',{action:'new_tab',url:s.second},signal)}
    catch(e){await browser.close();throw e}
  }
  async function observe(expected=s.url){
    if(typeof expected!=='string')expected=s.url
    const allowed=[s.url,s.second].filter(Boolean)
    let state=await browser.page('snapshot',{},signal)
    if(state.tabs.length!==allowed.length||!allowed.every(u=>state.tabs.some(t=>t.url===u)))
      throw Error('页面超出对照范围')
    if(state.url!==expected){
      const tab=state.tabs.find(t=>t.url===expected)
      state=await browser.page('act',{action:'switch_tab',tab:tab.id},signal)
    }
    if(s.frameUrl)state=await browser.page('snapshot',{target:{frames:['iframe'],css:'body'}},signal)
    const {url,snapshot}=state
    if(url!==expected||state.dialog)throw Error('页面超出对照范围')
    const items=[]
    if(s.editable){
      for(const line of snapshot.split('\n')){
        const entry=line.replace(' [active]','').match(/- (textbox|button)(?: "([^"]*)")? \[ref=([a-z0-9]+)\](.*)/i)
        if(!entry||line.includes('[disabled]'))continue
        const [,role,label='',key,suffix]=entry
        if(role==='button'&&(!s.reveal||s.reveal!==label))continue
        if(role==='textbox'&&(!s.reveal&&label!=='Text input'||s.reveal&&label))continue
        items.push({kind:role==='button'?'click':'fill',label:label||'textbox',value:suffix.replace(/^:\s*/,''),key,lowRisk:true})
      }
    }
    const text=snapshot.replace(/ \[(?:ref=[a-z0-9]+|cursor=pointer|level=\d+)\]/g,'')
      .replace(/^\s*- (?:generic:|\/url:.*)\s*$/gm,'').replace(/\s*\n\s*/g,'\n').trim().slice(0,12000)
    const controls=items.some(i=>i.kind==='fill')?items.filter(i=>i.kind==='fill'):items
    return {text,items:controls,version:createHash('sha256').update(text+JSON.stringify(controls.map(i=>i.label))).digest('hex')}
  }
  return {observe,close:()=>browser.close(),
    ...(s.second?{other:{observe:()=>observe(s.second),close:async()=>{}}}:{}),
    async act(item,text,abort){
    abort.throwIfAborted()
    if(item.value||!s.editable)throw Error('对照输入条件不符')
    await browser.page('act',{action:item.kind,target:{ref:item.key},...(item.kind==='fill'?{text}:{})},abort)
    if(item.kind==='click')await delay(2500,null,{signal:abort})
  }}
}
