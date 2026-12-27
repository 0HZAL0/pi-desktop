const providerTypes={gpt:'OpenAI',claude:'Anthropic',gemini:'Gemini'}
const providerUrls={gpt:'https://api.openai.com',claude:'https://api.anthropic.com',gemini:'https://generativelanguage.googleapis.com'}
const providerApis={chat:'Chat Completions',responses:'Responses'}
function effortLabels(model){
  return {...(uxRules.canTurnOff(model)&&{off:'关闭'}),low:'Low',medium:'Medium',high:'High',xhigh:'xHigh',max:'Max'}
}
const providerError=e=>e.message.split('Error: ').pop()

function providerSwitch(label,on,change){
  const b=button(null,label,()=>change(b.ariaChecked!=='true'))
  b.setAttribute('role','switch')
  b.ariaChecked=String(on)
  b.append(el('span','toggle'))
  return b
}
function segments(options,initial,change,orientation='horizontal'){
  const control=el('div','segments'),keys=Object.keys(options)
  if(orientation==='vertical')control.classList.add('vertical')
  control.style.setProperty('--count',keys.length)
  function select(value){
    control.style.setProperty('--index',keys.indexOf(value))
    for(const b of control.children)b.ariaPressed=String(b.value===value)
  }
  control.setValue=select
  control.selectOption=(value,direction=0)=>{select(value);change(value,direction)}
  for(const [value,label] of Object.entries(options)){
    const b=button(null,label,()=>control.selectOption(value))
    b.value=value
    control.append(b)
  }
  select(initial)
  if(keys.length>1)bindSlider(control)
  return control
}
function sortable(items,make,reorder){
  const list=el('div','provider-rows')
  let from
  items.forEach((item,i)=>{
    const row=el('div','provider-line')
    const handle=button('grip-vertical','')
    handle.ariaLabel='拖动排序'
    handle.draggable=true
    handle.onkeydown=e=>{
      const dest=i+(e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0)
      if(dest!==i&&items[dest]){e.preventDefault();move(dest)}
    }
    function move(dest){
      const next=items.slice()
      next.splice(dest,0,next.splice(from??i,1)[0])
      reorder(next)
    }
    handle.ondragstart=e=>{
      from=i
      e.dataTransfer.effectAllowed='move'
      e.dataTransfer.setData('text/plain',String(i))
      e.dataTransfer.setDragImage(row,20,15)
    }
    handle.ondragend=()=>{from=undefined;list.querySelector('.drop')?.classList.remove('drop')}
    row.ondragover=e=>{if(from!=null){e.preventDefault();row.classList.add('drop')}}
    row.ondragleave=()=>row.classList.remove('drop')
    row.ondrop=e=>{
      if(from==null)return
      e.preventDefault()
      row.classList.remove('drop')
      if(i!==from)move(i)
    }
    row.append(handle,...make(item,i))
    list.append(row)
  })
  return list
}
function providerPanel(title,back){
  window.preferencesUI?.close()
  modal.classList.remove('chat-search','library','managing')
  by('back').hidden=false
  by('back').onclick=back
  by('filter').hidden=by('feature-footer').hidden=true
  by('heading').textContent=title
  const panel=el('div','provider-panel')
  by('list').replaceChildren(panel)
  by('list').scrollTop=0
  by('back').focus()
  return panel
}
let matchModel
async function catalogPanel(){
  const resize=motion.measure(modal)
  const panel=providerPanel('模型数据库',manageProviders)
  const status=el('small','provider-status')
  const version=el('strong',''),checked=el('small',''),list=el('div','catalog-aliases')
  const auto=providerSwitch('每天自动检查更新',false,on=>run('catalogSettings',{auto:on}))
  const update=button('refresh-cw','检查更新',()=>run('catalogUpdate'))
  update.id='catalog-update'
  const bar=el('div','provider-line')
  bar.append(version,update)
  const form=el('div','provider-line'),alias=el('input',''),target=el('input','')
  alias.placeholder='本地别名'
  target.placeholder='对应的模型 ID'
  alias.ariaLabel=alias.placeholder
  target.ariaLabel=target.placeholder
  const add=button('plus','添加',()=>run('catalogSettings',{alias:alias.value.trim(),target:target.value.trim()}))
  form.append(alias,target,add)
  panel.append(bar,checked,auto,el('small','','优先保留手动修改，其余参数依次从 GitHub 模型库、Pi 内置库和本地规则获取。更新不会改写已保存的模型。'),
    el('strong','catalog-heading','本地别名'),form,list,status)
  function draw(data){
    version.textContent='GitHub · '+data.version+' · '+data.count+' 个 ID'
    checked.textContent='官方资料 '+data.official+' 条 · 补充资料 '+data.extra+' 条 · '+(data.checked?'上次检查 '+new Date(data.checked).toLocaleDateString():'随附版本')
    auto.ariaChecked=String(data.auto)
    list.replaceChildren()
    for(const {alias,target} of data.aliases){
      const row=el('div','provider-line')
      const remove=button('x','',()=>run('catalogSettings',{alias,target:null}))
      remove.ariaLabel='移除别名 '+alias
      row.append(el('span','',alias+'  →  '+target),remove)
      list.append(row)
    }
  }
  async function run(action,arg){
    panel.inert=true
    status.textContent=action==='catalogUpdate'?'正在检查更新…':''
    try{
      const data=await call(action,arg)
      if(arg?.target)alias.value=target.value=''
      draw(data)
      if(action==='catalogUpdate')status.textContent='已是最新版本'
    }catch(e){status.textContent=action==='catalogUpdate'?'检查失败，继续使用本地模型库':providerError(e)}
    finally{panel.inert=false}
  }
  await run('catalogStatus')
  resize()
  motion.page(1)
}

