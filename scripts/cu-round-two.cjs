// Replacement set for a new independent 300-run qualification. No debug trials.
const cases=require('./cu-cases.cjs')
const source=require('../desktop/cu/scenarios.cjs')
const install=cases.tasks.docs.scope.url
module.exports={
  browsers:{group:'普通网页',scope:{url:'https://playwright.dev/docs/browsers'},
    prompt:'查阅 web 的 Playwright 浏览器文档，使用 npx 安装全部默认浏览器的基本命令是什么？仅给出命令，不加额外参数或 Markdown。',
    check:({answer})=>answer.trim()==='npx playwright install'},
  catalog:{group:'复杂网页',scope:{url:cases.tasks.price.scope.url,second:install},
    prompt:'在 web 查阅 Tipping the Velvet 的标价，在 other 查找使用 npm 初始化 Playwright 项目的默认命令。仅输出价格数字和命令，价格保留两位小数，用一个竖线分隔，竖线两边不能有空格。命令内部保留空格。',
    check:({answer})=>answer.trim()==='53.74|npm init playwright@latest'},
  shipment:{group:'Windows',scope:{electron:true,variant:'shipment'},
    prompt:'读取 editor 的物流测试记录。货物是从哪座城市发出的？只回答城市名。',
    check:({answer})=>answer.trim()==='大连'},
  leftward:{group:'自绘',scope:{canvas:true,url:source.canvas.url,wide:'laptop'},
    prompt:'在 web 的空白画布上画一支水平指向左方的箭头。长度超过 180 像素，起点和终点高度要相同。',
    check:({drawing:d})=>d?.tool==='Arrow'&&d.pixels>=80&&d.x-d.X>180&&Math.abs(d.Y-d.y)<=2},
  filecommand:{group:'跨应用',scope:{url:install,notepad:true},
    prompt:'在 web 查阅 Playwright 默认项目安装命令，将完整的 npm 初始化命令写入 editor 记事本并保存。只写命令本身，不要格式标记。',
    check:({app})=>app==='npm init playwright@latest'}
}
