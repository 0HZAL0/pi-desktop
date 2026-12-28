const {app}=require('electron'),assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('Requires --smoke')
require('../desktop/smoke.cjs').check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  try{
    for(let i=0;i<200&&!await js('!!window.preferencesUI&&ready');i++)await wait(60)
    await js('openChat(null,0,info.root)')
    const save=async(scope,patch)=>assert.ok(await js('preferencesUI.save('+scope+','+JSON.stringify(patch)+')'))
    await save(-1,{font:'Arial',mono:'Consolas',size:19,codeSize:15})
    assert.deepEqual(await js("['--text-face','--code-face','--message-font-size','--code-size'].map(k=>document.body.style.getPropertyValue(k))"),['"Arial"','"Consolas"','19px','15px'])
    await save(-1,{font:'',mono:''})
    assert.equal(await js("document.body.style.getPropertyValue('--text-face')"),'')
    for(const [width,px,codeTheme,density] of [['full','100%','dark','compact'],['wide','960px','light','relaxed'],['standard','690px','auto','standard']]){
      await save(0,{width,codeTheme,density})
      assert.deepEqual(await js("[document.body.style.getPropertyValue('--column'),document.body.dataset.codeTheme,document.body.dataset.reading]"),[px,codeTheme,density])
    }
    console.log('PASS font and size overrides, reset, reading width, density and code theme')
    for(const [reasoning,memoryWrite] of [['open','auto'],['hidden','ask'],['auto','explicit'],['collapsed','manual']]){
      await save(0,{reasoning,memoryWrite})
      const state=await js(`(()=>{
        const anchor=el('div','')
        const previous={busy,live}
        article.append(anchor)
        try{
          busy=true;live=anchor
          const liveId=crypto.randomUUID()
          insights.event({type:'summary',liveId,text:'第一段'})
          insights.event({type:'summary',liveId,text:'第一段和第二段'})
          const row=anchor.previousElementSibling
          const visible=getComputedStyle(row).display!=='none',during=row.open,text=row.lastChild.textContent
          insights.event({type:'summary-end',liveId,ms:1250})
          return [visible,during,row.open,text]
        }finally{
          anchor.previousElementSibling?.closest('.public-summary')?.remove()
          anchor.remove();busy=previous.busy;live=previous.live
        }
      })()`)
      assert.deepEqual(state,[reasoning!=='hidden',['open','auto'].includes(reasoning),reasoning==='open','第一段和第二段'])
      assert.deepEqual(await js("call('preferences').then(s=>[s.data[0].reasoning,s.data[0].memoryWrite])"),[reasoning,memoryWrite])
    }
    for(const v of ['all','grouped','current']){
      await js("by('assistant-history-view').value='"+v+"';by('assistant-history-view').onchange()")
      assert.equal(await js("localStorage.getItem('assistant-history-view')"),v)
    }
    console.log('PASS persisted reasoning and memory policies, assistant history views')
    const all=await js("models.map(({provider,id})=>({provider,id}))")
    assert.ok(all.length>1)
    const chosen=all.at(-1)
    await save(0,{hidden:[all[0]],order:[chosen]})
    assert.equal(await js("preferencesUI.visible()[0].id"),chosen.id)
    assert.ok(!await js("preferencesUI.visible().includes(models[0])"))
    await js('openChat(null,1,info.root)')
    assert.ok(await js("by('assistant-history-view').hidden&&preferencesUI.visible().includes(models[0])"))
    await js('openChat(null,0,info.root)')
    assert.equal(await js("preferencesUI.visible()[0].id"),chosen.id)
    console.log('PASS mode-local visibility and order, assistant history hidden in reading')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
