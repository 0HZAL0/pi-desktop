const {test}=require('node:test')
const assert=require('node:assert/strict')
const issue=require('./chat-errors.js')
test('错误详情遮蔽 URL 查询凭据和多层转义 JSON，保留普通诊断参数',()=>{
  const detail=JSON.stringify({token:'nested-value',password:'space value',request_id:'req-77'})
  for(const s of [detail,JSON.stringify({message:detail}),JSON.stringify({error:JSON.stringify({message:detail})})]){
    const {raw}=issue('HTTP 401 https://host.invalid/path?key=key-value&request_id=ok&sig=sig-value&%6Bey=uri-value\n'+s)
    assert.doesNotMatch(raw,/value/)
    assert.match(raw,/request_id=ok/)
    assert.match(raw,/req-77/)
  }
  for(const s of [JSON.stringify({error:{api_key:{value:'dummy-body'},token:['dummy-body']}}),
    'https://host.invalid/?accessKey=dummy-body&request_id=ok',
    '{\\"access_token\\":\\"dummy-body\\"}']){
    assert.doesNotMatch(issue('HTTP 401 '+s).raw,/dummy-body/)
  }
})

test('两种 Pi 取消提示、仅有中断标志和后台暂停都不虚构 HTTP 状态码',()=>{
  for(const message of ['Request aborted','Request was aborted.','AbortError: The operation was aborted',{stopReason:'aborted'}]){
    assert.equal(issue(message).text,'请求已中断 · PI_ABORTED')
    assert.equal(issue(message,{paused:true}).text,'已暂停生成 · PI_PAUSED')
  }
  assert.equal(issue('HTTP 499: Request aborted').codes,'HTTP 499')
})
test('识别 SDK 与网关的状态和错误码，认证提示不泄露供应商正文',()=>{
  for(const msg of ['401 Unauthorized','APIError: 401 status code (no body)','OpenAI API error (401): invalid credentials',
    'HTTP/1.1 401 Unauthorized','Request failed with status code 401',{statusCode:401},{response:{status:401}}]){
    assert.equal(issue(msg).codes,'HTTP 401')
    assert.equal(issue(msg).auth,true)
  }
  const result=issue('401: {"error":{"code":"invalid_api_key","message":"Incorrect API key provided: sk-fixture-secret"}}')
  assert.equal(result.text,'身份验证失败，请检查登录状态或 API 密钥 · HTTP 401 · invalid_api_key')
  assert.doesNotMatch(issue('400: {"code":"sk-fixture-private"}').text,/fixture/)
  assert.doesNotMatch(issue('服务拒绝 token=secret').text,/secret/)
})
test('保留额度、请求频率、上下文限制和服务故障之间的区别',()=>{
  const quota=issue('429: {"error":{"code":"insufficient_quota"}}')
  assert.match(quota.text,/额度不足.*HTTP 429 · insufficient_quota/)
  assert.match(issue('429 Too Many Requests').text,/过于频繁.*HTTP 429/)
  assert.match(issue('400: {"code":"context_length_exceeded"}').text,/上下文.*HTTP 400 · context_length_exceeded/)
  assert.match(issue('503 Service Unavailable').text,/暂时不可用.*HTTP 503/)
  assert.match(issue('OpenAI API error (502): upstream returned HTTP 401').text,/HTTP 502$/)
  assert.equal(issue('403 额度不足').auth,false)
})
test('区分网络和本地错误，不将请求 ID、用量或原始业务码当成 HTTP 状态',()=>{
  assert.match(issue('Connection error.: read ECONNRESET').text,/连接被重置.*ECONNRESET/)
  assert.match(issue('fetch failed: getaddrinfo ENOTFOUND').text,/无法解析.*ENOTFOUND/)
  assert.match(issue('connect ETIMEDOUT').text,/请求超时.*ETIMEDOUT/)
  assert.match(issue('Request timed out').text,/请求超时.*PI_TIMEOUT/)
  assert.equal(issue('Unexpected error for request 401').codes,'PI_REQUEST_FAILED')
  assert.equal(issue('429 tokens remaining').codes,'PI_REQUEST_FAILED')
  assert.equal(issue('{"error":{"code":403,"message":"not permitted"}}').codes,'403')
  assert.match(issue(new Error("Error invoking remote method 'pi': Error: 可用窗口不足"),{local:'PI_CONTEXT_LIMIT'}).text,/^可用窗口不足 · PI_CONTEXT_LIMIT$/)
  assert.equal(issue('Pi exited',{local:'PI_ENGINE_EXIT'}).codes,'PI_ENGINE_EXIT')
})

test('原始错误保留前缀、换行和标点，敏感字段在显示及复制前统一遮蔽',()=>{
  const raw='Error: HTTP 401\nAuthorization: Bearer token-value\nCookie: sid=session-value; other=more-value\n'+
    'https://name:pass-value@local.test/example?api_key=key-value&request_id=req-774\n'+
    '{"password":"bad-value","access_token":"abc-value","message":"Incorrect API key provided: sk-test-value"}'
  const result=issue({errorMessage:raw,content:'不要复制聊天内容'})
  assert.match(result.raw,/^Error: HTTP 401\nAuthorization: \[已隐藏\]\nCookie: \[已隐藏\]\n/)
  assert.match(result.raw,/request_id=req-774\n/)
  assert.doesNotMatch(result.raw,/-value|聊天内容/)
  assert.equal(result.codes,'HTTP 401')
  assert.equal(issue('Request aborted').raw,'Request aborted')
  assert.equal(issue({stopReason:'aborted',content:[{text:'secret'}]}).raw,'stopReason: aborted')
  assert.equal(issue(new Error('  abc\nxyz  ')).raw,'  abc\nxyz  ')
  assert.equal(issue('first\n'+'x'.repeat(8200)+'\nlast').raw.length,8211)
})
