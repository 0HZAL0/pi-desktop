const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {app}=require('electron')
module.exports=async({win,wc,js,act,wait,snap,close,sleep,library,dark})=>{
  const root=path.join(app.getPath('userData'),dark?'sample-night':'sample-day')
  fs.mkdirSync(root,{recursive:true})
  const file=path.join(root,'notes.md')
  const original='# 开发笔记\n\n- 完成原型\n- 整理需求\n'
  fs.writeFileSync(file,original)
  const g=library.projectsByMode[2]
  g.folders.push(root)
  g.projectMeta[root]={title:'桌面应用'}
  await js("openChat(null,2,"+JSON.stringify(root)+")")
  await wait("chat.mode===2&&ready")
  await act("showAccount({name:'Alex'});input.blur()")
  const click=async id=>{
    const point=await js(`(()=>{const r=by('${id}').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`)
    for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,...point,button:'left',clickCount:1})
  }
  const clickOutside=async id=>{
    // On a narrow new chat the sidebar is offscreen and the feed is hidden.
    // Pick visible, non-interactive space in the greeting or the conversation.
    const point=await js(`(async()=>{
      const menu=by('${id}')
      await Promise.allSettled(menu.getAnimations().map(a=>a.finished))
      if(!menu.matches(':popover-open'))return null
      const r=menu.getBoundingClientRect()
      for(const region of [by('welcome'),by('feed'),$('aside')]){
        const b=region.getBoundingClientRect()
        if(!b.width||!b.height||b.right<=0||b.left>=innerWidth)continue
        for(const x of [Math.ceil(b.left)+12,Math.floor(b.right)-16]){
          for(let y=Math.ceil(b.top)+48;y<b.bottom-16;y+=24){
            if(x>=r.left-4&&x<=r.right+4&&y>=r.top-4&&y<=r.bottom+4)continue
            const node=document.elementFromPoint(x,y)
            if(node&&region.contains(node)&&!node.closest('button,a,input,select,textarea,[popover],[role=button]'))return {x,y}
          }
        }
      }
    })()`)
    assert.ok(point,'Missing outside target for '+id)
    for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,...point,button:'left',clickCount:1})
  }
  await click('permission')
  await snap('项目权限')
  const policies=['read','ask','review','edit','full','custom']
  const aligned=async()=>{
    assert.deepEqual(await js("[...document.querySelectorAll('#permission-menu:popover-open button')].map(b=>b.value)"),policies)
    assert.ok(await js(`(()=>{
      const menu=$('#permission-menu:popover-open'),r=menu.getBoundingClientRect(),b=by('permission').getBoundingClientRect()
      return !document.querySelector('dialog[open]')&&Math.abs(r.left-b.left)<1&&Math.abs(b.top-r.bottom-8)<1&&
        menu.querySelector('[aria-pressed=true]').value===info.permission
    })()`),'Permission menu anchor and selected policy')
  }
  await aligned()
  const warning='rgb(207, 80, 10)'
  const color=selector=>js(`getComputedStyle($('${selector}')).color`)
  assert.notEqual(await color('#permission'),warning)
  const checkWarning=async()=>{
    for(const key of policies){
      for(const part of ['svg:first-child','span','em']){
        const selector='#permission-menu [value='+key+'] '+part
        assert.equal(await color(selector)===warning,key==='full',selector)
      }
    }
  }
  await checkWarning()
  await snap('完全访问确认',"$('#permission-menu button[value=full]').click()")
  assert.ok(await js("confirmation.open&&!$('#permission-menu:popover-open')&&by('confirm-path').textContent===chat.folder"))
  await act("by('confirm-cancel').click()")
  await wait("!!$('#permission-menu:popover-open')&&info.permission==='ask'")
  assert.notEqual(await color('#permission'),warning)
  await act("$('#permission-menu [value=full]').click()")
  await wait("confirmation.open")
  await act("by('confirm-enter').click()")
  await wait("info.permission==='full'")
  await snap('完全访问警示色',"by('permission').click()")
  await checkWarning()
  assert.notEqual(await color('#permission-menu [value=full] svg:last-child'),warning)
  for(const selector of ['#permission span','#permission svg'])
    assert.equal(await color(selector),warning)
  await act("$('#permission-menu [value=ask]').click()")
  await wait("info.permission==='ask'")
  assert.notEqual(await color('#permission'),warning)
  await act("by('permission').click()")
  await wait("document.activeElement.value==='ask'")
  console.log('PASS full access warning color, cancellation and reset',dark?'dark':'light')
  const key=keyCode=>{for(const type of keyCode==='Enter'?['keyDown','char','keyUp']:['keyDown','keyUp'])wc.sendInputEvent({type,keyCode})}
  key('Down')
  await wait("document.activeElement.value==='review'")
  key('Down')
  await wait("document.activeElement.value==='edit'")
  key('Enter')
  await wait("info.permission==='edit'&&!$('#permission-menu:popover-open')")
  win.setSize(760,550)
  await sleep(320)
  await click('permission')
  await snap('小窗编程权限')
  await aligned()
  key('Escape')
  await wait("!$('#permission-menu:popover-open')&&document.activeElement===by('permission')")
  await click('permission')
  await wait("!!$('#permission-menu:popover-open')")
  await clickOutside('permission-menu')
  await wait("!$('#permission-menu:popover-open')&&info.permission==='edit'")
  const bubble=async()=>assert.ok(await js(`(()=>{
    const d=$('#changes-menu:popover-open'),r=d.getBoundingClientRect(),b=by('changes').getBoundingClientRect()
    return !$('dialog[open]')&&Math.abs(b.left-r.left)<1&&Math.abs(b.top-r.bottom-8)<1&&
      r.top>=0&&r.right<=innerWidth&&d.scrollWidth<=d.clientWidth+1&&$('.change-list').scrollWidth<=$('.change-list').clientWidth+1
  })()`))
  await snap('小窗空记录',"by('changes').focus();by('changes').click()")
  await bubble()
  assert.ok(await js("$('.change-list').innerText.includes('还没有文件修改记录')"))
  key('Escape')
  await wait("!$('#changes-menu:popover-open')&&document.activeElement===by('changes')")
  await act("by('changes').click();by('changes').click();by('changes').click()")
  await wait("!!$('#changes-menu:popover-open .change-list button')")
  await clickOutside('changes-menu')
  await wait("!$('#changes-menu:popover-open')")
  // Restore the launch dimensions without accumulating fractional DPI rounding across themes.
  win.setSize(1240,820)
  await act("by('permission').click();$('#permission-menu button[value=ask]').click()")
  await wait("info.permission==='ask'")
  const send=()=>act("input.value='检查点测试 · 请更新开发笔记';submit()")
  await send()
  await wait("!!$('.approval')")
  await act("by('permission').click()")
  assert.ok(await js('busy'))
  assert.deepEqual(await js("[...document.querySelectorAll('#permission-menu:popover-open button:disabled')].map(b=>b.value)"),policies)
  key('Escape')
  await wait("!$('#permission-menu:popover-open')&&busy&&!!$('.approval')")
  await snap('写入审批')
  await act("(()=>{const r=document.createRange();r.selectNodeContents($('.approval bdi'));getSelection().removeAllRanges();getSelection().addRange(r)})()")
  assert.equal(await js('String(getSelection())'),await js("$('.approval bdi').textContent"))
  await snap('选中审批目标路径')
  await act('getSelection().removeAllRanges()')
  assert.equal(fs.readFileSync(file,'utf8'),original)
  await act("$('.approval button').click()")
  await wait("!busy")
  assert.equal(fs.readFileSync(file,'utf8'),original)
  await snap('拒绝操作')
  await send()
  await wait("!!$('.approval')")
  await act("$('.approval button.primary').click()")
  await wait("!busy&&!!$('.change-summary')")
  assert.match(fs.readFileSync(file,'utf8'),/验收桌面/)
  await snap('变更汇总')
  await act("$('.change-summary').click()")
  await wait("!!$('#changes-menu:popover-open .change-list>button:has(small)')")
  await act("by('changes').click()")
  await wait("!$('#changes-menu:popover-open')")
  await snap('检查点列表',"by('changes').click()")
  await bubble()
  await act("$('.change-list>button').click()")
  await wait("!!$('.change-list input')&&document.activeElement===$('.change-list input')")
  await snap('搜索项目修改', "$('.change-list input').value='notes.md';$('.change-list input').oninput()")
  await bubble()
  await act("$('.panel-stack button').click()")
  await wait("!!$('#changes-menu:popover-open .change-list>button:has(small)')")
  await snap('行内差异',"$('.change-list>button:has(small)').click()")
  await bubble()
  await act("$('.diff-controls>button').click()")
  await wait("document.activeElement.matches('.change-list>button:has(small)')")
  key('Enter')
  await wait("!!$('.diff-code.inline')")
  await snap('并排差异',"$('button[value=split]').click()")
  win.setSize(760,550)
  await snap('小窗并排差异')
  await bubble()
  win.setSize(1240,820)
  await snap('文件预览',"$('button[value=file]').click()")
  await snap('恢复确认',"$('.change-list .tool-actions').lastChild.click()")
  await act("by('confirm-cancel').click()")
  await wait("!!$('#changes-menu:popover-open .diff-code.file')&&!confirmation.open")
  await act("$('.change-list .tool-actions').lastChild.click()")
  await wait('confirmation.open')
  fs.appendFileSync(file,'本地手动编辑\n')
  await act("by('confirm-enter').click()")
  await wait("!!$('.change-error').textContent")
  await snap('并发冲突')
  assert.match(fs.readFileSync(file,'utf8'),/本地手动编辑/)
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('本地手动编辑\n',''))
  await act("$('.change-list .tool-actions').lastChild.click();by('confirm-enter').click()")
  await wait("!!$('.change-list>button')")
  assert.equal(fs.readFileSync(file,'utf8'),original)
  await snap('恢复历史')
  await close()
  await act("by('permission').click();$('#permission-menu button[value=read]').click()")
  await wait("info.permission==='read'")
  await send()
  await wait("!busy")
  assert.equal(fs.readFileSync(file,'utf8'),original)
  await snap('只读拦截')
  await close()
}
