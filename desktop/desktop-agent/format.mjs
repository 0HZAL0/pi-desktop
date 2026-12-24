// For an explicit request to separate plain values, normalize whitespace
// immediately next to the separator only. Do not alter quoted data or code.
export function formatReply(text,instruction){
  if(!text||/[\r\n\x60"'“”‘’]/u.test(text)||/保留空格原样|两侧加空格|两边加空格|padding|verbatim|原样返回/i.test(instruction))return text
  const separators=[['|',/(?:竖线|竖杠|管道符|\|)(?:分隔|隔开|连接)|pipe[- ]separated/i],
    ['，',/中文逗号(?:分隔|隔开)/], [',',/英文逗号(?:分隔|隔开)|comma[- ]separated/i]]
  for(const [char,pattern] of separators){
    if(!pattern.test(instruction)||!text.includes(char))continue
    const parts=text.split(char)
    if(parts.every(s=>s.trim()))return parts.map(s=>s.trim()).join(char)
  }
  return text
}
