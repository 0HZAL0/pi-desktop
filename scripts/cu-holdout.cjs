// A fixed, single-use set. Only for the final four runs per model. No executor probes.
const cases=require('./cu-cases.cjs')
const source=require('../desktop/cu/scenarios.cjs')
const cli='https://playwright.dev/docs/test-cli'
const intro=cases.tasks.docs.scope.url
const book=cases.tasks.price.scope.url
module.exports={
  cli:{group:'普通网页',scope:{url:cli},prompt:'查阅 web 文档，使用 npx 运行全部 Playwright 测试的基本命令是什么？只输出不带可选参数的命令。',
    check:({answer})=>answer.trim().replaceAll('`','')==='npx playwright test'},
  sites:{group:'复杂网页',scope:{url:intro,second:source.release.url},prompt:'分别查阅 web 安装文档和 other 发布页。用竖线分隔默认 npm 初始化命令和带 v 的最新正式版版本号，只输出这两项。',
    check:({answer,version})=>version&&answer.trim()==='npm init playwright@latest|'+version},
  inventory:{group:'Windows',scope:{electron:true,variant:true},prompt:'请查阅 editor 中的库存测试资料，只回答仓库位置的城市名。',
    check:({answer})=>answer.trim()==='西安'},
  diagonal:{group:'自绘',scope:{canvas:true,url:source.canvas.url,wide:true},prompt:'在 web 的空白画布上画一条没有箭头的斜直线，从左下向右上延伸，两端的横向和纵向距离都要大于 80 像素。',
    check:({drawing:d})=>d?.tool==='Line'&&d.pixels>=80&&d.X-d.x>80&&d.y-d.Y>80},
  pricefile:{group:'跨应用',scope:{url:book,notepad:true},prompt:'查找 web 中 Tipping the Velvet 的标价，把数字部分写入 editor 记事本并保存。保留两位小数，不要货币符号。',
    check:({app})=>app==='53.74'}
}
