// Keep provider HTTP status, transport errors and desktop diagnostics distinct.
// Pi records most provider failures as strings, including on historical branches.
const chatError=(()=>{
  const http={
    400:'请求参数无效，请检查模型和接口配置',
    401:'身份验证失败，请检查登录状态或 API 密钥',
    402:'服务余额或额度不足，请检查账户',
    403:'服务拒绝访问，请检查模型权限',
    404:'找不到模型或接口，请检查模型名称和地址',
    408:'请求超时，请稍后重试',
    409:'请求发生冲突，请稍后重试',
    413:'请求内容过大，请减少输入或附件',
    422:'服务无法处理请求，请检查输入和模型参数',
    429:'请求过于频繁，请稍后重试',
    500:'模型服务内部错误，请稍后重试',
    502:'网关未收到有效响应，请稍后重试',
    503:'模型服务暂时不可用，请稍后重试',
    504:'网关等待模型响应超时，请稍后重试',
    529:'模型服务繁忙，请稍后重试'
  }
  const network={
    ECONNRESET:'连接被重置，请检查网络或代理',
    ECONNREFUSED:'连接被拒绝，请检查服务地址和端口',
    ENOTFOUND:'无法解析服务地址，请检查域名和网络',
    EAI_AGAIN:'域名解析暂时失败，请稍后重试',
    ENETUNREACH:'网络不可达，请检查网络连接',
    EHOSTUNREACH:'无法连接到服务主机，请检查网络或代理',
    EPIPE:'通信管道已断开',
    UND_ERR_SOCKET:'与模型服务的连接已断开',
    CERT_HAS_EXPIRED:'服务证书已过期，请检查服务地址和系统时间',
    ERR_TLS_CERT_ALTNAME_INVALID:'证书与服务域名不匹配，请检查接口地址'
  }
  const statusNumber=v=>/^[45]\d\d$/.test(String(v))?Number(v):null
  // Only project the error itself, never the surrounding message, headers or tool inputs.
  function original(source){
    let raw=typeof source==='string'?source:source?.errorMessage??source?.message
    if(raw&&typeof raw==='object'){
      try{raw=JSON.stringify(raw)}catch{return ''}
    }
    if(!raw)return source?.stopReason?'stopReason: '+source.stopReason:''
    return redact(String(raw))
  }
  const sensitive=/^(?:key|sig|auth|accessKey(?:Id|Secret)?|(?:[\w-]*[_-])?(?:passw(?:or)?d|token|secret|api[_ -]?key|authorization|cookie|accessToken|refreshToken|clientSecret|sessionId|signature|credential)|密钥|令牌)$/i
  function redact(text,depth=0){
    // A credential may be an array or an object. Mask the whole value, not
    // just the first word or opening bracket. Plain errors keep their layout.
    const start=text.indexOf('{'),end=text.lastIndexOf('}')
    if(start>=0&&end>start){
      let changed=false
      try{
        const body=JSON.parse(text.slice(start,end+1),(key,value)=>{
          if(sensitive.test(key)){changed=true;return '[已隐藏]'}
          return value
        })
        if(changed)text=text.slice(0,start)+JSON.stringify(body)+text.slice(end+1)
      }catch{} // Mixed diagnostics also go through the text rules below.
    }
    // A gateway may wrap an upstream JSON error in one or more string fields.
    // Decode only string literals with escapes, preserving unrelated formatting.
    if(text.includes('\\"'))text=text.replace(/"(?:\\.|[^"\\])*"/g,literal=>{
      if(!literal.includes('\\"'))return literal
      if(depth>=6)return '"[已隐藏]"'
      let value
      try{value=JSON.parse(literal)}catch{return '"[已隐藏]"'}
      const safe=redact(value,depth+1)
      return safe===value?literal:JSON.stringify(safe)
    })
    return text
      .replace(/(\\"([^"\\]+)\\"\s*:\s*\\")([^\r\n]*?)(\\")/g,
        (part,prefix,key)=>sensitive.test(key)?prefix+'[已隐藏]\\"':part)
      .replace(/([?&#])([^\s?&#="'<>]+)=([^\s&#"'<>\\]*)/g,(part,sep,key)=>{
        let name
        try{name=decodeURIComponent(key)}catch{name=key}
        return sensitive.test(name)?sep+key+'=[已隐藏]':part
      })
      .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,'[私钥已隐藏]')
      .replace(/(^|\n)([ \t]*(?:set-cookie|cookie|(?:proxy-)?authorization)\s*:\s*)[^\r\n]*/gi,'$1$2[已隐藏]')
      .replace(/(\b(?:bearer|basic)\s+)[^\s"'\\,;]+/gi,'$1[已隐藏]')
      .replace(/\b(?:sk-|gh[pousr]_|github_pat_|AKIA|AIza)[\w.-]+|\beyJ[\w-]+\.[\w-]+\.[\w-]+/g,'[已隐藏]')
      .replace(/(https?:\/\/)[^/\s@]+@/gi,'$1[已隐藏]@')
      .replace(/((?:\b(?:[\w-]*[_-])?(?:passw(?:or)?d|token|secret|api[_ -]?key|authorization|cookie|accessToken|refreshToken|clientSecret|sessionId|signature|key)|密钥|令牌)(?: provided)?["']?\s*[:=]\s*)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s"',;&}]+)/gi,
        (_,key,value)=>key+(/^["']/.test(value)?value[0]+'[已隐藏]'+value[0]:'[已隐藏]'))
  }
  function parse(source){
    const text=String(source?.errorMessage??source?.message??source??'').slice(0,6000).trim()
      .replace(/^Error invoking remote method '[^']+':\s*/,'').replace(/^(?:Error|APIError):\s*/i,'')
    const start=text.indexOf('{')
    let body
    if(start>=0)try{body=JSON.parse(text.slice(start))}catch{}
    const error=body?.error??body??source?.error
    // Do not treat arbitrary numbers in token counts, timestamps or request IDs as HTTP status.
    const prefix=text.match(/^(?:[45]\d\d(?=$|[:\s])(?!\s+(?:tokens?|bytes?|ms|seconds?)\b)|.{0,100}?\b(?:HTTP(?:\/[\d.]+)?|status(?:\s+code)?|API error)\s*[:=(]?\s*[45]\d\d\b)/i)
    const status=[source?.statusCode,source?.status,source?.response?.status,prefix?.[0].slice(-3),
      body?.statusCode,body?.status,error?.statusCode,error?.status].map(statusNumber).find(Boolean)
    const code=[error?.code,source?.errorCode,source?.code,error?.type].find(v=>
      (Number.isSafeInteger(v)||typeof v==='string'&&/^[a-z0-9][\w.-]{1,63}$/i.test(v))&&
      !/^((sk|ghp|github_pat|bearer|akia)[_-]|error$)/i.test(v)&&String(v)!==String(status))
    return {text,status,code:code==null?'':String(code)}
  }
  function describe(source,{paused=false,local='PI_REQUEST_FAILED'}={}){
    const {text,status,code}=parse(source)
    const raw=original(source)
    const reason=text+' '+(code||'')
    const native=reason.match(/\b(?:ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPIPE|ETIMEDOUT|UND_ERR_(?:SOCKET|CONNECT_TIMEOUT|HEADERS_TIMEOUT|BODY_TIMEOUT)|CERT_HAS_EXPIRED|ERR_TLS_CERT_ALTNAME_INVALID)\b/i)?.[0].toUpperCase()
    function result(message,diagnostic,auth=false){
      const codes=[status&&'HTTP '+status,code||(!status&&diagnostic)].filter(Boolean).join(' · ')
      const label=redact(message),displayCodes=redact(codes)
      return {message:label,codes:displayCodes,auth,text:label+' · '+displayCodes,raw}
    }
    if(!status&&(source?.stopReason==='aborted'||/\b(?:aborterror|request (?:was )?aborted|operation was aborted|request cancel(?:l)?ed|aborted by user)\b/i.test(reason)))
      return paused?result('已暂停生成','PI_PAUSED'):result('请求已中断','PI_ABORTED')
    if(/超过可用窗口|context[_ ]length[_ ]exceeded|maximum context length|context window (?:exceeded|is full)|too many (?:input )?tokens|prompt is too long/i.test(reason))
      return result('超出上下文窗口，请压缩历史或减少输入','PI_CONTEXT_LIMIT')
    if(/insufficient[_ ]quota|quota exceeded|insufficient[_ ]balance|额度不足|余额不足/i.test(reason))
      return result('服务额度不足，请检查账户额度和用量限制','PI_QUOTA')
    if(/content_filter|content policy|model refused|stopped with: sensitive/i.test(reason))
      return result('模型服务拒绝生成此内容，请调整输入','PI_CONTENT_FILTER')
    if(/model_not_found|model .*does not exist/i.test(reason))
      return result('找不到该模型，请检查模型名称和访问权限','PI_MODEL_NOT_FOUND')
    if(status)return result(http[status]||(status>=500?'模型服务暂时无法响应':'模型服务拒绝了请求'),null,status===401||status===403)
    if(native&&network[native])return result(network[native],native)
    if(native||/timeout|timed out|超时/i.test(reason))return result('请求超时，请检查网络或稍后重试',native||'PI_TIMEOUT')
    if(/invalid[_ ]api[_ ]key|unauthorized|authentication|incorrect api key|api key (?:is |not )?(?:invalid|missing|found)/i.test(reason))
      return result('身份验证失败，请检查登录状态或 API 密钥','PI_AUTH',true)
    if(/rate[_ ]limit|too many requests|resource_exhausted/i.test(reason))return result('请求过于频繁，请稍后重试','PI_RATE_LIMIT')
    if(/fetch failed|network[_ ]error|connection (?:error|closed|lost)|socket hang up|stream (?:ended|closed) unexpectedly/i.test(reason))
      return result('与模型服务的连接中断，请检查网络或代理','PI_NETWORK')
    if(/nothing to compact|already compacted/i.test(reason))return result('可压缩的历史不足，请调大窗口或新建会话','PI_NO_HISTORY')
    if(local==='PI_ENGINE_EXIT')return result('对话引擎连接中断，请重新打开会话',local)
    if(/[\u4e00-\u9fff]/.test(text)&&!/[{}<>\n]|https?:|bearer\s|sk-|(?:key|token|password|secret|密钥)\s*[:=]/i.test(text))
      return result(text.slice(0,500),local)
    return result('模型请求失败，请检查服务配置或稍后重试',local)
  }
  return Object.assign(describe,{redact,sensitive})
})()
if(typeof module!=='undefined')module.exports=chatError
