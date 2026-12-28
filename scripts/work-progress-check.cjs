const assert=require('node:assert/strict')
const progress="Array.from(article.querySelectorAll('.progress-answer'),n=>{const refs=n.querySelector(':scope > .answer-sources');const text=n.innerText;return (refs?.innerText&&text.endsWith(refs.innerText)?text.slice(0,-refs.innerText.length):text).replace(/\\s+/g,' ').trim()}).filter(Boolean)"
const texts=history=>history.filter(m=>m.role==='assistant').map(m=>m.content.filter(p=>p.type==='text').map(p=>p.text).join(''))

async function checkHistory(js,actions,history,live,stageCount){
  const expanded=async()=>{
    await js("article.querySelector('.turn-process').open=true")
    return js(progress)
  }
  const before=await expanded()
  await js('openChat(chat.id,chat.mode,chat.folder)')
  const restored=await expanded()
  assert.deepEqual(texts(await actions.history()),texts(history))
  assert.deepEqual(restored,before)
  assert.equal(restored.length,texts(history).slice(0,-1).filter(t=>t.trim()).length)
  assert.ok(restored.slice(-stageCount).some(s=>live.has(s)))
}
module.exports={progress,texts,checkHistory}
