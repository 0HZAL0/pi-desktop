const path=require('node:path').posix
const {inflateRawSync,crc32}=require('node:zlib')
const {XMLParser}=require('fast-xml-parser')
const {kind,skip,ext}=require('./attachment-types.js')
const limit=12_000_000
// Read only whitelisted entries into bounded buffers, never unpack to disk.
function archive(input,accept){
  const b=Buffer.from(input)
  const bad=()=>{throw Error('压缩包损坏、加密或格式不受支持')}
  const end=b.lastIndexOf(Buffer.from('504b0506','hex'))
  if(end<0||end+22>b.length||end+22+b.readUInt16LE(end+20)!==b.length)bad()
  const count=b.readUInt16LE(end+10)
  if(count>2000)throw Error('压缩包最多 2000 项')
  let off=b.readUInt32LE(end+16),total=0
  const entries=new Map()
  for(let i=0;i<count;i++){
    if(off+46>end||b.readUInt32LE(off)!==0x02014b50)bad()
    const flags=b.readUInt16LE(off+8),method=b.readUInt16LE(off+10),crc=b.readUInt32LE(off+16)
    const size=b.readUInt32LE(off+20),raw=b.readUInt32LE(off+24),len=b.readUInt16LE(off+28),local=b.readUInt32LE(off+42)
    const name=b.toString('utf8',off+46,off+46+len)
    off+=46+len+b.readUInt16LE(off+30)+b.readUInt16LE(off+32)
    if(off>end||len>1024||/^(\/|[a-z]:)|[\\\0]|(^|\/)\.\.(\/|$)/i.test(name))bad()
    if(!accept(name)||name.endsWith('/'))continue
    if((total+=raw)>limit)throw Error('文档解压后超过 12 MB，请拆分文件')
    if(flags&1||![0,8].includes(method)||entries.has(name)||local+30>end||b.readUInt32LE(local)!==0x04034b50)bad()
    const start=local+30+b.readUInt16LE(local+26)+b.readUInt16LE(local+28)
    if(start+size>end)bad()
    const data=b.subarray(start,start+size)
    const out=method===8?inflateRawSync(data,{maxOutputLength:raw||1}):data
    if(out.length!==raw||crc32(out)!==crc)bad()
    entries.set(name,out)
  }
  return entries
}
function decode(bytes){
  const enc=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8'
  let value
  try{value=new TextDecoder(enc,{fatal:true}).decode(bytes)}
  catch{throw Error('无法解码，请另存为 UTF-8 文本')}
  if(value.includes('\0'))throw Error('含二进制内容，请选择文本文件')
  return value
}
const entities=s=>String(s).replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi,(_,k)=>k[0]==='#'?String.fromCodePoint(k[1]==='x'?parseInt(k.slice(2),16):Number(k.slice(1))):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[k]??_)
function xml(data,ordered=false){
  if(!data)throw Error('文档缺少正文或目录')
  const s=decode(data)
  if(/<!ENTITY/i.test(s))throw Error('不支持含自定义实体的文档')
  return new XMLParser({preserveOrder:ordered,ignoreAttributes:false,parseTagValue:false,trimValues:false,removeNSPrefix:true,processEntities:false}).parse(s)
}
const arr=x=>x==null?[]:Array.isArray(x)?x:[x]
function text(t){
  if(t==null)return ''
  if(typeof t!=='object')return entities(t)
  if(Array.isArray(t))return t.map(text).join('')
  return text(t['#text']??t.t??t.r)
}
function paragraphs(data){
  const lines=[]
  let line=''
  function visit(nodes,depth=0){
    if(depth>100)throw Error('文档层级过深')
    for(const n of nodes){
      const key=Object.keys(n)[0]
      if(key==='t')line+=text(n.t)
      else if(key==='tab')line+='\t'
      else if(key==='br')line+='\n'
      else if(Array.isArray(n[key])&&!['del','instrText'].includes(key))visit(n[key],depth+1)
      if(key==='p'){if(line.trim())lines.push(line);line=''}
    }
  }
  visit(xml(data,true))
  return lines
}
function office(file,structured=false){
  const type=ext(file.name)
  const entries=archive(file.bytes,n=>/^(word\/document|xl\/(sharedStrings|workbook|worksheets\/sheet\d+)|ppt\/slides\/slide\d+)\.xml$|^xl\/_rels\/workbook.xml.rels$/.test(n))
  const names=[...entries.keys()].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))
  if(type==='docx')return paragraphs(entries.get('word/document.xml')).map((s,i)=>['段落 '+(i+1),s])
  if(type==='pptx')return names.filter(n=>n.startsWith('ppt/')).map(n=>['幻灯片 '+n.match(/\d+/)[0],paragraphs(entries.get(n)).join('\n')])
  const get=k=>entries.has(k)?xml(entries.get(k)):{}
  const shared=arr(get('xl/sharedStrings.xml').sst?.si).map(text)
  const sheets=arr(get('xl/workbook.xml').workbook?.sheets?.sheet)
  const rels=arr(get('xl/_rels/workbook.xml.rels').Relationships?.Relationship)
  const labels=new Map(sheets.map((sheet,i)=>{
    const target=rels.find(r=>r['@_Id']===sheet['@_id'])?.['@_Target']||'worksheets/sheet'+(i+1)+'.xml'
    return [path.resolve('/xl',target).slice(1),entities(sheet['@_name'])]
  }))
  let total=0
  return names.filter(n=>n.includes('worksheets/')).flatMap(n=>{
    const sheet=labels.get(n)||path.basename(n,'.xml')
    let last=0
    return arr(get(n).worksheet?.sheetData?.row).map(r=>{
      const refs=arr(r.c).map(c=>c['@_r']).filter(Boolean)
      const number=Number(r['@_r']??refs[0]?.match(/\d+$/)?.[0]??last+1)
      if(!Number.isInteger(number)||number<=last||number>1048576||
        refs.some(ref=>!(/^[A-Z]{1,3}\d+$/.test(ref))||Number(ref.match(/\d+$/)[0])!==number))throw Error('工作表行坐标异常')
      last=number
      const cells=[]
      for(const c of arr(r.c)){
        const col=c['@_r']?.match(/^[A-Z]{1,3}/)?.[0]
        const index=col?[...col].reduce((a,ch)=>a*26+ch.charCodeAt(0)-64,0)-1:cells.length
        if(index>16383||index in cells)throw Error('工作表列坐标异常')
        const value=c['@_t']==='s'?shared[+c.v]||'':text(c.is??c.v??c.f)
        if((total+=value.length+Math.max(0,index-cells.length)+1)>limit)throw Error('表格内容过大')
        cells[index]=value
      }
      const record=[sheet+' · 行 '+number,cells.join('\t')]
      if(structured)record.push(cells)
      return record
    })
  })
}
function html(source){
  return entities(require('sanitize-html')(source.replace(/<\/(?:p|div|h[1-6]|li|tr)>|<br\s*\/?>/gi,'\n'),{allowedTags:[],allowedAttributes:{},nonTextTags:['script','style','textarea','noscript','head','iframe']})).trim()
}
function book(file){
  const entries=archive(file.bytes,n=>/\.(x?html?|opf)$|^META-INF\/container.xml$/i.test(n))
  const opf=arr(xml(entries.get('META-INF/container.xml')).container.rootfiles.rootfile)[0]['@_full-path']
  const pkg=xml(entries.get(opf)).package
  const items=new Map(arr(pkg.manifest.item).map(t=>[t['@_id'],t['@_href']]))
  return arr(pkg.spine.itemref).map((item,i)=>{
    const key=path.join(path.dirname(opf),decodeURIComponent(items.get(item['@_idref'])))
    if(!entries.has(key))throw Error('EPUB 章节缺失或受保护')
    return ['章节 '+(i+1),html(decode(entries.get(key)))]
  })
}
function rtf(bytes){
  const s=Buffer.from(bytes).toString('latin1')
  if(!s.startsWith('{\\rtf'))throw Error('RTF 文件头无效')
  const codec=new TextDecoder(/\\ansicpg936\b/.test(s)?'gbk':'windows-1252')
  const stack=[]
  let hidden=false,uc=1,fallback=0,out=''
  for(const [t] of s.matchAll(/\\(?:[a-z]+-?\d* ?|[^a-z'])|(?:\\'[a-f\d]{2})+|[{}]|[^{}\\\r\n]+/gi)){
    if(t==='{')stack.push([hidden,uc])
    else if(t==='}')[hidden,uc]=stack.pop()||[false,1]
    else if(/^\\(?:\*|(?:fonttbl|colortbl|stylesheet|info|pict|object|header|footer|fldinst)\b)/.test(t))hidden=true
    else if(!hidden){
      if(/^\\uc\d+/.test(t))uc=Number(t.slice(3))
      else if(/^\\u-?\d+/.test(t)){out+=String.fromCharCode(Number(t.slice(2)));fallback=uc}
      else if(/^\\(par|line)\b/.test(t))out+='\n'
      else if(/^\\tab\b/.test(t))out+='\t'
      else{
        const str=t.startsWith("\\'")?codec.decode(Buffer.from(t.replaceAll("\\'",''),'hex')):/^\\[\\{}]/.test(t)?t[1]:t.startsWith('\\')?'':codec.decode(Buffer.from(t,'latin1'))
        out+=str.slice(fallback);fallback=Math.max(0,fallback-str.length)
      }
    }
  }
  return out
}
function zippedText(file){
  const rows=[]
  for(const [name,data] of archive(file.bytes,n=>!skip(n)&&kind(n)==='text')){
    try{rows.push([name,decode(data)])}catch{rows.push([name,'','无法解码'])}
  }
  return rows
}
module.exports={office,decode,book,html,rtf,zippedText}
