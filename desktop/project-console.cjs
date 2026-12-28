const {spawn,execFile}=require('node:child_process')
const path=require('node:path')
const {sanitize}=require('./usage.cjs')

function run(cwd,file,args,env,signal,session){
  if(signal.aborted)throw Error('已停止运行')
  return new Promise(resolve=>{
    const child=spawn(file,args,{cwd,env:{...env,PYTHONIOENCODING:'utf-8',PYTHONUNBUFFERED:'1'},
      windowsHide:true,detached:process.platform!=='win32'})
    let output='',size=0,input=0,reason='',closed=false
    function stop(message){
      if(reason||closed)return
      reason=message
      session.write=null
      if(!child.pid||child.exitCode!==null||child.signalCode!==null){
        reason+='，主进程已结束，无法确认子进程状态'
        child.stdin.destroy()
        child.stdout.destroy()
        child.stderr.destroy()
        return
      }
      // Children can inherit the output handles even after the parent exits.
      // Don't let an orphaned pipe keep the project locked after cancellation.
      setTimeout(()=>{
        if(closed)return
        reason+='，未确认全部退出'
        child.stdin.destroy()
        child.stdout.destroy()
        child.stderr.destroy()
      },4000).unref()
      if(process.platform==='win32'){
        const tool=path.join(process.env.SystemRoot,'System32','taskkill.exe')
        execFile(tool,['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:3000},e=>{
          if(e&&!closed){reason+='，无法确认所有子进程已停止';child.kill()}
        })
      }else{
        try{process.kill(-child.pid,'SIGKILL')}catch{child.kill('SIGKILL')}
      }
    }
    const abort=()=>stop('已停止运行')
    const timer=setTimeout(()=>stop('程序运行超时'),session.setup?180000:session.interactive?120000:30000)
    signal.addEventListener('abort',abort,{once:true})
    child.stdin.on('error',()=>{session.write=null})
    if(session.interactive)session.write=(line,end)=>{
      if(reason||closed||!child.stdin.writable)throw Error('程序不再接受输入')
      if(end){session.write=null;child.stdin.end();return}
      if(typeof line!=='string'||line.length>8192||input+Buffer.byteLength(line)+1>65536)throw Error('每次最多 8192 个字符，累计最多 64 KB')
      input+=Buffer.byteLength(line)+1
      child.stdin.write(line+'\n')
    }
    else child.stdin.end()
    let previewSize=-1,preview=''
    session.preview=()=>{
      if(previewSize!==size){
        preview=sanitize(output.slice(0,8192))
        previewSize=size
      }
      return preview
    }
    for(const stream of [child.stdout,child.stderr]){
      stream.setEncoding('utf8')
      stream.on('data',chunk=>{
        if(reason)return
        size+=Buffer.byteLength(chunk)
        if(size>262144)return stop('输出超过 256 KB，已停止')
        output+=chunk
      })
    }
    child.once('error',()=>{reason='无法启动本机程序'})
    child.once('close',code=>{
      closed=true
      signal.removeEventListener('abort',abort)
      clearTimeout(timer)
      session.write=null
      const ok=!reason&&code===0
      resolve({ok,output:[reason,sanitize(output,true)].filter(Boolean).join('\n')||(ok?'执行完成':'退出代码 '+code)})
    })
  })
}
module.exports={run}
