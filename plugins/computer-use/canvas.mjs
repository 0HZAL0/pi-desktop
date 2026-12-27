import {PNG} from 'pngjs'
import {setTimeout as delay} from 'node:timers/promises'
const shapes=['Rectangle','Diamond','Ellipse','Line','Arrow']
const region={x:470,y:210,width:560,height:370}

export function parseDrag(raw){
  if(typeof raw==='string')raw=raw.trim().replace(/ *[,，] */g,',')
  if(typeof raw!=='string'||!/^\d{1,4}(,\d{1,4}){3}$/.test(raw))throw Error('请提供 x1,y1,x2,y2')
  const [x,y,X,Y]=raw.split(',').map(Number)
  if(Math.min(x,X)<region.x||Math.max(x,X)>=region.x+region.width||
     Math.min(y,Y)<region.y||Math.max(y,Y)>=region.y+region.height||
     Math.max(Math.abs(X-x),Math.abs(Y-y))<50)throw Error('只能在授权的空白画布中央绘图，跨度至少 50 像素')
  return [x,y,X,Y]
}
export function changedPixels(before,after){
  const a=PNG.sync.read(before),b=PNG.sync.read(after)
  if(a.width!==b.width||a.height!==b.height)throw Error('页面尺寸发生改变')
  let count=0
  for(let i=0;i<a.data.length;i+=4){
    if(Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+Math.abs(a.data[i+2]-b.data[i+2])>160)count++
  }
  return count
}

// Bounded drawing actions in a fresh, private document. Never click arbitrary coordinates.
export async function drawing(page,check,close,input,cursor){
  const size=page.viewportSize()
  const button=label=>page.getByRole('button',{name:label,exact:true})
  await button('Rectangle').waitFor({timeout:15000})
  const canvas=page.locator('canvas.interactive')
  let receipt,rendered
  async function chosen(){
    for(const label of shapes)if(await button(label).getAttribute('aria-pressed')==='true')return label
    return null
  }
  async function clean(){
    check()
    // Excalidraw labels both always-visible palette strips as modal dialogs.
    for(const dialog of await page.getByRole('dialog').all()){
      const box=await dialog.boundingBox()
      if(!box||box.x+box.width>=region.x||await dialog.getAttribute('class')!=='color-picker-container')
        throw Error('出现弹窗，停止绘图')
    }
    const box=await canvas.boundingBox()
    if(!box||!size||size.width<1100||size.height<650||box.x!==0||box.y!==0||
      box.width!==size.width||box.height!==size.height)throw Error('画布布局发生变化')
  }
  const capture=()=>page.screenshot({clip:region,animations:'disabled'})
  // Only compare the drawing layer. Handles and the pointer live on the interactive layer.
  const fingerprint=()=>page.locator('canvas.static').evaluate(async(canvas,{x,y,width,height})=>{
    const pixels=canvas.getContext('2d').getImageData(x,y,width,height).data
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))).join(',')
  },region)
  return {close,preflight(item,text){if(item.kind==='drag')parseDrag(text)},async observe(){
    await clean()
    const active=await chosen()
    if(receipt){
      if(!rendered||!await button('Undo').isEnabled()||await fingerprint()!==rendered){
        rendered=undefined
        throw Error('操作结果待核对，画布已变化，禁止重放')
      }
      await clean()
    }
    const items=receipt?[]:shapes.map(label=>({kind:'click',label,lowRisk:true}))
    if(active&&!receipt)items.push({kind:'drag',label:'用 '+active+' 绘制一个图形。text 填写整数 x1,y1,x2,y2，x 在 470–1029，y 在 210–579，跨度至少 50。',lowRisk:true})
    return {items,text:receipt?JSON.stringify(receipt):'绘图工具 '+(active||'尚未选择'),version:JSON.stringify([active,receipt])}
  },async act(item,text,abort){
    await clean()
    abort.throwIfAborted()
    if(receipt)throw Error('已绘图')
    if(item.kind==='click'&&shapes.includes(item.label)){
      if(input)await input.click(item,abort)
      else{
        if(cursor){
          await cursor.control(button(item.label),'click',abort)
          await clean()
          abort.throwIfAborted()
        }
        await button(item.label).click()
      }
      if(await chosen()!==item.label)throw Error('工具未选中')
      return
    }
    const tool=await chosen()
    if(item.kind!=='drag'||!tool)throw Error('请先选择工具')
    const [x,y,X,Y]=parseDrag(text)
    for(const [left,top] of [[x,y],[X,Y]])await canvas.click({position:{x:left,y:top},trial:true})
    const before=await capture()
    const original=await fingerprint()
    await clean()
    abort.throwIfAborted()
    if(input)await input.drag([x,y,X,Y],abort)
    else await dragCanvas(page,check,clean,cursor,[x,y,X,Y],abort)
    await delay(300,null,{signal:abort})
    await clean()
    const pixels=changedPixels(before,await capture())
    rendered=await fingerprint()
    if(pixels<80||original===rendered||!await button('Undo').isEnabled())throw Error('未核实绘制结果')
    receipt={tool,x,y,X,Y,pixels}
  }}
}

export async function dragCanvas(page,check,guard,cursor,[x,y,X,Y],abort){
  const track=await cursor?.mapping()
  if(track){
    track(x,y,'move')
    await delay(180,null,{signal:abort})
    await guard()
  }
  abort.throwIfAborted()
  await page.mouse.move(x,y)
  check()
  abort.throwIfAborted()
  await page.mouse.down()
  try{
    track?.(x,y,'down')
    for(let n=1;n<=10;n++){
      if(track)await delay(30,null,{signal:abort})
      abort.throwIfAborted()
      check()
      const px=x+(X-x)*n/10,py=y+(Y-y)*n/10
      await page.mouse.move(px,py)
      track?.(px,py,'drag')
    }
  }finally{await page.mouse.up().catch(()=>{})}
  track?.(X,Y,'up')
}
