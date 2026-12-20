const fs=require('node:fs'),path=require('node:path')
const {execFileSync}=require('node:child_process')
const {createHash,randomUUID}=require('node:crypto')
const {pythonEnvironment}=require('../desktop/portable/python.cjs')
const version='3.13.17'
const name='python.'+version+'.nupkg'
const sha256='dce409744b088f94c6e37ba41f8100c384c27e029e843237364c602d30d475e5'
const url='https://api.nuget.org/v3-flatcontainer/python/'+version+'/'+name
function verify(file){
  if(createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==sha256)
    throw Error('Python SHA-256 不匹配，已停止构建 · '+file)
}
function download(){
  const cache=path.resolve(__dirname,'../dist/portable/vendor')
  fs.mkdirSync(cache,{recursive:true})
  const archive=path.join(cache,name)
  if(fs.existsSync(archive)){verify(archive);return archive}
  const part=archive+'.'+randomUUID()+'.part'
  try{
    execFileSync('curl.exe',['--fail','--location','--proto','=https','--retry','2','--connect-timeout','20',
      '--max-time','300','--output',part,url],{windowsHide:true,stdio:'inherit'})
    verify(part)
    fs.renameSync(part,archive)
  }finally{fs.rmSync(part,{force:true})}
  return archive
}
function bundle(seven,app){
  const check=fs.mkdtempSync(path.join(path.dirname(path.dirname(app)),'python-check-'))
  const home=path.join(app,'Python')
  execFileSync(seven,['x','-y','-o'+check,download(),'tools/*','-r'],{windowsHide:true,stdio:'inherit'})
  fs.renameSync(path.join(check,'tools'),home)
  const python=path.join(home,'python.exe')
  const exe=fs.readFileSync(python)
  if(exe.readUInt16LE(exe.readUInt32LE(60)+4)!==0x8664)throw Error('需要 x64 Python')
  const win=process.env.SystemRoot
  const env={SystemRoot:win,WINDIR:win,COMSPEC:process.env.COMSPEC,PATHEXT:process.env.PATHEXT,
    HOME:check,USERPROFILE:check,TEMP:check,TMP:check,APPDATA:check,LOCALAPPDATA:check,PATH:path.join(win,'System32')}
  execFileSync(python,['-I','-B',path.join(__dirname,'configure-portable-python.py')],{env,cwd:check,windowsHide:true})
  fs.copyFileSync(python,path.join(home,'python3.exe'))
  fs.writeFileSync(path.join(app,'PortablePython.txt'),[
    'CPython '+version+' Windows x64, pip 26.2.2',url,'SHA-256 '+sha256,
    'Sources: https://github.com/python/cpython/tree/v'+version+' and https://github.com/pypa/pip/tree/26.2.2',
    'Licenses: Python/LICENSE.txt and Python/Lib/site-packages/pip-26.2.2.dist-info/licenses/',
    'Pi Desktop Portable adds relative pip launchers and adapts pip/_internal/operations/install/wheel.py',
    'to generate relocatable entry points for the portable Python user directory.',''
  ].join('\r\n'))
  const scoped=pythonEnvironment(app,path.join(check,'Data'),env)
  for(const [exe,args] of [['python',['-m','pip','--version']],['python3',['-m','pip','--version']],
    ['pip',['--version']],['pip3',['--version']]]){
    const result=execFileSync(path.join(home,exe+'.exe'),args,{env:scoped,cwd:check,encoding:'utf8',windowsHide:true})
    if(!result.startsWith('pip 26.2.2 ')||!result.includes(home))throw Error('便携 Python 自检失败 · '+result)
  }
  console.log('PASS Python',version,'pip 26.2.2',sha256)
}
module.exports={bundle,verify}
