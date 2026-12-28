// Public document reader. No browser profile, cookies, redirects or proxy.
const https=require('node:https'),dns=require('node:dns/promises')
const {BlockList,isIP}=require('node:net')
const sanitize=require('sanitize-html')
const reserved=new BlockList()
for(const [address,bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],
  ['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]
])reserved.addSubnet(address,bits)
function normalize(raw){
  let url
  try{if(typeof raw==='string'&&raw.length<=2048)url=new URL(raw)}catch{}
  if(!url||url.protocol!=='https:'||url.port||url.username||url.password||/[?#]/.test(url.href)||
    !url.hostname.includes('.')||isIP(url.hostname)||!/^([a-z0-9-]+\.)+[a-z]{2,63}$/.test(url.hostname)||
    /\.(local|internal|localhost|lan|home|test|invalid|onion)$/.test(url.hostname))
    throw Error('请输入不含账号、参数或片段的公开 HTTPS 网页地址')
  return url.href
}
function pin(addresses){
  if(!addresses.length||addresses.some(ip=>isIP(ip)!==4||reserved.check(ip)))throw Error('只能读取公开网页')
  return addresses[0]
}
function extract(type,bytes){
  const mime=type.split(';')[0].trim().toLowerCase()
  if(!['text/html','text/plain'].includes(mime))throw Error('只支持 HTML 和纯文本网页')
  const text=new TextDecoder(/charset\s*=\s*["']?(gbk|gb2312|gb18030)/i.test(type)?'gb18030':'utf8',{fatal:true}).decode(bytes)
  if(mime==='text/plain')return text.trim()
  const out=[]
  sanitize(text,{allowedTags:[],allowedAttributes:{},nonTextTags:['script','style','noscript','template','svg','head','iframe','form'],
    textFilter(value){out.push(value);return ''}})
  return out.join(' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').replace(/[ \t]+/g,' ').replace(/ *[\r\n]+ */g,'\n').trim()
}
async function read(raw,active=()=>true){
  const url=new URL(normalize(raw))
  const resolver=new dns.Resolver({timeout:2500,tries:2})
  const address=pin(await resolver.resolve4(url.hostname))
  if(!active())throw Error('网页授权已变化')
  return new Promise((resolve,reject)=>{
    const request=https.get(url,{agent:false,family:4,lookup:(_,options,cb)=>cb(null,address,4),
      headers:{Accept:'text/html, text/plain','Accept-Encoding':'identity'}},res=>{
      const parts=[]
      let total=0
      res.on('error',()=>reject(Error('网页读取中断')))
      if(res.statusCode!==200||res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){
        reject(Error('网页不可用，不跟随重定向'));res.destroy();return
      }
      res.on('data',chunk=>{
        total+=chunk.length
        if(total>2097152){reject(Error('网页超过 2 MB'));res.destroy();return}
        parts.push(chunk)
      })
      res.on('end',()=>{
        try{resolve(extract(res.headers['content-type']||'',Buffer.concat(parts)))}
        catch{reject(Error('网页格式或编码不支持'))}
      })
    })
    const timer=setTimeout(()=>request.destroy(Error('timeout')),12000)
    request.on('close',()=>clearTimeout(timer))
    request.on('error',()=>reject(Error('无法读取公开 HTTPS 网页')))
  })
}
module.exports={normalize,pin,extract,read}
