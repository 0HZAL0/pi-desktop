// Match family names at word boundaries, including compact versions like Qwen3.
const assistantFamilies=[
  'Gemini','GPT','Claude','DeepSeek','Qwen','Grok','Kimi','GLM','MiniMax',
  'Llama','Mistral','Mixtral','Codestral','Gemma','Phi','ERNIE','Doubao',
  'Hunyuan','Yi','Baichuan','Pangu','Nemotron','Command','Jamba','Nova',
  'MiMo','Ling','LongCat','Seed','Step','Ministral','Voxtral','Granite','Mercury',
  'SenseNova','Sarvam','Solar','Aya','Hy4','openPangu','Sakana','Muse',
  '豆包','通义千问','文心一言','混元','智谱'
]
const familyNames=new Map(assistantFamilies.map(name=>[name.toLowerCase(),name]))
const familyPattern=new RegExp('(?:^|[^a-z0-9])('+assistantFamilies.join('|')+')(?=[^a-z]|$)','i')

function assistantName(model){
  const name=typeof model?.name==='string'?model.name.trim():''
  const id=typeof model?.id==='string'?model.id.trim():''
  for(const value of [name,id]){
    const label=value.replace(/chatgpt/ig,'GPT').replace(/deep[ _-]seek/ig,'DeepSeek')
    const family=familyPattern.exec(label)?.[1]
    if(family)return familyNames.get(family.toLowerCase())
  }
  return name||id
}
if(typeof module!=='undefined')module.exports=assistantName
