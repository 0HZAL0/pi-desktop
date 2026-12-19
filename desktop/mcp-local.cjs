const path=require('node:path')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
function localSpec(command,args=[]){
  if(!path.isAbsolute(command)||process.platform==='win32'&&!/^[a-z]:[\\/].*\.exe$/i.test(command)||
    !Array.isArray(args)||args.length>40||args.some(a=>typeof a!=='string'||a.length>4096))
    throw Error('请选择绝对路径的可执行文件和字符串参数数组')
  return {command,args,url:[command,...args.map(a=>JSON.stringify(a))].join(' ')}
}
async function stdio(spec,fn){
  const {command,args}=localSpec(spec.command,spec.args)
  const child=spawn(command,args,{windowsHide:true,shell:false,cwd:path.dirname(command),
    env:Object.fromEntries(['SystemRoot','TEMP','TMP','PATH'].map(k=>[k,process.env[k]])),stdio:['pipe','pipe','ignore']})
  const lines=createInterface({input:child.stdout})
  let reject,resolve,wanted,bytes=0
  const fail=()=>reject?.(Error('本地服务未正常响应'))
  child.on('error',fail).on('exit',fail)
  child.stdin.on('error',fail)
  child.stdout.on('data',b=>{if((bytes+=b.length)>2097152){child.kill();fail()}})
  lines.on('line',text=>{
    try{if(JSON.parse(text).id===wanted)resolve?.({text})}catch{}
  })
  async function send(_,init,id){
    if(child.exitCode!=null)throw Error('服务进程已退出')
    let timer
    try{return await new Promise((ok,no)=>{
      wanted=id;resolve=ok;reject=no
      timer=setTimeout(fail,15000)
      child.stdin.write(init.body+'\n')
      if(!id)ok({})
    })}finally{clearTimeout(timer)}
  }
  try{return await fn(send)}finally{lines.close();child.kill()}
}
module.exports={localSpec,stdio}
