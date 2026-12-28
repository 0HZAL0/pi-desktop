const {app}=require('electron')
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('Requires --smoke')
require('../desktop/smoke.cjs').check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  try{
    for(let i=0;i<200&&!await js('!!window.preferencesUI&&ready');i++)await wait(60)
    await js('settings();void 0')
    await wait(400)
    const failures=[]
    for(const [w,h] of [[760,550],[900,700],[1172,818]]){
      win.setContentSize(w,h)
      await wait(250)
      for(const dark of [true,false]){
        await js('theme('+dark+')')
        await wait(150)
        const pages=await js(`(async()=>{
          const pages=[]
          for(const scope of ['general','chat','study','code']){
            by('pref-tabs').selectOption(scope)
            const count=by('prefrail').querySelectorAll('button').length
            for(let i=0;i<count;i++){
              const btn=by('prefrail').querySelectorAll('button')[i]
              if(by('smallnav').offsetWidth){
                const select=by('smallnav').querySelector('select')
                select.selectedIndex=i
                select.dispatchEvent(new Event('change',{bubbles:true}))
              }else btn.click()
              await new Promise(resolve=>requestAnimationFrame(resolve))
              if(by('prefrail').querySelector('[aria-current=page]')?.textContent!==btn.textContent)
                throw Error('Wrong settings category: '+scope+' '+btn.textContent)
              const bad=[...by('prefs').querySelectorAll('#prefrail,#list,.item,.segments,.segments button,footer')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2)
              // Header and list gutters intentionally extend into the dialog padding.
              const dialog=by('prefs').getBoundingClientRect()
              for(const n of by('prefs').querySelectorAll('header button,#list,#prefwrap,footer button')){
                const r=n.getBoundingClientRect()
                if(r.width&&(r.left<dialog.left||r.right>dialog.right))bad.push(n)
              }
              const labels=[...by('list').querySelectorAll(':scope>.item>.description')].map(n=>n.firstChild.textContent)
              pages.push({labels,concurrency:by('list').querySelectorAll('#pref-concurrency').length,scope,page:btn.textContent,rows:by('list').childElementCount,overflow:bad.map(n=>[n.id||n.className,n.textContent.slice(0,18),n.scrollWidth-n.clientWidth])})
            }
          }
          by('pref-tabs').selectOption('general')
          const tasks=Array.from(by('prefrail').querySelectorAll('button')).find(n=>n.textContent.includes('工作流与任务'))
          if(by('smallnav').offsetWidth){
            const small=by('smallnav').querySelector('select')
            small.selectedIndex=Array.from(by('prefrail').querySelectorAll('button')).indexOf(tasks)
            small.dispatchEvent(new Event('change',{bubbles:true}))
          }else tasks.click()
          if(by('pref-concurrency')||!by('pref-concurrency-link'))throw Error('Expected only a link in tasks')
          by('pref-concurrency-link').click()
          await new Promise(resolve=>requestAnimationFrame(resolve))
          if(!by('pref-concurrency')?.contains(document.activeElement)||by('pref-concurrency-link'))throw Error('Concurrency jump lost focus')
          if(!by('attachment-limit-range')||!features.pickerSettings.every(({name})=>by('list').textContent.includes(name+'滑块显示数量')))throw Error('Missing manual limits')
          return pages
        })()`)
        for(const scope of ['general','chat','study','code'])assert.ok(pages.filter(p=>p.scope===scope).length===(scope==='general'?10:9))
        assert.equal(pages.reduce((sum,p)=>sum+p.concurrency,0),1)
        for(const scope of ['general','chat','study','code']){
          const seen=new Map()
          for(const page of pages.filter(p=>p.scope===scope))for(const title of page.labels){
            if(seen.has(title))throw Error('Duplicate setting '+[scope,title,seen.get(title),page.page].join(' / '))
            seen.set(title,page.page)
          }
          assert.ok(seen.size>5)
        }
        const bad=pages.filter(p=>!p.rows||p.overflow.length)
        console.log(w,h,dark,pages.length,JSON.stringify(bad))
        failures.push(...bad)
      }
    }
    assert.equal(failures.length,0)
    console.log('PASS settings layout across modes, sizes and themes')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
