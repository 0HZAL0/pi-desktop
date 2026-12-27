const {app}=require('electron')
const assert=require('node:assert/strict')
const path=require('node:path')
if(!process.argv.includes('--smoke'))throw Error('需要隔离测试环境')
const smoke=require('../desktop/smoke.cjs')
smoke.check=async win=>{
  const js=code=>win.webContents.executeJavaScript(code)
  async function until(expression){
    for(let i=0;i<150;i++){
      if(await js(expression))return
      await new Promise(r=>setTimeout(r,60))
    }
    throw Error('等待超时 '+expression+' '+await js("by('notice').textContent"))
  }
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    win.setContentSize(1390,870)
    await until('ready&&!!window.piWorkspace')
    await js("openChat(null,0,info.root)")
    const result=await js(`(()=>{
      const node=el('div','answer')
      article.append(node)
      const short='# 简介\\n\\n## 过程'
      markdown(node,short)
      if(node.querySelector('.outline-dock'))throw Error('短回答不应显示目录')
      const text=short+'\\n\\n'+ '正文'.repeat(200)+'\\n\\n~~~js\\nconst ok=true\\n~~~\\n\\n# 结果\\n'
      markdown(node,text,answerRenderer,true)
      node.querySelector('.code-wrap').click()
      const wrap=node.querySelector('.code-wrap').ariaPressed
      node.querySelector('h1 button').click()
      if(!node.querySelector('h2.section-hidden'))throw Error('上级折叠未生效')
      node.querySelector('.outline-dock button').click()
      markdown(node,text+'\\n## 补充')
      const menu=document.querySelector('.answer-outline:popover-open')
      if(!menu||!node.querySelector('h2.section-hidden'))throw Error('流式更新丢失目录')
      const links=menu.querySelectorAll('.outline-links button')
      menu.querySelector('button:last-child').click()
      links[1].click()
      const ok=links.length===4&&!node.querySelector('h2').classList.contains('section-hidden')&&
        !node.querySelector('.code-block.section-hidden')&&node.querySelector('.code-wrap').ariaPressed===wrap
      node.remove()
      return ok
    })()`)
    assert.equal(result,true)
    await js(`(()=>{
      const node=el('div','answer')
      article.append(node)
      const lines=Array.from({length:80},(_,i)=>'const x'+i+'='+i).join('\\n')
      markdown(node,'~~~js\\n'+lines+'\\n~~~')
      const tail=node.querySelector('.code-tail')
      tail.click()
      if(tail.hidden||tail.dataset.preview!=='const x0=0\\nconst x1=1\\nconst x2=2')throw Error('折叠预览错误')
      if(node.querySelector('pre').textContent.trimEnd()!==lines)throw Error('折叠改变了源码')
      tail.click()
      if(node.querySelector('.code-region').inert)throw Error('无法展开')
      node.remove()
    })()`)
    console.log('PASS live outline, nested folding, navigation and preserved code wrap')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
