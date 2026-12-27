const fs=require('node:fs'),assert=require('node:assert/strict')
const {board,verifiedMove}=require('./cu-solitaire-menu.cjs')
const {words}=require('../desktop/attachment-ocr.cjs')
async function check(){
  const result=[]
  for(const phase of ['before','after']){
    const image=fs.readFileSync('dist/pi-game-'+phase+'.png').toString('base64')
    result.push(board(image,await words(image)))
  }
  const raw=fs.readFileSync('dist/pi-game6.log','utf8').split(/\r?\n/).find(x=>x.startsWith('{"mode"'))
  const run=JSON.parse(raw)
  assert.equal(run.actions.filter(a=>a==='hold_pointer').length,1)
  assert.ok(verifiedMove(result,run.reply))
  assert.ok(!verifiedMove(result,'无法确认分数'))
  assert.ok(!verifiedMove(result,'分数为 150'))
  assert.ok(!verifiedMove([result[0],result[0]],run.reply))
  console.log(JSON.stringify({before:result[0],after:result[1],passed:true}))
}
check().catch(e=>{console.error(e);process.exitCode=1})
