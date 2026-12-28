const crypto=require('node:crypto')
const assistantName=require('./assistant-name.js')
const attachments=require('./attachment-record.cjs')
const {promisify}=require('node:util')
const {gzip,gunzip}=require('node:zlib')
const compress=promisify(gzip),expand=promisify(gunzip),scrypt=promisify(crypto.scrypt)
const limit=256*1024*1024
const digest=data=>crypto.createHash('sha256').update(data).digest()
const derive=(password,salt)=>scrypt(password,salt,32,{N:65536,r:8,p:1,maxmem:128*1024*1024})
const magic=Buffer.from('PIBK1')
async function pack(kind,payload,password='',version=''){
  if((payload.keys||payload.work||payload.reading)&&!password)throw Error('导出密钥必须设置密码')
  if(password&&password.length<8)throw Error('密码至少 8 位')
  const json=JSON.stringify({kind,version,date:Date.now(),payload})
  if(Buffer.byteLength(json)>limit)throw Error('备份超过 256 MB，请按项目或会话分批导出')
  const body=await compress(json)
  const header=Buffer.concat([magic,Buffer.from([password?1:0])])
  if(!password)return Buffer.concat([header,digest(body),body])
  const salt=crypto.randomBytes(16),iv=crypto.randomBytes(12)
  const cipher=crypto.createCipheriv('aes-256-gcm',await derive(password,salt),iv)
  cipher.setAAD(header)
  const encrypted=Buffer.concat([cipher.update(body),cipher.final()])
  return Buffer.concat([header,salt,iv,cipher.getAuthTag(),encrypted])
}
async function unpack(bytes,kind,password=''){
  if(!bytes.subarray(0,5).equals(magic)||bytes.length<39||bytes[5]>1)throw Error('备份格式无效或版本不受支持')
  let body
  if(bytes[5]){
    if(!password)throw Error('请输入备份密码')
    try{
      const key=await derive(password,bytes.subarray(6,22))
      const cipher=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(22,34))
      cipher.setAAD(bytes.subarray(0,6))
      cipher.setAuthTag(bytes.subarray(34,50))
      body=Buffer.concat([cipher.update(bytes.subarray(50)),cipher.final()])
    }catch{throw Error('密码不正确或备份已损坏')}
  }else{
    body=bytes.subarray(38)
    if(!digest(body).equals(bytes.subarray(6,38)))throw Error('备份完整性校验失败')
  }
  let result
  try{result=JSON.parse((await expand(body,{maxOutputLength:limit})).toString())}
  catch{throw Error('无法解压或解析备份')}
  if(result?.kind!==kind||!result.payload||!Number.isFinite(result.date))throw Error('请选择对应类型的备份文件')
  if((result.payload.keys||result.payload.work||result.payload.reading)&&!bytes[5])throw Error('拒绝导入未加密的密钥')
  return result
}
function readable(data,format){
  const versions=require('./message-versions.cjs')
  const chats=data.chats.map(versions.readingChat)
  if(format==='json')return JSON.stringify({...data,chats},null,2)
  const html=format==='html',md=format==='md'
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  let render
  if(html){
    const {Marked}=require('marked'),hl=require('highlight.js'),sanitize=require('sanitize-html')
    const parser=new Marked({renderer:{
      html:token=>esc(token.text),
      code({text,lang}){
        const language=lang?.split(/\s/)[0]
        const out=language&&hl.getLanguage(language)?hl.highlight(text,{language,ignoreIllegals:true}).value:esc(text)
        return '<pre><code>'+out+'</code></pre>'
      }
    }})
    render=s=>sanitize(parser.parse(s),{allowedAttributes:{span:['class'],a:['href']},allowedSchemes:['https','http'],allowProtocolRelative:false})
  }
  const chunks=html?['<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';img-src data:"><title>Pi Desktop</title><style>body{max-width:800px;margin:auto;padding:32px;font:16px/1.75 system-ui;background:#faf9f5;color:#302f2b;overflow-wrap:anywhere}h1{border-top:1px solid #ddd;padding-top:24px}h3,.hljs-keyword{color:#b44b29}pre{white-space:pre-wrap;background:#eeede9;padding:16px;border-radius:12px}td,th{border:1px solid #ccc;padding:6px}.hljs-string{color:#147148}.hljs-number,.hljs-title{color:#435ab0}img{max-width:100%}</style><body>']:[]
  for(const chat of chats){
    const title=chat.title.replace(/[\r\n]+/g,' ')
    chunks.push(html?'<h1>'+esc(title)+'</h1>':(md?'# ':'')+title)
    const byId=new Map(chat.entries.map(e=>[e.id,e]))
    for(const entry of chat.entries){
      const m=entry.message
      if(!m)continue
      const role=m.role==='assistant'?(assistantName({name:m.modelName,id:m.model})||'助手'):
        ({user:'用户',toolResult:'工具结果'})[m.role]||m.role
      const time=data.reading&&m.timestamp&&Number.isFinite(new Date(m.timestamp).getTime())?' · '+new Date(m.timestamp).toISOString():''
      const label=String(role+time).replace(/[\r\n]+/g,' ')
      chunks.push(html?'<h3>'+esc(label)+'</h3>':md?'### '+esc(label).replace(/[\\*_`\[\]]/g,'\\$&'):label)
      const content=m.content
      for(const p of Array.isArray(content)?content:[{text:content}]){
        if(p.type==='image'){
          const src=/^image\/(png|jpeg|webp|gif)$/.test(p.mimeType)?'data:'+p.mimeType+';base64,'+p.data:''
          chunks.push(src&&html?'<img alt="附件" src="'+esc(src).replaceAll('"','&quot;')+'">':src&&md?'![附件]('+src+')':'[图片]')
          continue
        }
        const text=String(p.text??p.thinking??JSON.stringify(p))
        chunks.push(html?(m.role==='assistant'&&p.type==='text'?render(text):'<pre>'+esc(text)+'</pre>'):text)
      }
      // Legacy attachments already appear in the message. Only path references
      // need their verified snapshot restored for human-readable exports.
      const layout=attachments.read(entry,byId.get(entry.parentId))
      for(const file of layout?.files??[]){
        if(!file.path||file.pathOnly)continue
        const text='附件 '+file.name+'\n'+file.body
        chunks.push(html?'<pre>'+esc(text)+'</pre>':text)
      }
      if(m.errorMessage)chunks.push(html?esc(m.errorMessage):m.errorMessage)
    }
  }
  if(html)chunks.push('</body></html>')
  return chunks.join('\n\n')
}
module.exports={pack,unpack,readable,limit,reading:(...args)=>require('./reading-export.cjs').produce(...args)}
