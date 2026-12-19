const {app,BrowserWindow}=require('electron')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pi-gallery-')))
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
  const js=s=>win.webContents.executeJavaScript(s)
  await win.loadFile(path.resolve(process.env.PI_QA?path.join('dist',process.env.PI_QA_DIR||'qa-final','Pi-Desktop-2.0-QA/index.html'):'dist/preview-review/Pi-Desktop-all/index.html'))
  const total=await js("document.querySelectorAll('main button').length")
  assert.ok(total>0)
  const scales=await js("document.querySelectorAll('#scale option').length")
  for(const [scale,width] of [['',1240],['img0',1552],['img1',1860],['img2',2480]].slice(0,scales)){
    const size=await js(`(async()=>{
      const n=document.querySelector('#scale')
      n.value='${scale}'
      document.querySelector('#theme').value='深色'
      document.querySelector('#release').value='2.0'
      n.dispatchEvent(new Event('input',{bubbles:true}))
      const list=document.querySelectorAll('main button:not([hidden])')
      if(list.length<8)throw Error('filter failed')
      list[0].click()
      const modal=document.querySelector('dialog'),img=modal.firstChild
      if(!modal.open)throw Error('lightbox failed')
      await img.decode()
      const before=img.src
      modal.querySelectorAll('button')[1].click()
      await img.decode()
      if(before===img.src)throw Error('page failed')
      modal.close()
      return img.naturalWidth
    })()`)
    assert.ok(Math.abs(size-width)<=2,'unexpected image width '+size+' at '+scale)
  }
  if(process.env.PI_QA){
    const checked=await js(`(async()=>{
      const list=[...document.querySelectorAll('main button img')]
      const urls=new Set()
      for(const img of list)for(const key of Object.keys(img.dataset))urls.add(img.dataset[key])
      for(const url of urls){
        const img=new Image()
        img.src=url
        await img.decode()
        if(!img.naturalWidth||!img.naturalHeight)throw Error(url)
      }
      const q=document.querySelector('nav input')
      document.querySelector('#theme').value=''
      document.querySelector('#release').value=''
      q.value='同毫秒两条回复用量'
      q.dispatchEvent(new Event('input',{bubbles:true}))
      const cards=document.querySelectorAll('main button:not([hidden])')
      if(cards.length!==2)throw Error('keyword filter failed')
      cards[0].click()
      const modal=document.querySelector('dialog')
      modal.firstChild.click()
      if(!modal.classList.contains('original'))throw Error('zoom failed')
      modal.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}))
      if(modal.firstChild.src!==cards[1].firstChild.src||modal.classList.contains('original'))throw Error('keyboard failed')
      return urls.size
    })()`)
    assert.equal(checked,total*scales)
    console.log('PASS PNG decode, search, zoom, keyboard',checked)
  }
  console.log('PASS offline gallery: '+total+' views, '+scales+' scales, filters, fullscreen, navigation')
  app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
