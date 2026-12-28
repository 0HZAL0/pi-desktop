const {ipcRenderer}=require('electron')
ipcRenderer.once('review-image',(_,data)=>{
  const by=id=>document.getElementById(id),canvas=by('shot'),ctx=canvas.getContext('2d'),image=new Image()
  by('to').textContent=data.label
  const masks=[]
  let start
  const point=e=>{
    const r=canvas.getBoundingClientRect()
    return [(e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height]
  }
  function draw(extra){
    ctx.drawImage(image,0,0)
    ctx.fillStyle='#111'
    for(const [x,y,w,h] of extra?[...masks,extra]:masks)ctx.fillRect(x,y,w,h)
    by('task').disabled=!data.repeat||!!masks.length||!!start
    by('once').disabled=!!start
    by('undo').disabled=!masks.length
  }
  image.onload=()=>{
    canvas.width=image.width;canvas.height=image.height;draw()
    canvas.onpointerdown=e=>{if(!start){canvas.setPointerCapture(e.pointerId);start=point(e);draw()}}
    function rect(e){
      const [x,y]=point(e),[a,b]=start
      return [Math.floor(Math.min(x,a)),Math.floor(Math.min(y,b)),Math.ceil(Math.abs(x-a))+1,Math.ceil(Math.abs(y-b))+1]
    }
    canvas.onpointermove=e=>{if(start)draw(rect(e))}
    canvas.onpointerup=e=>{if(start){masks.push(rect(e));start=null;draw()}}
    canvas.onpointercancel=()=>{start=null;draw()}
    by('undo').onclick=()=>{masks.pop();draw()}
    for(const key of ['task','once'])by(key).onclick=()=>ipcRenderer.send('review-result',{
      image:masks.length?canvas.toDataURL('image/png').split(',')[1]:data.image,repeat:key==='task'&&!masks.length})
  }
  by('cancel').onclick=()=>ipcRenderer.send('review-result',null)
  image.src='data:image/png;base64,'+data.image
})
