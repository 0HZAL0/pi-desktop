const query=new URLSearchParams(location.search)
document.getElementById('model').textContent=query.get('model')
document.getElementById('action').textContent=query.get('observe')==='1'?'在观察电脑':'在操控电脑'
if(query.get('front')==='1')document.getElementById('action').textContent='前台操控 · 移动鼠标或按键接管'
if(query.get('motion')==='0')document.body.classList.add('no-motion')
if(query.get('border')==='0')document.body.classList.add('no-border')
const pointer=document.getElementById('pointer')
const banner=document.querySelector('aside')
let clearPulse,last
function draw(point){
  if(point?.phase==='move'&&last&&point.x===last.x&&point.y===last.y)return
  last=point
  clearTimeout(clearPulse)
  pointer.className=''
  if(!point){pointer.hidden=true;return}
  let {x,y,phase}=point
  if(phase==='dock'){
    pointer.className='dock'
    const rect=banner.getBoundingClientRect()
    x=Math.min(innerWidth-34,rect.right+12)
    y=x<rect.right?rect.bottom+5:rect.top+5
  }
  pointer.hidden=false
  pointer.style.transform='translate3d('+x+'px,'+y+'px,0)'
  if(phase==='drag')pointer.className='drag'
  if(phase==='click'||phase==='fill'||phase==='down'){
    void pointer.offsetWidth
    pointer.className='pulse'
    clearPulse=setTimeout(()=>pointer.classList.remove('pulse'),460)
  }
}
if(query.get('pointer')!=='0')window.listenPointer?.(draw)
