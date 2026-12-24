const release='https://github.com/0HZAL0/pi-desktop/releases'
const form='https://www.selenium.dev/selenium/web/web-form.html'
module.exports={
  canvas:{title:'在临时画布中绘制图形',url:'https://excalidraw.com/',canvas:true,
    prompt:'请在 web 的空白画布中央绘制一个宽度大于高度的矩形，核实画布已发生变化。'},
  shape:{title:'修改临时画布中的图形',url:'https://excalidraw.com/',canvas:true,editShape:true,
    prompt:'把 web 中已选中的矩形轮廓改成红色，再向右平移 100 像素，不改变大小与纵向位置。核对颜色和位置。'},
  page:{title:'读取指定网页',custom:true,prompt:'请从 web 读取本页的主要内容，提取三条有依据的信息。'},
  pair:{title:'核对两个网页',custom:true,paired:true,prompt:'分别读取 web 和 other 两个网页，比较它们的主要内容，并注明每条信息来自哪个页面。'},
  picturePage:{title:'查看指定网页截图',custom:true,perception:'image',prompt:'观察 web 的网页截图，说明主要内容和布局。细节看不清时请放大相应区域。'},
  textPage:{title:'识别指定网页的文字',custom:true,perception:'ocr',prompt:'使用 web 的本机 OCR 读取网页标题和要点，有歧义时请放大局部再核对。'},
  saved:{title:'读取专用浏览器中的网页',persistent:true,custom:true,prompt:'请从 web 读取当前页面的主要内容并概括要点。'},
  dynamic:{title:'展开动态输入框',url:'https://www.selenium.dev/selenium/web/dynamic.html',editable:true,
    reveal:'Reveal a new input',prompt:'在 web 网页中展开隐藏的输入框，填入“动态中文测试”，核实后停止。'},
  frame:{title:'读取嵌套表单',url:'https://www.selenium.dev/selenium/web/iframes.html',
    frameUrl:'https://www.selenium.dev/selenium/web/formPage.html',prompt:'读取 web 内嵌表单中以 Eggs 开头的一组选项，只回答紧跟在 Eggs 后面的选项名称。'},
  release:{title:'查看 GitHub 发布页',url:release,prompt:'请读取 web 中 Pi Desktop 最新正式版的版本号。只回答版本号，格式 vX.Y.Z。'},
  form:{title:'填写网页表单',url:form,editable:true,prompt:'将“原型验证中文”填入 web 中 Text input 的单行文本框，不提交。'},
  editor:{title:'输入写字板正文',editor:true,prompt:'请在 editor 写字板空白正文输入“桌面测试 123”，核实结果。'},
  notepad:{title:'填写临时记事本文档',notepad:true,prompt:'请在 editor 指定的空白记事本中输入“北京 今天 25”，核实正文。'},
  electron:{title:'读取 VS Code 测试文档',electron:true,prompt:'读取 editor 中单独打开的 VS Code 测试文档，回答其中记录的城市名，只输出城市名。'},
  transfer:{title:'从 GitHub 整理到写字板',url:release,editor:true,prompt:'读取 web 中 Pi Desktop 最新正式版版本号，把版本号以 vX.Y.Z 格式写入 editor 写字板。只写版本号并核实。'},
  excel:{title:'从 GitHub 整理到 Excel',url:release,excel:true,prompt:'从 web 中查找 Pi Desktop 最新正式版版本号，在 excel 工作簿的 A1 中只填版本号（格式 vX.Y.Z）。请核对填写结果。'},
  table:{title:'把网页比价结果写入 Excel',url:'https://books.toscrape.com/',excel:true,table:true,
    prompt:'查阅 web，把 Soumission 和 Tipping the Velvet 按价格从低到高填入 excel 的 A1:B2。每行左侧书名，右侧是价格数字，保留两位小数。不要表头或货币符号。核对副本回读。'},
  vision:{title:'识别网页中的颜色',url:form,perception:'image',prompt:'请用 web 的 image 工具观察页面，判断 Color picker 当前色块的主要颜色，只回答一个中文颜色名。'},
  ocr:{title:'用本机 OCR 读取网页标题',url:form,perception:'ocr',prompt:'请用 web 的 ocr 工具识别网页上方最大的英文标题，注意合并被拆分的单词。仅回答该标题。'}
}
