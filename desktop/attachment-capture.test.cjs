const test=require('node:test'),assert=require('node:assert/strict')
const {create}=require('./attachment-capture.cjs')
const win={isFocused:()=>true,isDestroyed:()=>false}
function setup({response=0,read=async()=>{}}={}){
  const chat={id:'chat'}
  const action=create(win,()=>chat,{
    dialog:{showMessageBox:async()=>({response})},
    desktopCapturer:{getSources:async({thumbnailSize})=>{
      if(thumbnailSize.width)await read()
      return [{name:'合成窗口',id:'window:1',thumbnail:{isEmpty:()=>false,toDataURL:()=>'synthetic'}}]
    }}
  })
  return {run:(op,token)=>action({id:'chat',action:op,token}),chat}
}
test('截图授权绑定会话，一次有效，拒绝或换会话后不能取图',async()=>{
  assert.equal(await setup({response:1}).run('list'),undefined)
  const {run,chat}=setup(),[{token}]=await run('list')
  assert.equal(await run('capture',token),'synthetic')
  await assert.rejects(run('capture',token),/重新选择/)
  const [next]=await run('list')
  chat.id='other'
  await assert.rejects(run('capture',next.token),/切换/)
})
test('取消截取后主进程不再交付画面',async()=>{
  let release
  const {run}=setup({read:()=>new Promise(r=>{release=r})})
  const [{token}]=await run('list')
  const result=run('capture',token)
  await run('cancel')
  release()
  assert.equal(await result,undefined)
})

test('查阅窗口观察仅授权一个窗口一帧',async()=>{
  const {run,chat}=setup()
  await assert.rejects(run('observe'),/仅限查阅/)
  chat.mode=1
  const [row]=await run('observe')
  assert.equal(row.screen,false)
  assert.equal(await run('capture',row.token),'synthetic')
  await assert.rejects(run('capture',row.token),/重新选择/)
})
