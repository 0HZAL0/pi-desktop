// Both control and screenshot drops use sourceRef until the native protocol boundary.
function nativeRequest(w,input,dialog){
  const {sourceRef,...args}=input
  if(input.action==='drop_file'){
    if(typeof sourceRef!=='string'||!sourceRef)throw Error('缺少拖放源文件引用，请重新选择文件')
    args.query=sourceRef
  }
  return {...args,handle:String(w.windowId),pid:w.pid,title:w.title,childPid:w.childPid||0,dialog}
}
module.exports={nativeRequest}
