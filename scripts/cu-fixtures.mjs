import {openPage} from '../plugins/computer-use/browser.mjs'
import {openNativePage} from '../plugins/computer-use/native-browser.mjs'
import {openWordPad} from '../plugins/computer-use/wordpad.mjs'
import {openExcel} from '../plugins/computer-use/excel.mjs'
import {referenceBrowser,referenceInput} from './cu-reference.mjs'
import cases from './cu-cases.cjs'

// Only fixed public scopes are available in the comparison harness. The layout of
// the target, oracles and other engines' observations are never in Pi's prompt.
export async function prepare(s,targets,signal){
  if(!['hybrid','native','pi'].includes(s.comparison))throw Error('对照组不存在')
  const page=async scope=>{
    const extra=['https://playwright.dev/docs/test-cli','https://playwright.dev/docs/browsers']
    const match=cases.titles.get(scope.url)||(s.holdout&&s.comparison==='hybrid'&&extra.includes(scope.url)?'Playwright':null)
    if(!match)throw Error('该页面未获准')
    if(s.comparison==='native')return openNativePage({...scope,match},signal)
    if(s.comparison==='pi')return referenceBrowser(scope,signal)
    return openPage(scope,signal)
  }
  if(s.url)targets.web=await page(s)
  if(s.perception&&targets.web){
    const adapter=targets.web
    targets.web={close:adapter.close,[s.perception]:adapter[s.perception]}
  }
  if(s.second){
    if(!targets.web.other)throw Error('该执行器尚不支持隔离双标签')
    targets.other=targets.web.other
  }
  signal.throwIfAborted()
  const io=s.comparison==='pi'&&(s.editor||s.excel||s.notepad)?await referenceInput():null
  try{
    if(s.editor)targets.editor=await openWordPad(signal,io)
    if(s.excel)targets.excel=await openExcel(signal,io)
    if(s.notepad||s.electron){
      const {openDocument}=await import('../plugins/computer-use/scratch.mjs')
      targets.editor=await openDocument(s,signal,io)
    }
    if(io){
      const target=targets.editor||targets.excel
      const close=target.close
      target.close=async()=>{try{await io.close()}finally{await close()}}
    }
  }catch(error){await io?.close();throw error}
}
