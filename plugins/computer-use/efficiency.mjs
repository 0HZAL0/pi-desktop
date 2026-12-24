// Local microbenchmark. No model, billing, actual form submission or desktop capture.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {ReadBatch,changedRegion} from './observation-lab.mjs'
import scenarios from '../../desktop/cu/scenarios.cjs'

const signal=AbortSignal.timeout(60000)
const browser=await chromium.launch({channel:'msedge',env:Object.fromEntries(
  ['SystemRoot','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)']
    .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))})
try{
  const page=await browser.newPage()
  await page.route('**/*',route=>route.request().method()==='GET'?route.continue():route.abort())
  await page.goto(scenarios.form.url)
  await page.evaluate(()=>document.fonts.ready.then(()=>true))
  const controls=new Map([['Text input',page.getByRole('textbox',{name:'Text input',exact:true})],
    ['Textarea',page.getByRole('textbox',{name:'Textarea',exact:true})]])
  const tracker=await page.evaluateHandle(()=>{
    const state={generation:0}
    const invalidate=()=>state.generation++
    new MutationObserver(invalidate).observe(document.body,{childList:true,subtree:true,attributes:true,characterData:true})
    for(const event of ['input','scroll','change','focusin','focusout','resize'])window.addEventListener(event,invalidate,true)
    return state
  })
  let reads=0
  const generation=async()=>{
    signal.throwIfAborted()
    assert.equal(page.url(),scenarios.form.url)
    return tracker.evaluate(s=>s.generation)
  }
  const createBatch=()=>new ReadBatch(generation,async key=>{
    reads++
    const control=controls.get(key)
    if(!control||await control.count()!==1)throw Error('未知或重复的控件')
    return control.ariaSnapshot()
  })
  let reference
  let batch
  await createBatch().collect([...controls.keys()],signal)
  for(const optimize of [false,true]){
    for(const cache of [false,true]){
      batch=createBatch()
      const times=[]
      reads=0
      for(let n=0;n<10;n++){
        const start=performance.now()
        const labels=[...controls.keys(),...controls.keys()]
        const data=[]
        if(optimize)data.push(...await batch.collect(labels,signal,cache))
        else for(const key of labels)data.push(...await batch.collect([key],signal,cache))
        reference??=data
        assert.deepEqual(reference,data)
        times.push(performance.now()-start)
      }
      console.log({batch:optimize,cache,reads,medianMs:times.sort((a,b)=>a-b)[4].toFixed(2)})
    }
  }
  const before=await page.screenshot()
  await controls.get('Text input').fill('测试草稿')
  const after=await page.screenshot()
  const diff=changedRegion(before,after)
  assert.ok(diff&&diff.data.length>0)
  console.log({fullBytes:after.length,changedBytes:diff.data.length})
  const updated=await batch.collect(['Text input'],signal,true)
  assert.match(updated[0],/测试草稿/)
  let calls=0
  const redraw=new ReadBatch(generation,async()=>{
    calls++
    await page.locator('textarea').evaluate(node=>node.replaceWith(node.cloneNode(true)))
    return 'not used'
  })
  await assert.rejects(redraw.collect(['Textarea','Text input'],signal),/界面变化/)
  assert.equal(calls,1)
}finally{await browser.close()}
