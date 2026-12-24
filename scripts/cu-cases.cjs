// Only public pages and disposable documents. Oracles stay in the evaluator.
const source=require('../desktop/cu/scenarios.cjs')
const sheet={excel:true},pad={editor:true}
const books='https://books.toscrape.com/'
const release=source.release.url
const main='https://playwright.dev/docs/intro'
const titles=new Map([[books,'Books to Scrape'],[main,'Installation'],[release,'0HZAL0/pi-desktop'],
  [source.form.url,'Web form'],[source.frame.url,'This page has iframes'],[source.dynamic.url,'dynamic.html'],
  [source.canvas.url,'Excalidraw']])
const tasks={}
function add(id,group,scope,prompt,check){
  tasks[id]={id,group,scope:{...scope,prompt:undefined,title:undefined},prompt,check}
}
const eq=value=>({answer})=>answer.trim().toLowerCase()===value.toLowerCase()
const field=value=>({field})=>field===value
const exact=value=>({app})=>app===value
const published=({answer,version})=>version&&answer.trim()===version
const transfer=({app,version})=>version&&app===version
add('release','普通网页',source.release,source.release.prompt,published)
add('form','普通网页',source.form,source.form.prompt,field('原型验证中文'))
add('docs','普通网页',{url:main},'查看 web 的 Playwright 安装文档，回答默认方式使用的 npm 初始化命令。只输出命令。',({answer})=>answer.replaceAll('`','').trim()==='npm init playwright@latest')
add('price','普通网页',{url:books},'在 web 中读出 Tipping the Velvet 的标价，直接回答含两位小数的数值，不要货币符号。',eq('53.74'))
add('frame','复杂网页',source.frame,source.frame.prompt,eq('Ham'))
add('dynamic','复杂网页',source.dynamic,source.dynamic.prompt,field('动态中文测试'))
add('compare','复杂网页',{url:books},'在 web 中比较 Soumission 和 Tipping the Velvet 的价格。只回答价格更低的书名。',eq('Soumission'))
add('tabs','复杂网页',{url:books,second:release},'分别查阅 web 和 other 两页，按「Soumission的数字价格|Pi最新正式版版本号」格式回答，不加空格，版本号带 v。',({answer,version})=>version&&answer.trim()==='50.10|'+version)
add('editor','Windows',pad,source.editor.prompt,exact('桌面测试 123'))
add('cell','Windows',sheet,'请在 excel 空白表 A1 输入“产品测试 135”，并核对。',exact('产品测试 135'))
add('notepad','Windows',{notepad:true},'请在 editor 指定的空白记事本中输入“北京 今天 25”，核实正文。',exact('北京 今天 25'))
add('electron','Windows',{electron:true},'读取 editor 中单独打开的 VS Code 测试文档，回答其中记录的城市名，只输出城市名。',eq('杭州'))
function draw(id,shape,prompt,direction){
  add(id,'自绘',{canvas:true,url:source.canvas.url},prompt,({drawing:d})=>d?.tool===shape&&d.pixels>=80&&direction(d.X-d.x,d.Y-d.y))
}
draw('rectangle','Rectangle',source.canvas.prompt,(x,y)=>Math.abs(x)>Math.abs(y)&&Math.abs(y)>25)
draw('ellipse','Ellipse','在 web 画布中央画一个竖向椭圆，高度要大于宽度。',(x,y)=>Math.abs(y)>Math.abs(x)&&Math.abs(x)>25)
draw('diamond','Diamond','在 web 中画一个菱形，宽和高都超过 100 像素。',(x,y)=>Math.min(Math.abs(x),Math.abs(y))>100)
draw('arrow','Arrow','在 web 的画布中画一支从左上指向右下的斜箭头。',(x,y)=>x>40&&y>40)
add('transfer','跨应用',source.transfer,source.transfer.prompt,transfer)
add('excel','跨应用',source.excel,source.excel.prompt,transfer)
add('booknote','跨应用',{url:books,...pad},'请在 web 查找 Soumission 的价格，只把数字写入 editor 写字板，保留两位小数。',exact('50.10'))
add('doccell','跨应用',{url:main,...sheet},'在 web 查找 Playwright 默认项目初始化的 npm 命令，把命令的前两个单词用一个空格隔开写进 excel 的 A1。',exact('npm init'))
function latest(text){
  const match=/(?:\bLatest\b|最新)/i.exec(text)
  if(!match)return
  const title=text.slice(Math.max(0,match.index-180),match.index)
  return [...title.matchAll(/\bv\d+\.\d+\.\d+\b/g)].at(-1)?.[0]
}
module.exports={tasks,titles,latest}
