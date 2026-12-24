function validate(x,s,depth=0){
  if(!s||typeof s!=='object'||depth>6||s.$ref||s.oneOf||s.anyOf||s.allOf||s.not||s.pattern)throw Error('暂不支持该参数约束，请改用受控页面操作')
  const type=Array.isArray(x)?'array':x===null?'null':typeof x
  if(s.type&&s.type!==type&&!(s.type==='integer'&&Number.isInteger(x))||s.enum&&!s.enum.includes(x))throw Error('工具参数类型或枚举错误')
  if(type==='object'){
    for(const k of s.required||[])if(!Object.hasOwn(x,k))throw Error('缺少必要参数')
    for(const [k,v] of Object.entries(x)){
      if(!Object.hasOwn(s.properties||{},k)||/password|token|cookie|secret|authorization|__proto__|constructor/i.test(k))throw Error('未知或受限参数')
      validate(v,s.properties[k],depth+1)
    }
  }
  if(type==='array'){
    if(x.length>Math.min(40,s.maxItems??40)||x.length<(s.minItems||0))throw Error('数组长度超限')
    x.forEach(v=>validate(v,s.items,depth+1))
  }
  if(type==='string'&&(x.length>(s.maxLength??2048)||x.length<(s.minLength??0))||type==='number'&&(x<s.minimum||x>s.maximum))throw Error('工具参数超出允许范围')
  return true
}
module.exports={validate}
