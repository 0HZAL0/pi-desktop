// Produce a spreadsheet-friendly, searchable inventory from the same validated data as the desktop.
const fs=require('node:fs'),path=require('node:path')
const {validate}=require('../desktop/catalog.cjs')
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
    m.publisher?'官方资料':m.officialUrl?'官方 + models.dev':'models.dev',
    m.officialFields?.map(k=>fields[k]).join('、')||'',m.officialUrl||m.source,m.effortSource||'',m.reference||'',m.verifiedOn||'']
}).sort((a,b)=>a[0].localeCompare(b[0],'zh-CN')||a[1].localeCompare(b[1]))
console.log(new Set(rows.map(r=>r[0])).size,'家厂商',rows.length,'个模型 ID',rows.filter(r=>r[8]).length,'条含待核对字段')
rows.unshift(['厂商','模型 ID','显示名称','上下文','最大输出','图片','思考档位','OpenAI 接口','待核对字段','资料来源','混合条目中的官方字段','规格链接','思考参考','models.dev 来源键','官方核对日期'])
const quote=v=>'"'+String(v).replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"'
fs.writeFileSync(path.join(__dirname,'../docs/model-catalog.csv'),'\ufeff'+rows.map(row=>row.map(quote).join(',')).join('\n')+'\n')
