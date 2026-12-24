import {PNG} from 'pngjs'

export function cropRegion(text,width,height){
  if(!text)return {x:0,y:0,width,height,zoom:1}
  if(typeof text!=='string'||!/^\d{1,4}(,\d{1,4}){3}$/.test(text))throw Error('请按 x,y,宽,高 指定局部区域')
  const [x,y,w,h]=text.split(',').map(Number)
  if(w<16||h<16||x+w>width||y+h>height||w*h>360000||Math.max(w,h)>1400)
    throw Error('局部区域需完整位于视口内，每边至少 16 像素，总面积不超过 360000 像素')
  return {x,y,width:w,height:h,zoom:2}
}

export function zoomCrop(png,rect){
  const {x,y,width:w,height:h,zoom}=rect
  if(![x,y,w,h].every(Number.isSafeInteger)||zoom!==2||x<0||y<0||w<16||h<16||
     w*h>360000||x+w>png.width||y+h>png.height)throw Error('放大区域越界')
  const out=new PNG({width:w*zoom,height:h*zoom})
  for(let row=0;row<out.height;row++){
    const offset=(y+Math.floor(row/zoom))*png.width+x
    for(let col=0;col<out.width;col++){
      const src=4*(offset+Math.floor(col/zoom)),dest=4*(row*out.width+col)
      out.data.writeUInt32BE(png.data.readUInt32BE(src),dest)
    }
  }
  return PNG.sync.write(out)
}

export function mapWord(word,rect){
  const {x,y,width,height}=word
  if(![x,y,width,height].every(Number.isFinite)||Math.min(x,y)<0||width<=0||height<=0||
    x+width>rect.width*rect.zoom||y+height>rect.height*rect.zoom)throw Error('OCR 词框越界')
  return {text:word.text,x:rect.x+x/rect.zoom,y:rect.y+y/rect.zoom,width:width/rect.zoom,height:height/rect.zoom}
}

// A crop is valid only against a previous authorized full view. The model sees
// no browser chrome, other tabs, desktop image, or file path.
export function viewport(capture){
  let remaining=4,baseline
  return async(signal,text)=>{
    signal.throwIfAborted()
    if(text&&!baseline)throw Error('请先观察完整视口')
    if(remaining--<=0)throw Error('已达到本次截图上限')
    const data=await capture()
    signal.throwIfAborted()
    if(data.length>6000000||data.readUInt32BE(16)>1800||data.readUInt32BE(20)>1400)throw Error('截图尺寸超限')
    const image=PNG.sync.read(data)
    const region=cropRegion(text,image.width,image.height)
    // Compare every pixel of the granted crop. An animated control in a different
    // part of the page cannot invalidate this read-only detail view.
    if(text&&(image.width!==baseline.width||image.height!==baseline.height||
      !sameRegion(image,baseline,region))){
      baseline=undefined
      throw Error('页面已重绘，请重新观察完整视口')
    }
    const bytes=text?zoomCrop(image,region):data
    if(bytes.length>1500000)throw Error('截图过大')
    baseline=image
    return {image:bytes.toString('base64'),region,remaining}
  }
}

function sameRegion(a,b,{x,y,width,height}){
  for(let row=y;row<y+height;row++){
    const start=(row*a.width+x)*4,end=start+width*4
    if(!a.data.subarray(start,end).equals(b.data.subarray(start,end)))return false
  }
  return true
}
