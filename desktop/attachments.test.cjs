const test=require('node:test'),assert=require('node:assert/strict')
const {parse,isolated}=require('./attachment-parser.cjs')
const {kind,skip}=require('./attachment-types.js')
const {zipSync,strToU8}=require('fflate')
const zip=entries=>zipSync(Object.fromEntries(Object.entries(entries).map(([k,v])=>[k,strToU8(v)])))
const read=(name,body)=>parse({name,bytes:typeof body==='string'?Buffer.from(body):body})
test('附件扩展名白名单和目录排除',()=>{
  for(const n of ['Dockerfile','code.tsx','readme.MD','test.ps1','字幕.vtt','table.tsv'])assert.equal(kind(n),'text')
  assert.equal(kind('page.bmp'),'image')
  assert.equal(kind('test.pdf.exe'),undefined)
  for(const n of ['.env','src/.git/config','a/node_modules/x.js','secrets.json'])assert.ok(skip(n))
})
test('二进制、空文件、乱码不静默替换',async()=>{
  for(const b of [Buffer.from([0xff]),Buffer.from([0,1]),''])await assert.rejects(read('x.txt',b))
  assert.equal((await read('x.txt',Buffer.from('\uFEFF测试','utf16le'))).rows[0][1],'测试')
})
test('后台解析限制和输入验证',async()=>{
  const file={name:'x.md',bytes:Buffer.from('附件内容')}
  await assert.rejects(isolated(file,1),/超限/)
  assert.equal((await isolated(file,100)).rows[0][1],'附件内容')
})
test('Word 混合段落和表格按阅读顺序，解码实体',async()=>{
  const xml='<w:document><w:body><w:p><w:r><w:t>甲 &amp; 乙</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>表格</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:t>结束</w:t></w:r></w:p></w:body></w:document>'
  assert.equal((await read('note.docx',zip({'word/document.xml':xml}))).rows[0][1],'甲 & 乙\n表格\n结束')
})
test('工作表名称、共享字符串、行号、空列与缓存值',async()=>{
  const sheet='<worksheet><sheetData><row r="3"><c t="s" r="B3"><v>0</v></c><c r="D3"><f>1+2</f><v>3</v></c></row></sheetData></worksheet>'
  const result=await read('x.xlsx',zip({
    'xl/workbook.xml':'<workbook><sheets><sheet name="预算" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml':'<sst><si><t>金额</t></si></sst>',
    'xl/worksheets/sheet2.xml':sheet
  }))
  assert.deepEqual(result.rows,[['预算','行 3\t\t金额\t\t3']])
})
test('PPTX 多页与段落',async()=>{
  const slide=s=>'<p:sld><a:p><a:r><a:t>'+s+'</a:t></a:r></a:p></p:sld>'
  const result=await read('x.pptx',zip({'ppt/slides/slide10.xml':slide('10'),'ppt/slides/slide2.xml':slide('2')}))
  assert.deepEqual(result.rows.map(r=>r[1]),['2','10'])
})
test('网页预览离线移除脚本并单独保留源码，RTF 支持 Unicode',async()=>{
  const result=await read('page.html','<script>bad()</script><p>安全 &amp; 内容</p><img src="https://example.invalid/x">')
  assert.equal(result.rows[0][1],'安全 & 内容')
  assert.match(result.rows[1][1],/bad/)
  assert.match((await read('x.rtf','{\\rtf1\\ansi{\\fonttbl unused}\\u20013?\\u25991?}')).rows[0][1],/^中文$/)
})
test('EPUB 使用 spine 阅读顺序',async()=>{
  const result=await read('x.epub',zip({
    'META-INF/container.xml':'<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
    'OPS/book.opf':'<package><manifest><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="b"/><itemref idref="a"/></spine></package>',
    'OPS/a.xhtml':'<p>A</p>','OPS/b.xhtml':'<p>B</p>'
  }))
  assert.deepEqual(result.rows.map(r=>r[1]),['B','A'])
})
test('ZIP 不落盘、过滤路径与未支持文件、校验实际大小',async()=>{
  assert.deepEqual((await read('x.zip',zip({'a.md':'正文','.env':'hidden','node_modules/x.js':'dep','b.exe':'binary'}))).rows,[['a.md','正文']])
  await assert.rejects(read('x.zip',zip({'../outside.txt':'bad'})))
  const corrupt=Buffer.from(zip({'a.txt':'bad'}))
  corrupt.writeUInt32LE(15000000,corrupt.indexOf(Buffer.from('504b0102','hex'))+24)
  await assert.rejects(read('x.zip',corrupt),/12 MB/)
})
test('项目路径清单不读正文，跳过隐藏文件、链接、依赖和二进制',async t=>{
  const fs=require('node:fs'),path=require('node:path')
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pi-att-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  fs.mkdirSync(path.join(root,'src'))
  fs.mkdirSync(path.join(root,'node_modules'))
  fs.symlinkSync(path.join(root,'src'),path.join(root,'linked'),'junction')
  for(const n of ['.env','a.bin','src/a.js','node_modules/index.js'])fs.writeFileSync(path.join(root,n),'sensitive')
  const out=await require('./attachment-project.cjs').list(root)
  assert.deepEqual(out.rows.map(t=>t.name),['src','a.js'])
  assert.ok(!JSON.stringify(out).includes('sensitive'))
})
test('知识库转存仅限有效范围，拒绝重复内容',async()=>{
  const library={},memory=require('./memory.cjs').memory({library,owner:()=>({id:'1',mode:0}),persist:(k,v)=>library[k]=v})
  const args={id:'1',op:'attachment',scope:'global',title:'测试',body:'仅保存选择'}
  await assert.rejects(memory({...args,scope:'other'}))
  await memory(args)
  await assert.rejects(memory(args))
  assert.ok(library.notes[0].doc)
  assert.equal((await memory({id:'1',op:'rank',q:'选择'}))[0].block,args.body)
})
