// Gestures are finite, synchronous native operations. No key or button state
// may be carried between model requests.
const gestures=['hold_keys','move_relative','hold_pointer','move_pointer']
const observations=['screen_probe','watch_screen']
const buttons=['left','right','middle']
const names={shift:16,space:32,left:37,up:38,right:39,down:40,
  arrowleft:37,arrowup:38,arrowright:39,arrowdown:40,空格:32,左:37,上:38,右:39,下:40}
function chord(keys){
  if(typeof keys!=='string'||keys.length>60)throw Error('请提供按键名称')
  const codes=keys.normalize('NFKC').toLowerCase().split('+').map(s=>{
    const k=s.trim()
    if(Object.hasOwn(names,k))return names[k]
    if(/^[a-z0-9]$/.test(k))return k.toUpperCase().charCodeAt(0)
    throw Error('持续按键支持字母、数字、方向键、空格和 Shift，不支持系统组合键或键码')
  })
  if(codes.length>4||new Set(codes).size!==codes.length)throw Error('一次最多同时按住 4 个不同按键')
  return codes.sort((a,b)=>a-b)
}
function within(x,min,max){return Number.isSafeInteger(x)&&x>=min&&x<=max}
function gesture({action,keys,durationMs,dx,dy,button,x,y,x2,y2,space='pixel'},frame){
  const kind=gestures.indexOf(action)
  if(kind<0||!within(durationMs,40,5000))throw Error('持续时间 durationMs 必须为 40–5000 毫秒的整数')
  const codes=keys===undefined?[]:chord(keys)
  if(!kind&&!codes.length)throw Error('hold_keys 必须指定 keys')
  if(kind===1){
    if(!within(dx,-1000,1000)||!within(dy,-1000,1000)||!dx&&!dy)throw Error('请提供相对增量 dx、dy，各为 -1000 至 1000 的整数，不能同时为零')
  }else if(dx!==undefined||dy!==undefined)throw Error('仅 move_relative 接受 dx 和 dy')
  if(button!==undefined&&(kind===0||kind===3||!buttons.includes(button)))throw Error('只有按住或相对移动可指定 left、right、middle 按钮')
  if(kind<2&&[x,y,x2,y2].some(n=>n!==undefined))throw Error('仅 hold_pointer 和 move_pointer 接受起止坐标')
  if(kind>=2){
    if(x2===undefined&&y2===undefined){x2=x;y2=y}
    if(!frame||!['pixel','1000'].includes(space))throw Error('请提供有效的截图和坐标系')
    const coords=[x,y,x2,y2].map((n,i)=>{
      const max=(i%2?frame.height:frame.width)-1
      if(!within(n,0,space==='1000'?1000:max))throw Error('起点和终点须在截图内')
      return space==='1000'?Math.round(max*n/1000):n
    })
    ;[x,y,x2,y2]=coords
  }
  return {kind,codes,durationMs,button:button?buttons.indexOf(button)+1:kind===2?1:0,dx,dy,x,y,x2,y2}
}
function encode(plan,shot){
  const {kind,codes,durationMs,button,x,y,x2,y2,dx=0,dy=0}=plan
  const b=shot.bounds
  const px=a=>Math.round(b.x+(a+shot.left)*b.width/shot.pixels.width)
  const py=a=>Math.round(b.y+(a+shot.top)*b.height/shot.pixels.height)
  const path=kind>=2?[px(x),py(y),px(x2),py(y2)]:[0,0,dx,dy]
  return [kind,durationMs,button,...path,...codes].join(',')
}
function sampling({action,condition='changed',intervalMs=300,timeoutMs=4000,threshold=2}){
  if(action==='screen_probe')return {condition:'probe',intervalMs:200,timeoutMs:1500,threshold:2,limit:2}
  if(action!=='watch_screen'||!['changed','stable','sample'].includes(condition)||
    !within(intervalMs,100,2000)||!within(timeoutMs,300,12000)||intervalMs>timeoutMs||
    !within(threshold,1,100))throw Error('watch_screen 需要 changed、stable 或 sample，间隔 100–2000 毫秒，超时 300–12000 毫秒，变化阈值 1–100%')
  return {condition,intervalMs,timeoutMs,threshold,limit:32}
}
// Compare a bounded grid in the selected region. Exact per-pixel comparison
// remains mandatory for the picture sent to the user and pointer hit tests.
function sample(shot){
  const {pixels,width,height,left,top}=shot
  const stride=Math.max(1,Math.ceil(Math.sqrt(width*height/48000)))
  const data=[]
  let min=255,max=0,opaque=0
  for(let y=0;y<height;y+=stride)for(let x=0;x<width;x+=stride){
    const i=((y+top)*pixels.width+x+left)*4,d=pixels.data
    const r=d[i],g=d[i+1],b=d[i+2]
    if(d[i+3]>8)opaque++
    const l=(r*3+g*6+b)/10
    min=Math.min(min,l);max=Math.max(max,l)
    data.push(r,g,b)
  }
  return {data,blank:!opaque||max<6||min>249||max-min<2}
}
function difference(a,b){
  if(!a||a.data.length!==b.data.length)return 100
  let count=0
  for(let i=0;i<a.data.length;i+=3){
    if(Math.abs(a.data[i]-b.data[i])>14||Math.abs(a.data[i+1]-b.data[i+1])>14||Math.abs(a.data[i+2]-b.data[i+2])>14)count++
  }
  return Math.round(30000*count/a.data.length)/100
}
async function monitor(options,read,{sleep=require('node:timers/promises').setTimeout,now=()=>performance.now(),check=()=>{}}={}){
  const {condition,intervalMs,timeoutMs,threshold,limit}=sampling(options)
  const start=now(),samples=[]
  let first,previous,shot,geometry,stableSince,matched=false,blank=true
  while(samples.length<limit){
    check()
    if(condition!=='probe'&&samples.length&&now()-start>=timeoutMs)break
    const next=await read()
    check()
    const shape=JSON.stringify([next.bounds,next.width,next.height,next.left,next.top])
    if(geometry&&shape!==geometry)return {error:'窗口位置或尺寸变化，请重新截图',dispatched:false}
    geometry=shape
    shot=next
    const current=sample(shot),elapsedMs=Math.round(now()-start)
    if(!first){first=current;previous=current;stableSince=elapsedMs}
    const fromStart=difference(first,current),fromLast=difference(previous,current)
    if(fromLast>=threshold)stableSince=elapsedMs
    samples.push({elapsedMs,fromStart,fromLast,blank:current.blank})
    blank=blank&&current.blank
    previous=current
    if(elapsedMs>timeoutMs&&condition!=='probe')break
    if(samples.length>1&&(
      condition==='probe'||condition==='changed'&&fromStart>=threshold||
      condition==='stable'&&samples.length>=3&&elapsedMs-stableSince>=450)){
      matched=true
      break
    }
    if(samples.length===limit||condition!=='probe'&&elapsedMs>=timeoutMs)break
    await sleep(condition==='probe'?intervalMs:Math.min(intervalMs,timeoutMs-elapsedMs))
  }
  if(condition==='sample')matched=samples.length>=2
  return {shot,observation:{condition,matched:matched&&!blank,frames:samples.length,samples,
    capture:blank?'blank':previous.blank?'last_blank':'visible',
    hint:blank?'连续采样近乎纯色，可能黑屏或受保护，请切到窗口化模式后重新检查。':
      '变化比例为本机采样估算，仅返回最后一帧。不能据此判断游戏是否接受模拟输入。'}}
}
module.exports={gestures,observations,buttons,chord,gesture,encode,sampling,sample,difference,monitor}
