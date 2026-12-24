// Experimental read-only optimizations. Not registered as model tools.
import {PNG} from 'pngjs'

export function changedRegion(before,after){
  const a=PNG.sync.read(before),b=PNG.sync.read(after)
  if(a.width!==b.width||a.height!==b.height)throw Error('视口大小发生变化')
  let left=a.width,right=-1,top=a.height,bottom=-1
  for(let y=0;y<b.height;y++){
    for(let x=0;x<b.width;x++){
      const pos=(y*b.width+x)*4
      if(a.data.readUInt32BE(pos)===b.data.readUInt32BE(pos))continue
      left=Math.min(left,x)
      right=Math.max(right,x)
      top=Math.min(top,y)
      bottom=Math.max(bottom,y)
    }
  }
  if(right<0)return null
  const width=right-left+1,height=bottom-top+1
  const image=new PNG({width,height})
  PNG.bitblt(b,image,left,top,width,height,0,0)
  return {x:left,y:top,width,height,data:PNG.sync.write(image)}
}

export class ReadBatch{
  #cache=new Map()
  constructor(generation,read,ttl=500,now=()=>performance.now()){
    this.generation=generation
    this.read=read
    this.ttl=ttl
    this.now=now
  }
  async collect(keys,signal,cache=false){
    if(!Array.isArray(keys)||keys.length<1||keys.length>8||keys.some(k=>typeof k!=='string'))
      throw Error('一次只能观察一到八个已授权的控件')
    signal.throwIfAborted()
    const start=await this.generation()
    const result=[]
    const validate=async()=>{
      signal.throwIfAborted()
      if(start!==await this.generation()){
        this.#cache.clear()
        throw Error('界面变化，已停止剩余观察')
      }
      signal.throwIfAborted()
    }
    try{
      for(const key of keys){
        await validate()
        const previous=this.#cache.get(key)
        if(cache&&previous?.version===start&&this.now()<previous.expires){
          result.push(previous.value)
          continue
        }
        const value=await this.read(key,signal)
        await validate()
        if(cache)this.#cache.set(key,{version:start,expires:this.now()+this.ttl,value})
        result.push(value)
      }
      await validate()
      return result
    }catch(e){this.#cache.clear();throw e}
  }
}
