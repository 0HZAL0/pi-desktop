const fs=require('node:fs'),path=require('node:path')
const {ensure}=require('./paths.cjs')

// Only the portable agent and workbench inherit these values. The Windows
// user scheme derives both site-packages and Scripts from PYTHONUSERBASE.
function pythonEnvironment(appFolder,data,env,project){
  if(project&&!/^[a-f0-9-]{36}$/.test(project))throw Error('无效的项目环境')
  const home=path.join(appFolder,'Python')
  for(const item of ['python.exe','python3.exe','python313.dll','pip.exe','pip3.exe','Lib/site-packages/pip/__main__.py']){
    if(!fs.lstatSync(path.join(home,item),{throwIfNoEntry:false})?.isFile())
      throw Error('便携 Python 不完整，请从压缩包恢复 App\\Python · '+item)
  }
  const base=ensure(path.join(data,project?'python-'+project:'python'))
  const version=ensure(path.join(base,'Python313'))
  const scripts=ensure(path.join(version,'Scripts'))
  ensure(path.join(version,'site-packages'))
  return {
    ...env,
    PATH:[home,scripts,env.PATH].filter(Boolean).join(path.delimiter),
    PYTHONHOME:home,PYTHONUSERBASE:base,PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1',
    PIP_USER:'1',PIP_CONFIG_FILE:'nul',PIP_DISABLE_PIP_VERSION_CHECK:'1',
    PIP_CACHE_DIR:ensure(path.join(base,'cache')),PIP_NO_INPUT:'1'
  }
}
module.exports={pythonEnvironment}
