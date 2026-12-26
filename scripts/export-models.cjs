// Produce a spreadsheet-friendly, searchable inventory from the same validated data as the desktop.
const fs=require('node:fs'),path=require('node:path')
const {validate}=require('../desktop/catalog.cjs')
const {sourceLabel}=require('../desktop/prices.js')
const {models,supplements}=validate(require('../desktop/catalog.json'))
const vendors={
  reflection:'Reflection',bailing:'蚂蚁百灵',longcat:'美团',minimax:'MiniMax',agnes:'Agnes',
  'amazon-bedrock':'Amazon',nova:'Amazon',cohere:'Cohere',byteplus:'字节跳动',volcengine:'字节跳动',
  sakana:'Sakana AI',google:'Google',zai:'智谱',openai:'OpenAI',xai:'xAI',humain:'HUMAIN',
  'tencent-tokenhub':'腾讯',watsonx:'IBM','kimi-code-plan-global':'Moonshot AI',moonshotai:'Moonshot AI',
  inception:'Inception',xiaomi:'小米',mistral:'Mistral AI',meta:'Meta',nvidia:'NVIDIA',
  'huawei-maas':'华为',poolside:'Poolside','alibaba-cn':'阿里云',alibaba:'阿里云',sarvam:'Sarvam AI',
  sensenova:'商汤',upstage:'Upstage',stepfun:'阶跃星辰'
}
const fields={images:'图片',contextWindow:'上下文',maxTokens:'最大输出',supportedLevels:'思考档位',api:'接口',name:'名称'}
const rows=[...models,...supplements].map(m=>{
  const pending=m.defaults|| (m.estimated?['supportedLevels']:[])
  return [m.publisher||vendors[m.reference]||m.reference,m.id,m.name,m.contextWindow,m.maxTokens,m.images?'是':'否',
    m.supportedLevels.map(l=>l==='off'?'None':l).join(' / '),m.api||'继承',pending.map(k=>fields[k]).join('、'),
    m.publisher?(m.review?'官方 + models.dev':'官方资料'):m.officialUrl||m.review&&sourceLabel(m.review.source)==='厂商资料'?'官方 + models.dev':'models.dev',
    m.officialFields?.map(k=>fields[k]).join('、')||'',m.officialUrl||m.source,m.effortSource||'',m.reference||'',m.verifiedOn||'',
    m.review?sourceLabel(m.review.source):'',m.review?.source||'',m.review?.note||'',m.review?.checkedOn||'']
}).sort((a,b)=>a[0].localeCompare(b[0],'zh-CN')||a[1].localeCompare(b[1]))
console.log(new Set(rows.map(r=>r[0])).size,'家厂商',rows.length,'个模型 ID',rows.filter(r=>r[8]).length,'条含待核对字段')
const quote=v=>'"'+String(v).replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"'
function write(name,header,data){
  fs.writeFileSync(path.join(__dirname,'../docs/'+name+'.csv'),'\ufeff'+[header,...data].map(row=>row.map(quote).join(',')).join('\n')+'\n')
}
write('model-catalog',['厂商','模型 ID','显示名称','上下文','最大输出','图片','思考档位','OpenAI 接口','待核对字段','资料来源','混合条目中的官方字段','规格链接','思考参考','models.dev 来源键','官方核对日期','思考设置补充来源','补充链接','档位说明','补充核对日期'],rows)

const {items,verifiedOn}=require('../desktop/official-prices.json')
const gaps=new Map(require('../desktop/price-gaps.json').map(g=>[g.id,g]))
const tier=a=>a?a.map(v=>v??'未知').join(' / '):''
const prices=rows.map(([vendor,id])=>{
  const r=items[id],gap=gaps.get(id)
  const future=r?.startsAt&&Date.parse(r.startsAt)>Date.parse(verifiedOn+'T23:59:59Z')
  const state=!r?'未核实':future?'尚未生效':r.base[0]===0&&r.base[1]===0?'免费或限额内免费':'有参考价'
  return [vendor,id,state,r?r.currency||'USD':'',...(r?.base||[null,null,null,null]).map(n=>n??''),
    r?.limit??'',r?.limit&&!r.high?'未知':tier(r?.high),r?.upperLimit??'',tier(r?.upper),tier(r?.peak),
    r?.startsAt||'',r?.changeOn||'',tier(r?.next),r?r.note||'':gap?.note||'待核对',r?.source||gap?.source||'',r?.verifiedOn||verifiedOn,
    r?sourceLabel(r.source):'未核实',gap?.reference||'']
})
write('model-pricing',['厂商','模型 ID','状态','币种','普通输入','输出','缓存读取','缓存写入','第一档上限','第二档','第二档上限','第三档','高峰价','生效时间 UTC','调价日期 UTC','调价后','适用范围或未核实原因','定价来源或核查入口','快照日期','价格来源类别','未定价时的 models.dev 核查记录'],prices)
console.log('价格状态',Object.fromEntries([...new Set(prices.map(r=>r[2]))].map(k=>[k,prices.filter(r=>r[2]===k).length])))
