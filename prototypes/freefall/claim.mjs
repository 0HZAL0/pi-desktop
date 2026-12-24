// Retain only bounded outcome phrases, never the full model answer.
export function claim(text){
  const phrases=String(text).match(/(?:并未|尚未|没有|未能|没能|无法|不能|未|不|没)?(?:成功|已完成|已填写|已写入|已绘制|完成|写入成功|填写成功|绘制成功)|\b(?:not |never |unable to )?(?:done|completed|succeeded|successful|written)\b/gi)??[]
  const negative=/^(?:并未|尚未|没有|未能|没能|无法|不能|未|不|没|not |never |unable to )/i
  return {phrases:phrases.slice(0,8),possibleSuccess:phrases.some(p=>!negative.test(p))}
}
