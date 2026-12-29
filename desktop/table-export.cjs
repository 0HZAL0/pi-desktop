const {zipSync,strToU8}=require('fflate')
const xml=s=>s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function column(i){
  let label=''
  for(++i;i;i=Math.floor((i-1)/26))label=String.fromCharCode(65+(i-1)%26)+label
  return label
}
function prepare({rows,format}){
  const cols=rows?.[0]?.length
  if(!Array.isArray(rows)||!cols||cols>1024||rows.length*cols>200000||
    rows.some(row=>!Array.isArray(row)||row.length!==cols||row.some(s=>typeof s!=='string')))throw Error('表格格式无效或超过 20 万格')
  if(Buffer.byteLength(JSON.stringify(rows))>16777216)throw Error('表格超过 16 MB')
  if(format==='json')return Buffer.from(JSON.stringify(rows,null,2))
  if(format==='csv'){
    const escape=s=>'"'+(/^(?:[\t\r\n]|\s*[=+@\-＝＋＠－])/.test(s)&&!/^[-+]?[0-9]+(?:\.[0-9]+)?$/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
    return Buffer.from('\ufeff'+rows.map(row=>row.map(escape).join(',')).join('\r\n'))
  }
  if(format!=='xlsx')throw Error('未知的表格格式')
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const links=(type,target)=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>'
  const book='application/vnd.openxmlformats-officedocument.spreadsheetml.'
  const sheet=rows.map((row,r)=>'<row r="'+(r+1)+'">'+row.map((s,i)=>{
    if(s.length>32767)throw Error('Excel 单元格超过 32767 字符，请改用 CSV 或 JSON')
    const cell='<c r="'+column(i)+(r+1)+'"'
    if(r&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)&&s.replace(/\D/g,'').length<=15)return cell+'><v>'+s+'</v></c>'
    return cell+' t="inlineStr"><is><t xml:space="preserve">'+xml(s.replace(/_x[0-9a-f]{4}_/gi,t=>'_x005F_'+t.slice(1)))+'</t></is></c>'
  }).join('')+'</row>').join('')
  return zipSync({
    '[Content_Types].xml':strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+book+'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+book+'worksheet+xml"/></Types>'),
    '_rels/.rels':strToU8(links('officeDocument','xl/workbook.xml')),
    'xl/workbook.xml':strToU8('<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="表格" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels':strToU8(links('worksheet','worksheets/sheet1.xml')),
    'xl/worksheets/sheet1.xml':strToU8('<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><sheetData>'+sheet+'</sheetData></worksheet>')
  },{level:1})
}
async function download(win,args){
  const bytes=prepare(args)
  const result=await require('electron').dialog.showSaveDialog(win,{defaultPath:'表格.'+args.format,properties:['showOverwriteConfirmation']})
  if(result.canceled||!result.filePath)return false
  await require('./save-file.cjs').destination(result.filePath)(bytes)
  return true
}
module.exports={prepare,download}
