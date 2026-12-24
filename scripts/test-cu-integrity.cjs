// Opt-in integration checks on public pages and disposable targets, with no provider.
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const assert=require('node:assert/strict')
const {startWorker,scenarios}=require('../desktop/cu/host.cjs')
const {latest}=require('./cu-cases.cjs')
if(!process.argv.includes('--scratch'))throw Error('需要 --scratch 授权临时应用和公开页面')

async function transfer(dir,name){
  const scenario=scenarios[name]
  const task=await startWorker({dir,scenario,execPath:process.execPath,mode:'task',
    signal:AbortSignal.timeout(90000),approve:async()=>false})
  const target=scenario.editor?'editor':'excel'
  const observe=()=>task.run({target,action:'observe'})
  const fill=(state,text)=>task.run({target,action:'fill',ref:state.items.find(i=>i.kind==='fill').ref,text})
  try{
    const blank=await observe()
    await assert.rejects(fill(blank,'v0.0.0'),/先观察 web/)
    const page=await task.run({target:'web',action:'observe'})
    const version=latest(page.text)
    const rows=[['Soumission','50.10'],['Tipping the Velvet','53.74']]
    const value=scenario.table?JSON.stringify(rows):version
    assert.ok(value)
    const wrong=scenario.table?JSON.stringify(rows.toReversed()):'v0.0.0'
    await assert.rejects(fill(await observe(),wrong),/与网页数据不符/)
    const clean=await observe()
    assert.equal(clean.text,blank.text)
    await fill(clean,value)
    const final=await observe()
    if(scenario.table){
      const {values,saved}=JSON.parse(final.text)
      assert.deepEqual(values,rows.flat())
      assert.deepEqual(saved,values)
    }else assert.equal(final.text,(scenario.excel?'A1=':'')+value)
    console.log(name,'PASS source, wrong value rejected, final readback')
  }finally{await task.close()}
}
async function undo(dir){
  const load=file=>import(pathToFileURL(path.join(dir,file)).href)
  const {openPage}=await load('browser.mjs')
  const {drawing}=await load('canvas.mjs')
  const signal=AbortSignal.timeout(65000)
  const {page,check,close}=await openPage(scenarios.canvas,signal,async fixture=>fixture)
  try{
    const board=await drawing(page,check,close)
    await board.act({kind:'click',label:'Rectangle'},'',signal)
    await board.act({kind:'drag'},'515,243,948,507',signal)
    const receipt=await board.observe()
    assert.equal(JSON.parse(receipt.text).tool,'Rectangle')
    assert.equal((await board.observe()).text,receipt.text)
    await page.getByRole('button',{name:'Undo',exact:true}).click()
    await assert.rejects(board.observe(),/画布已变化/)
    await assert.rejects(board.observe(),/画布已变化/)
    console.log('canvas PASS live readback, Undo invalidates receipt')
  }finally{await close()}
}
async function main(){
  const install=await require('./cu-test-store.cjs')()
  try{
    console.log('installed',install.version)
    const names=process.argv.slice(2).filter(arg=>arg!=='--scratch')
    for(const name of names.length?names:['canvas','excel','table','transfer']){
      if(name==='canvas')await undo(install.dir)
      else if(['excel','table','transfer'].includes(name))await transfer(install.dir,name)
      else throw Error('未知用例')
    }
  }finally{await install.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
