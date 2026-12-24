const path=require('node:path'),fs=require('node:fs')

// The installed build never accepts source-tree keys, environment overrides
// or URLs from the renderer. Release configuration ships inside the app.
module.exports=function source(appDir,development){
  const local=path.join(appDir,'dist','plugin-feed')
  if(development){
    function readKeys(){
      const keys=[]
      if(fs.existsSync(local)){
        for(const name of fs.readdirSync(local).filter(n=>/^dev-key(?:-[a-f0-9]{16})?\.pem$/.test(n)))
          keys.push(fs.readFileSync(path.join(local,name),'utf8'))
      }
      return keys
    }
    return {local,keys:readKeys(),readKeys,label:'本机开发目录'}
  }
  const config=path.join(appDir,'desktop','plugin-origin.json')
  if(!fs.existsSync(config))return {keys:[],label:'正式目录尚未配置'}
  const {url,keys}=JSON.parse(fs.readFileSync(config,'utf8'))
  if(!Array.isArray(keys)||!keys.length||new URL(url).protocol!=='https:')throw Error('插件发行配置无效')
  return {url,keys,label:new URL(url).host}
}