function returnToComposer(){
  // A provider can finish loading before or after the editor returns to the list.
  if(!modal.open||!modal.dataset.fromComposer||!by('provider-new')||!ready||!model)return false
  modal.close()
  input.focus()
  note('模型已就绪，请核对草稿后手动发送。')
  return true
}
async function connectProvider(add=false){
  if(!modal.open){
    modal.dataset.fromComposer='1'
    modal.addEventListener('close',()=>{if(!modal.open)delete modal.dataset.fromComposer},{once:true})
    providerPanel('模型服务',settings).append(el('p','connection-hint','正在读取本机模型配置…'))
    modal.showModal()
  }
  await manageProviders()
  if(add&&modal.open)by('provider-new')?.click()
}
function auxiliaryModelSettings(initial,prediction=false){
  let preference=initial
  const prefix=prediction?'prediction-model':'title-model'
  const name=prediction?'输入预测模型':'会话标题'
  const fallback=prediction?'跟随当前对话模型':'使用首条消息'
  const entry=button(prediction?'sparkles':'heading',name,open)
  const detail=el('em','')
  entry.lastChild.append(detail)
  entry.id=prefix+'-settings'
  function summary(){
    const item=models.find(m=>m.provider===preference?.provider&&m.id===preference.id)
    return !preference?fallback:item&&preference.available?
      (item.name||item.id)+' · '+item.group:preference.id+(prediction?' 不可用，已暂停预测':' 不可用，暂用首条消息')
  }
  entry.sync=next=>{preference=next;detail.textContent=summary()}
  entry.sync(initial)
  function open(){
    const resize=motion.measure(modal)
    const panel=providerPanel(name,manageProviders)
    panel.id=entry.id
    const hint=el('small','title-model-hint',prediction?
      '在「功能与偏好」开启智能输入预测后，每轮回复可能额外计费。所选提供商会收到近期对话文字和压缩摘要。请留意跨提供商传输。':
      '选择模型后，聊天、查阅和编程的新会话会在首轮成功后额外请求一次，可能产生费用。仅发送首条提问的前 2,000 个字符，不附带附件、回答或工具记录。')
    const search=el('input','')
    search.type='search'
    search.id=prefix+'-search'
    search.placeholder=search.ariaLabel='搜索模型名称、ID 或提供商'
    const list=el('div','title-model-list'),status=el('small','title-model-hint')
    status.setAttribute('role','status')
    const local=button('text',fallback,()=>choose(null,local))
    local.id=prefix+'-off'
    local.lastChild.append(el('em','',prediction?'使用本轮对话模型生成建议':'不额外调用模型'))
    function mark(b,selected){
      b.ariaPressed=String(selected)
      b.querySelector('svg:last-child')?.remove()
      if(selected)b.append(icon('check'))
    }
    async function choose(item,b){
      if(b.ariaPressed==='true'||panel.inert)return
      panel.inert=true
      try{
        const next=await call(prediction?'setPredictionModel':'setTitleModel',item&&{id:item.id,provider:item.provider})
        if(panel.isConnected)panel.sync(next)
      }catch(e){status.textContent=providerError(e)}
      finally{panel.inert=false;if(panel.isConnected)b.focus({preventScroll:true})}
    }
    panel.sync=next=>{
      preference=next
      status.textContent='当前 · '+summary()
      mark(local,!preference)
      for(const b of list.querySelectorAll('button[data-model]'))
        mark(b,!!next?.available&&b.dataset.provider===next.provider&&b.dataset.model===next.id)
    }
    function draw(){
      const rows=uxRules.searchModels(models,search.value).map(item=>{
        const b=button('box',item.name||item.id,()=>choose(item,b))
        b.dataset.model=item.id
        b.dataset.provider=item.provider
        b.lastChild.append(el('em','',item.group+' · '+item.id))
        return b
      })
      list.replaceChildren(...rows)
      if(!rows.length)list.append(el('small','',models.length?'没有匹配的模型':'请先返回模型服务添加或启用模型。'))
      panel.sync(preference)
    }
    search.oninput=()=>{const finish=motion.measure(modal);draw();finish()}
    search.onkeydown=e=>{
      if(e.isComposing||e.keyCode===229)return
      if(e.key==='ArrowDown')list.querySelector('button')?.focus()
    }
    panel.append(hint,local,search,status,list)
    draw()
    resize()
    motion.page(1)
    search.focus()
  }
  return entry
}
async function manageProviders(){
  const previous=by('list').firstChild
  let data
  try{data=await call('providers')}catch(e){fail(e);return}
  if(!modal.open||previous!==by('list').firstChild)return
  const resized=motion.measure(modal)
  const returning=!!by('provider-name')||!!by('title-model-search')||!!by('prediction-model-search')
  const refreshing=!!by('provider-new')
  const panel=providerPanel('模型服务',settings)
  const status=el('small','provider-status')
  if(!models.length&&(input.value||files.length))panel.append(el('p','connection-hint','尚未发送，草稿已保留。连接模型后请手动发送。'))
  panel.append(status)
  async function save(arg){
    try{
      panel.inert=true
      await call('saveProvider',arg)
      if(panel.isConnected&&modal.open)manageProviders()
    }catch(e){panel.inert=false;status.textContent=providerError(e)}
  }
  try{
    const {items,showPi}=data
    info.prices=data.catalog.prices
    info.priceGaps=data.catalog.priceGaps
    matchModel=createMatcher(data.catalog)
    const add=button('plus','添加提供商',()=>editProvider({name:'',enabled:true,protocol:'gpt',api:'chat',url:'',autoSuffix:true,models:[]}))
    add.id='provider-new'
    if(!items.length)panel.append(el('div','provider-empty','暂无模型提供商'))
    panel.append(sortable(items,p=>{
      const open=button(null,p.name,()=>editProvider(p))
      open.dataset.provider=p.id
      open.lastChild.append(el('em','',providerTypes[p.protocol]+' · '+p.models.length+' 个模型'))
      const toggle=providerSwitch('',p.enabled,()=>save({id:p.id,toggle:true}))
      toggle.ariaLabel='启用 '+p.name
      return [open,toggle]
    },next=>save({order:next.map(p=>p.id)})),add,
    info.portable?el('small','','便携版仅使用自定义提供商，不读取本机 Pi 登录。'):providerSwitch('显示 Pi 登录的模型',showPi,on=>save({showPi:on})),button('database','模型数据库',catalogPanel),
    auxiliaryModelSettings(data.titleModel),auxiliaryModelSettings(data.predictionModel,true),
    button('sliders-horizontal','生成参数、备用模型与对比',()=>{modal.close();studio.open('models')}),
    button('refresh-cw','刷新模型配置',()=>{modal.close();openChat(chat?.title?chat.id:null,chat?.mode,chat?.folder,true)}),status)
  }catch(e){status.textContent=providerError(e)}
  if(returnToComposer())return
  resized()
  if(!refreshing)motion.page(returning?-1:1)
}
// User-initiated exits go through requestClose/cancel. A successful save closes directly.
function guardChanges(dialog,owner,dirty,save,detail){
  function leave(exit){
    if(!owner.isConnected||owner.inert)return
    if(!dirty())return exit()
    const prompt=by('unsaved')
    if(prompt.open)return
    // A return can be followed by another exit before Chromium dispatches close.
    // Don't let the earlier event consume the new prompt's handler.
    if(prompt.onclose&&prompt.returnValue!=='return')return
    by('unsaved-detail').textContent=detail
    prompt.returnValue='return'
    prompt.onclose=()=>{
      if(prompt.open)return
      prompt.onclose=null
      if(!dialog.open||!owner.isConnected)return
      if(prompt.returnValue==='save')save(exit)
      else if(prompt.returnValue==='discard')exit()
    }
    prompt.showModal()
  }
  dialog.oncancel=e=>{
    if(!owner.isConnected)return
    e.preventDefault()
    leave(()=>dialog.close())
  }
  return leave
}
function providerDialog(title){
  const d=el('dialog','provider-dialog')
  d.ariaLabel=title
  d.setAttribute('closedby','any')
  const header=el('header',''),close=button('x','',()=>d.requestClose())
  close.ariaLabel='关闭'
  header.append(el('strong','',title),close)
  d.append(header)
  document.body.append(d)
  motion.disposeDialog(d)
  return d
}
function chooseRemote(ids,existing,protocol,add,provider=''){
  const candidates=ids.map(id=>({...matchModel(id,protocol),provider}))
  const d=providerDialog('获取模型')
  const query=el('input',''),list=el('div','remote-models'),selected=new Set()
  query.placeholder='搜索模型'
  query.ariaLabel='搜索模型'
  const all=el('input',''),bar=el('label','provider-line'),count=el('span','')
  all.type='checkbox'
  all.ariaLabel='全选'
  bar.append(count,all)
  const footer=el('footer',''),summary=el('small','')
  const accept=button(null,'添加',()=>{add([...selected]);d.close()})
  accept.className='primary'
  footer.append(summary,button(null,'取消',()=>d.requestClose()),accept)
  d.append(query,bar,list,footer)
  function render(){
    const matches=uxRules.searchModels(candidates,query.value).map(t=>t.id)
    const available=matches.filter(id=>!existing.has(id))
    function refresh(){
      count.textContent='全选 · '+matches.length+' 个模型'
      summary.textContent='已选择 '+selected.size+' 个'
      accept.disabled=!selected.size
      all.disabled=!available.length
      all.checked=!!available.length&&available.every(id=>selected.has(id))
      all.indeterminate=!all.checked&&available.some(id=>selected.has(id))
    }
    all.onchange=()=>{
      for(const id of available)all.checked?selected.add(id):selected.delete(id)
      render()
    }
    list.replaceChildren()
    for(const id of matches){
      const row=el('label','provider-line'),check=el('input','')
      row.append(el('span','',id))
      if(!existing.has(id))row.append(el('small','',matchModel(id,protocol).match))
      check.type='checkbox'
      check.disabled=existing.has(id)
      check.checked=check.disabled||selected.has(id)
      if(check.disabled)row.append(el('small','','已添加'))
      check.onchange=()=>{check.checked?selected.add(id):selected.delete(id);refresh()}
      row.append(check)
      list.append(row)
    }
    if(!matches.length)list.append(el('small','','没有匹配的模型'))
    refresh()
  }
  query.oninput=()=>{
    const resized=motion.measure(d)
    render()
    resized()
  }
  render()
  guardChanges(d,d,()=>selected.size>0,()=>accept.click(),'已选模型尚未添加。保存会将它们加入列表，之后还需保存提供商。')
  d.showModal()
  query.focus()
}
function modelEditor(item,index,done,billingRule=()=>item.billing,rules=item.capabilities||{}){
  const d=providerDialog(index<0?'添加模型':'编辑模型')
  const m={name:'',id:'',images:true,contextWindow:128000,maxTokens:8192,level:'off',api:'',...item.models[index]}
  const fields=el('div','provider-fields')
  fields.innerHTML=`
    <label>模型 ID<input id="provider-id" placeholder="上游提供的模型 ID" spellcheck="false"></label>
    <label>显示名称<input id="model-name" placeholder="默认使用模型 ID"></label>
    <div><button aria-expanded="false" aria-controls="model-advanced">高级参数</button>
      <div class="fold-region model-advanced" id="model-advanced" inert><div>
      <div class="provider-fields">
        <div class="model-rule">
          <div><small>当前规则</small><span class="model-rule-text" id="model-rule" role="status"></span></div>
        </div>
        <div class="provider-line">
          <label>上下文长度<input id="context-window" type="number" min="1"></label>
          <label>最大输出<input id="max-tokens" type="number" min="1"></label>
        </div>
        <div class="model-images"></div>
        <fieldset class="model-level"><legend>支持的思考强度（可多选）</legend></fieldset>
        <label class="model-api">接口类型</label>
      </div>
      </div></div>
    </div>`
  d.append(fields)
  const advanced=fields.querySelector('#model-advanced'),toggle=settingsDisclosure(advanced.previousElementSibling)
  toggle.onclick=()=>{
    advanced.inert=!advanced.inert
    toggle.ariaExpanded=String(!advanced.inert)
  }
  const id=fields.querySelector('#provider-id'),name=fields.querySelector('#model-name')
  const context=fields.querySelector('#context-window'),max=fields.querySelector('#max-tokens')
  id.value=m.id
  const priceEditor=insights.priceEditor(advanced.firstElementChild,id,m,billingRule())
  name.value=m.name===m.id?'':m.name
  context.value=m.contextWindow
  max.value=m.maxTokens
  const manual=new Set(m.manual??(index<0?[]:['name','contextWindow','maxTokens','images','supportedLevels',...(m.api?['api']:[])]))
  const effective=(key,raw)=>manual.has(key)?raw:rules[key]??raw
  const syncWindow=windowControls.advanced(advanced.firstElementChild,item,m,id,{get valueAsNumber(){return effective('contextWindow',context.valueAsNumber)}})
  const images=providerSwitch('图片支持',m.images,on=>{m.images=on;images.ariaChecked=String(on)})
  fields.querySelector('.model-images').append(images)
  const group=fields.querySelector('.model-level')
  for(const [level,label] of Object.entries(effortLabels())){
    if(item.protocol==='gemini'&&level==='max')continue
    const option=button(null,label,()=>{option.ariaPressed=String(option.ariaPressed!=='true')})
    option.type='button'
    option.value=level
    option.ariaPressed=String(m.supportedLevels?.includes(level)??(item.protocol!=='gemini'||level!=='xhigh'))
    group.append(option)
  }
  const api=fields.querySelector('.model-api')
  api.hidden=item.protocol!=='gpt'
  api.append(segments({'':'继承',chat:'Chat',responses:'Responses'},m.api,v=>m.api=v))
  const controls={name,contextWindow:context,maxTokens:max,images,supportedLevels:group,api}
  // Older provider files have no provenance. Protect existing values until the user resets them.
  const inherited=el('small','provider-inherited')
  advanced.firstElementChild.prepend(inherited)
  const row=el('div','provider-line catalog-match'),summary=el('small','')
  summary.setAttribute('role','status')
  const rule=fields.querySelector('#model-rule')
  const labels={exact:'模型 ID 精确匹配',prefix:'标准型号映射',alias:'本地别名',confirmed:'已确认相似模型',
    pending:'默认参数 · 候选待确认',fallback:'名称格式化 · 默认参数'}
  const confirmed=()=>m.rule==='confirmed'||(!m.rule&&m.match?.includes('已确认'))
  let revision=0
  const rematch=button('refresh-cw','重新自动匹配',async()=>{
    const request=++revision,key=id.value.trim()
    if(timer)apply(false)
    rematch.setAttribute('aria-busy','true')
    rematch.classList.toggle('turned')
    try{
      const catalog=await call('catalogRecords')
      if(!d.open||request!==revision||key!==id.value.trim())return
      matchModel=createMatcher(catalog)
      info.prices=catalog.prices
      info.priceGaps=catalog.priceGaps
      priceEditor.refresh()
      const candidate=matchModel(key,item.protocol)
      apply(confirmed()&&(!m.matchedId||m.matchedId===candidate.matchedId))
      motion.reveal(rule,3,155)
    }catch(e){
      if(d.open&&request===revision)status.textContent=providerError(e)
    }finally{
      if(request===revision)rematch.removeAttribute('aria-busy')
    }
  })
  rematch.id='model-rematch'
  rematch.classList.add('model-rematch')
  rematch.dataset.tip='使用最新本地模型库，保留手动修改的参数'
  rule.closest('.model-rule').append(rematch)
  const accept=button(null,'采用',()=>apply(true))
  const reset=button(null,'恢复自动',()=>{manual.clear();apply(!timer&&confirmed())})
  reset.dataset.tip='清除手动覆盖，重新填入模型库参数'
  row.append(summary,accept,reset)
  const restoreField=formSelect('恢复单项能力',[['','恢复单项…']], '')
  restoreField.onchange=()=>{
    if(!manual.delete(restoreField.value))return
    apply(!timer&&confirmed())
  }
  row.append(restoreField)
  id.parentElement.after(row)
  let timer,applying=false
  function describe(){
    syncWindow()
    const labelsByField={contextWindow:'上下文',maxTokens:'最大输出',images:'图片',supportedLevels:'思考强度'}
    const active=Object.entries(rules).filter(([k])=>!manual.has(k)).map(([k,v])=>
      labelsByField[k]+' '+(k==='images'?(v?'支持':'不支持'):Array.isArray(v)?v.join(' / '):v))
    inherited.hidden=!active.length
    inherited.textContent='提供商覆盖生效 · '+active.join('，')+'。修改下方单项可覆盖提供商设置。'
    const key=id.value.trim()
    row.hidden=!key
    const candidate=key&&matchModel(key,item.protocol,confirmed())
    // This editor configures capabilities. Allow custom IDs to opt back in.
    const off=group.querySelector('[value=off]')
    off.hidden=!!key&&(!uxRules.canTurnOff(candidate)||m.thinkingControl==='fixed')
    accept.hidden=!candidate?.suggestion||confirmed()
    reset.hidden=restoreField.hidden=!manual.size
    restoreField.setItems([['','恢复单项…'],...[...manual].map(k=>[k,({name:'显示名称',contextWindow:'上下文长度',maxTokens:'最大输出',images:'图片支持',supportedLevels:'思考强度',api:'接口类型'})[k]])],'')
    rematch.disabled=!key
    const kind=m.rule||(confirmed()?'confirmed':m.match===candidate?.match?candidate?.rule:null)
    const target=m.matchedId||candidate?.matchedId
    const detail=target&&['prefix','alias','confirmed'].includes(kind)?' · '+target:''
    const allManual=Object.keys(controls).every(k=>manual.has(k)||k==='api'&&api.hidden)
    const label=kind==='prefix'&&target&&key.toLowerCase().endsWith('/'+target.toLowerCase())?'忽略厂商前缀':labels[kind]
    rule.textContent=!key?'等待输入模型 ID':allManual?'全部手动设置':(label||'沿用已有配置')+detail
    summary.textContent=(m.match||'已有配置')+(manual.size?' · 手动 '+manual.size+' 项':'')
    summary.dataset.tip=[...manual].map(k=>({name:'显示名称',contextWindow:'上下文长度',maxTokens:'最大输出',images:'图片支持',supportedLevels:'思考强度',api:'接口类型'})[k]).join('、')
  }
  function apply(confirm){
    clearTimeout(timer)
    timer=null
    if(!d.isConnected)return
    const key=id.value.trim()
    const record=matchModel(key,item.protocol,confirm)
    applying=true
    m.match=record.match
    m.rule=record.rule
    m.matchedId=record.matchedId
    m.thinkingControl=record.review?.mode
    status.textContent=''
    for(const [k,control] of Object.entries(controls)){
      if(manual.has(k))continue
      if(k==='images'){
        m.images=record.images
        images.ariaChecked=String(m.images)
      }else if(k==='supportedLevels'){
        for(const b of group.querySelectorAll('button'))b.ariaPressed=String(record.supportedLevels.includes(b.value))
      }else if(k==='api'){
        api.querySelector('button[value="'+record.api+'"]').click()
      }else control.value=record[k]
    }
    applying=false
    describe()
  }
  for(const [k,control] of Object.entries(controls)){
    control.addEventListener(control.tagName==='INPUT'?'input':'click',e=>{
      if(applying||control.tagName!=='INPUT'&&!e.target.closest('button'))return
      manual.add(k)
      describe()
    })
  }
  id.oninput=()=>{
    syncWindow()
    revision++
    rematch.removeAttribute('aria-busy')
    rematch.disabled=!id.value.trim()
    accept.hidden=true
    clearTimeout(timer)
    timer=setTimeout(()=>apply(false),300)
  }
  d.addEventListener('close',()=>clearTimeout(timer))
  describe()
  const footer=el('footer',''),status=el('small','provider-status')
  const save=button(null,index<0?'添加':'保存',()=>{
    if(timer)apply(false)
    m.manual=[...manual]
    m.id=id.value.trim()
    m.name=name.value.trim()||m.id
    m.maxTokens=max.valueAsNumber
    m.contextWindow=context.valueAsNumber
    m.supportedLevels=Array.from(group.querySelectorAll('[aria-pressed=true]:not([hidden])'),b=>b.value)
    if(!m.supportedLevels.length)return status.textContent='请至少选择一个支持的思考强度'
    if(!m.supportedLevels.includes(m.level))m.level=m.supportedLevels[0]
    if(!m.id||/[\s?#\\$]/.test(m.id)||m.id.length>256)return status.textContent='请输入有效的模型 ID'
    if(item.models.some((other,i)=>i!==index&&other.id===m.id))return status.textContent='该模型已添加'
    if(!max.validity.valid||!context.validity.valid||!m.maxTokens||!m.contextWindow||effective('maxTokens',m.maxTokens)>effective('contextWindow',m.contextWindow))
      return status.textContent='请检查高级参数，最大输出不能超过上下文长度'
    if(!priceEditor.valid())return status.textContent='请检查价格，单价应为非负数'
    if(!advanced.querySelector('.window-editor').valid())return status.textContent='请先确认上下文窗口大小'
    m.price=priceEditor.value()
    done(m)
    d.close()
  })
  save.className='primary'
  footer.append(button(null,'取消',()=>d.requestClose()),save)
  d.append(status,footer)
  const snapshot=()=>JSON.stringify([priceEditor.value(),m.windowRule,id.value,name.value,context.value,max.value,m.images,m.api,m.match,m.rule,m.matchedId,[...manual],
    ...Array.from(group.children,b=>b.ariaPressed)])
  // Preview newly recognized defaults in the editor. Persist only on explicit save.
  if(index>=0&&m.rule==='fallback'&&Array.isArray(m.manual)&&['exact','prefix'].includes(matchModel(m.id,item.protocol).rule)){
    apply(false)
    status.textContent='已匹配新版模型库，保存后生效。手动参数和单价保持不变。'
  }
  const initial=snapshot()
  guardChanges(d,d,()=>snapshot()!==initial,()=>save.click(),'模型有未保存的更改。保存会更新模型列表，之后还需保存提供商。')
  d.showModal()
  id.focus()
}

function providerBilling(item){
  const saved=item.billing||{},modes={reference:'官方参考价格',multiply:'官方价格 × 倍率',custom:'自定义价格',monthly:'包月订阅',free:'免费或本地',usage:'仅统计用量'}
  const mode=formSelect('计费方式',Object.entries(modes),saved.mode||'reference')
  mode.id='provider-billing'
  const body=el('div','provider-fields'),hint=el('small','')
  const unit=formSelect('计费币种',[['USD','美元'],['CNY','人民币'],['INR','印度卢比']],saved.currency||saved.price?.currency||'USD')
  const fields=el('div','price-grid')
  function amount(title,value,parent){
    const wrap=el('label','',title),input=el('input','')
    input.type='number';input.min=0;input.max=1e9;input.step='any';input.placeholder='未知'
    input.value=value??'';input.ariaLabel=title
    wrap.append(input);parent.append(wrap)
    return input
  }
  const rates=tokenPricing.keys.map((key,i)=>amount(['输入','输出','缓存读取','缓存写入'][i],saved.price?.[key],fields))
  const factor=amount('倍率',saved.multiplier??1,body),monthly=amount('每月订阅金额',saved.amount,body)
  const read=()=>{
    const type=mode.value
    if(type==='reference')return null
    if(type==='multiply')return {mode:type,multiplier:factor.valueAsNumber}
    if(type==='monthly')return {mode:type,amount:monthly.valueAsNumber,currency:unit.value}
    if(type==='custom')return {mode:type,price:{currency:unit.value,...Object.fromEntries(tokenPricing.keys.map((key,i)=>
      [key,rates[i].value===''&&!rates[i].validity.badInput?null:rates[i].valueAsNumber]))}}
    return {mode:type}
  }
  function refresh(){
    const type=mode.value
    body.replaceChildren()
    if(type==='multiply')body.append(factor.parentElement)
    if(type==='monthly')body.append(unit,monthly.parentElement)
    if(type==='custom')body.append(unit,el('small','','每百万 Token 单价，留空为未知。'),fields)
    hint.textContent=({monthly:'订阅费单独显示，不按请求分摊。',free:'请求费用按零计算。',usage:'不估算费用。'}[type]||'未匹配的价格显示为未知。')+' 三种模式共用，单模型手动价格优先。仅影响后续请求。'
  }
  mode.onchange=refresh;refresh()
  const node=settingsDetails('提供商计费',mode,body,hint)
  node.classList.add('price-box')
  return {node,read}
}
function capabilitySettings(item){
  const values=item.capabilities||{},fields=el('div','price-grid')
  function limit(label,key){
    const row=el('label','',label),n=el('input','')
    n.type='number';n.min=1;n.max=100000000;n.placeholder='跟随模型';n.value=values[key]??''
    n.ariaLabel=label;row.append(n);fields.append(row)
    return n
  }
  const context=limit('默认上下文长度','contextWindow'),max=limit('默认最大输出','maxTokens')
  const image=formSelect('默认图片能力',[['','跟随模型'],['yes','支持图片'],['no','仅文字']],values.images==null?'':values.images?'yes':'no')
  const levels=el('div','provider-line')
  const options=['off','low','medium','high','xhigh','max'].map((v,i)=>{
    const b=button(null,['关闭','低','中','高','超高','最高'][i],()=>{b.ariaPressed=String(b.ariaPressed!=='true')})
    b.value=v;b.ariaPressed=String(values.supportedLevels?.includes(v)??false)
    levels.append(b)
    return b
  })
  const reset=button('rotate-ccw','恢复提供商自动匹配',()=>{
    context.value=max.value=image.value=''
    for(const b of options)b.ariaPressed='false'
  })
  const node=settingsDetails('提供商能力覆盖',el('small','','单模型手动设置优先。留空或不选思考档位时沿用模型能力。'),fields,image,el('small','','支持的思考强度'),levels,reset)
  node.classList.add('provider-capabilities')
  function protocol(){
    const highest=options.at(-1)
    highest.hidden=item.protocol==='gemini'
  }
  protocol()
  function read(){
    const result={}
    if(context.value||context.validity.badInput)result.contextWindow=context.valueAsNumber
    if(max.value||max.validity.badInput)result.maxTokens=max.valueAsNumber
    if(image.value)result.images=image.value==='yes'
    const list=options.filter(b=>!b.hidden&&b.ariaPressed==='true').map(b=>b.value)
    if(list.length)result.supportedLevels=list
    return result
  }
  return {node,read,protocol}
}
function editProvider(item){
  const resized=motion.measure(modal)
  const panel=providerPanel(item.id?'编辑提供商':'添加提供商',manageProviders)
  panel.innerHTML=`
    <label>名称<input id="provider-name" placeholder="提供商名称" maxlength="80"></label>
    <div>
      <label id="provider-protocol">接口协议</label>
      <div id="provider-api" class="fold-region"><div><label>接口类型</label></div></div>
    </div>
    <div class="provider-fields"><label for="provider-url">API 地址</label>
      <div class="provider-line"><input id="provider-url" spellcheck="false" autocomplete="off"></div>
    </div>
    <div class="provider-fields"><label for="provider-key">API 密钥</label>
      <div class="provider-line"><input id="provider-key" type="password" autocomplete="off"></div>
    </div>
    <div class="provider-line"><strong id="provider-count"></strong><button id="provider-fetch">获取模型</button></div>
    <div id="provider-models"></div>
    <small class="provider-status" role="status"></small>
    <footer><button id="provider-remove">删除提供商</button><button id="provider-cancel">取消</button><button id="provider-save" class="primary">保存</button></footer>`
  const name=by('provider-name'),url=by('provider-url'),key=by('provider-key'),fetchButton=by('provider-fetch')
  const count=by('provider-count'),rows=by('provider-models'),status=panel.querySelector('.provider-status')
  const automatic=providerSwitch('自动排序',!item.manualOrder,on=>{item.manualOrder=!on;render()})
  automatic.dataset.tip='按模型名称自然排序，拖动模型后改为手动排序'
  automatic.id='provider-auto-order'
  const billing=providerBilling(item)
  const capabilities=capabilitySettings(item)
  count.parentElement.before(billing.node,capabilities.node,settingsDetails('高级设置',automatic))
  const remove=by('provider-remove'),save=by('provider-save'),api=by('provider-api')
  const enabled=providerSwitch('启用提供商',item.enabled,on=>{enabled.ariaChecked=String(on);item.enabled=on})
  panel.prepend(enabled)
  name.value=item.name
  url.value=item.url
  const suffixSwitch=providerSwitch('自动补全',item.autoSuffix,on=>{
    item.autoSuffix=on
    suffixSwitch.ariaChecked=String(on)
    updateSuffix()
  })
  suffixSwitch.id='provider-suffix'
  url.after(suffixSwitch)
  function updateSuffix(){
    const suffix=item.protocol==='gemini'?'/v1beta':'/v1'
    url.placeholder=providerUrls[item.protocol]+(item.autoSuffix?'':suffix)
    suffixSwitch.firstChild.textContent='自动补全 '+suffix
    suffixSwitch.dataset.tip='开启后自动补全版本后缀，关闭后按填写的地址请求'
  }
  updateSuffix()
  key.placeholder=item.hasKey?'已加密保存 · 留空沿用':'可留空'
  const eye=button('eye','',()=>{
    key.type=key.type==='password'?'text':'password'
    eye.replaceChildren(icon(key.type==='password'?'eye':'eye-off'))
    eye.ariaLabel=key.type==='password'?'显示密钥':'隐藏密钥'
  })
  eye.ariaLabel='显示密钥'
  key.parentElement.append(eye)
  if(item.hasKey){
    const clear=providerSwitch('清除已保存的密钥',false,on=>{
      item.clearKey=on
      clear.ariaChecked=String(on)
      key.disabled=on
      key.value=''
      key.placeholder=on?'无密钥':'已加密保存 · 留空沿用'
    })
    key.parentElement.after(clear)
  }
  api.inert=item.protocol!=='gpt'
  api.querySelector('label').append(segments(providerApis,item.api,v=>item.api=v))
  function clearTypedKey(){
    if(!key.value)return
    key.value=''
    status.textContent='服务地址或协议已变化，请重新填写密钥'
  }
  url.addEventListener('input',clearTypedKey)
  const preset=formSelect('服务预设',[['','自定义服务'],...Object.entries(providerTypes).map(([id,title])=>[id,title+' 官方'])],'')
  preset.id='provider-preset'
  const protocol=segments(providerTypes,item.protocol,v=>{
    if(v===item.protocol)return
    clearTypedKey()
    item.protocol=v
    preset.value=''
    capabilities.protocol()
    updateSuffix()
    api.inert=v!=='gpt'
  })
  by('provider-protocol').append(protocol)
  if(!item.id){
    const field=el('label','','服务预设')
    field.append(preset)
    name.parentElement.before(field)
    preset.onchange=()=>{
      const id=preset.value
      if(!id){clearTypedKey();return}
      if(item.models.length){
        preset.value=''
        status.textContent='请先移除已配置的模型，再切换官方服务'
        return
      }
      if(key.value){key.value='';status.textContent='已清空密钥，请填写对应服务的密钥'}
      item.protocol=id;protocol.setValue(id)
      name.value=providerTypes[id];url.value=providerUrls[id]
      item.autoSuffix=true;suffixSwitch.ariaChecked='true'
      item.api='chat';api.querySelector('.segments').setValue(item.api)
      api.inert=id!=='gpt';capabilities.protocol();updateSuffix()
    }
    for(const n of [name,url])n.addEventListener('input',()=>{preset.value=''})
  }
  const args=()=>({...item,capabilities:capabilities.read(),billing:billing.read(),name:name.value.trim(),key:key.value.trim(),url:url.value.trim()})
  async function run(action){
    panel.inert=true
    status.textContent='正在处理…'
    try{
      await action()
    }catch(e){status.textContent=providerError(e)}
    finally{panel.inert=false}
  }
  const current=()=>panel.isConnected&&modal.open
  function render(){
    const finish=motion.measure(modal)
    count.textContent='模型列表 · '+item.models.length
    automatic.ariaChecked=String(!item.manualOrder)
    const ordered=uxRules.orderedModels(item.models,item.manualOrder)
    rows.replaceChildren(sortable(ordered,m=>{
      const edit=button(null,m.name,()=>{
        const i=item.models.indexOf(m)
        modelEditor(item,i,model=>{item.models[i]=model;render()},billing.read,capabilities.read())
      })
      if(m.name!==m.id||m.match)edit.lastChild.append(el('em','',[m.name!==m.id?m.id:null,m.match].filter(Boolean).join(' · ')))
      const test=button('activity','测试',()=>run(async()=>{
        test.lastChild.textContent='测试中…'
        try{
          await call('testProvider',{...args(),model:m})
          test.lastChild.textContent='已连接'
          status.textContent=m.name+' · 连接成功'
        }catch(e){
          test.lastChild.textContent='失败'
          status.textContent=providerError(e)
          status.scrollIntoView({block:'nearest'})
        }
      }))
      test.ariaLabel='测试连接 '+m.name
      test.dataset.tip='测试连接 · 发送一条简短请求'
      const del=button('x','',async()=>{
        if(item.id){
          const {tasks,presets}=await call('dependencies',{provider:item.id,model:m.id})
          if((tasks.length||presets)&&!await ask('modelDependency',m.name+' · '+tasks.length+' 个工作流、'+presets+' 个助手'))return
        }
        const index=item.models.indexOf(m)
        if(index>=0){item.models.splice(index,1);render()}
      })
      del.ariaLabel='移除 '+m.name
      return [edit,test,del]
    },next=>{item.manualOrder=true;item.models=next;render()}))
    status.textContent=''
    finish()
  }
  const add=button('plus','',()=>modelEditor(item,-1,m=>{item.models.push(m);render()},billing.read,capabilities.read()))
  add.id='provider-add'
  add.ariaLabel='添加自定义模型'
  fetchButton.after(add)
  fetchButton.onclick=()=>run(async()=>{
    const ids=await call('discoverModels',args())
    if(!current())return
    status.textContent=''
    chooseRemote(ids,new Set(item.models.map(m=>m.id)),item.protocol,selected=>{
      for(const id of selected)item.models.push(matchModel(id,item.protocol))
      render()
    },name.value)
  })
  function persist(arg,exit=manageProviders){
    run(async()=>{
      await call('saveProvider',arg)
      key.value=''
      if(current())exit()
    })
  }
  // Compare persisted fields in stable order, including model order but not UI state.
  const snapshot=()=>JSON.stringify([
    name.value.trim(),url.value.trim(),key.value.trim(),!!item.clearKey,
    item.enabled,item.protocol,item.api,item.autoSuffix,!!item.manualOrder,billing.read(),capabilities.read(),
    item.models.map(m=>[m.id,m.name||m.id,m.contextWindow??128000,m.maxTokens??8192,
      m.images!==false,m.api||'',m.supportedLevels,m.match,m.rule,m.matchedId,m.manual,m.price,m.windowRule])
  ])
  const initial=snapshot()
  const leave=guardChanges(modal,panel,()=>snapshot()!==initial,exit=>persist(args(),exit),
    '提供商有未保存的更改。丢弃后，本次修改将无法恢复。')
  by('back').onclick=by('provider-cancel').onclick=()=>leave(manageProviders)
  save.onclick=()=>persist(args())
  remove.hidden=!item.id
  remove.onclick=()=>{
    if(remove.dataset.confirm)return persist({id:item.id,remove:true})
    remove.dataset.confirm='yes'
    remove.textContent='确认删除'
    call('dependencies',{provider:item.id}).then(({tasks,presets})=>{
      if(remove.dataset.confirm&&(tasks.length||presets))remove.textContent='确认删除 · 影响 '+tasks.length+' 个工作流、'+presets+' 个助手'
    }).catch(()=>{})
  }
  remove.onblur=()=>{delete remove.dataset.confirm;remove.textContent='删除提供商'}
  modal.addEventListener('close',()=>{
    key.value=''
    motion.afterClose(modal,()=>panel.remove())
  },{once:true})
  render()
  resized()
  motion.page(1)
  name.focus()
}
