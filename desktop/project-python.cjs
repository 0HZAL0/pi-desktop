const fs=require('node:fs'),path=require('node:path')
// Inspection only. Never launch an interpreter to identify it.
function detect(folder,portable,env=process.env){
  const candidates=[]
  if(portable){
    if(env.PYTHONHOME)candidates.push(path.join(env.PYTHONHOME,'python.exe'))
  }else{
    for(const dir of ['.venv','.venv-pi','venv'])candidates.push(path.join(folder,dir,'Scripts','python.exe'))
    if(env.LOCALAPPDATA)for(const v of ['314','313','312','311','310'])
      candidates.push(path.join(env.LOCALAPPDATA,'Programs','Python','Python'+v,'python.exe'))
    for(const dir of (env.PATH||'').split(path.delimiter)){
      if(path.isAbsolute(dir)&&!dir.startsWith('\\')&&!/WindowsApps/i.test(dir))candidates.push(path.join(dir,'python.exe'))
    }
  }
  for(const file of candidates){
    try{
      if(fs.lstatSync(file).isFile()&&fs.realpathSync(file).toLowerCase()===file.toLowerCase())return file
    }catch{}
  }
}
module.exports={detect}
