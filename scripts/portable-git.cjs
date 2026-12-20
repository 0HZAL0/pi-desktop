const fs=require('node:fs'),path=require('node:path')
const {execFileSync}=require('node:child_process')
const {createHash,randomUUID}=require('node:crypto')
const {tools}=require('../desktop/portable/git.cjs')
const name='PortableGit-2.56.1.2-64-bit.7z.exe'
const tag='v2.56.1.windows.2'
const sha256='61c3b2828a05e801c8b0f70abfd6df3d8af8c25dfd117d96aadb28f6f326f391'
const url='https://github.com/git-for-windows/git/releases/download/'+tag+'/'+name
function verify(archive){
  if(createHash('sha256').update(fs.readFileSync(archive)).digest('hex')!==sha256)
    throw Error('PortableGit SHA-256 不匹配，已停止构建 · '+archive)
}
function download(){
  const cache=path.resolve(__dirname,'../dist/portable/vendor')
  const archive=path.join(cache,name)
  if(fs.existsSync(archive)){verify(archive);return archive}
  fs.mkdirSync(cache,{recursive:true})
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
  const git=tools(app)
  // Extract the verified SFX as an archive. Never execute its setup program.
  execFileSync(seven,['x','-y','-o'+git.root,download()],{windowsHide:true,stdio:'inherit'})
  if(!git.available()||!fs.existsSync(path.join(git.root,'LICENSE.txt')))throw Error('PortableGit 文件不完整')
  fs.writeFileSync(path.join(app,'PortableGit.txt'),[
    'Git for Windows '+tag,name,'SHA-256 '+sha256,url,
    'Sources: https://github.com/git-for-windows/git/tree/'+tag,
    'Build scripts and component sources: https://github.com/git-for-windows/build-extra',
    'Licenses: Git/LICENSE.txt, Git/usr/share/licenses and Git/ucrt64/share/licenses',''
  ].join('\r\n'))
  const home=path.join(path.dirname(path.dirname(app)),'git-check')
  fs.mkdirSync(home)
  const win=process.env.SystemRoot
  const env=git.environment({SystemRoot:win,WINDIR:win,COMSPEC:process.env.COMSPEC,
    HOME:home,USERPROFILE:home,TEMP:home,TMP:home,PATHEXT:process.env.PATHEXT},[path.join(win,'System32'),win].join(';'))
  const run=(exe,args)=>execFileSync(exe,args,{cwd:home,env,windowsHide:true,encoding:'utf8'}).trim()
  const version='git version '+tag.slice(1)
  if(run(git.git,['--version'])!==version||
     run(git.bash,['-c','set -eu; test -n "$BASH_VERSION"; printf "ok\\n" | grep -q ok; git --version'])!==version)
    throw Error('内置 Git Bash 自检失败')
  console.log('PASS PortableGit',tag,sha256)
}
module.exports={bundle,verify}
