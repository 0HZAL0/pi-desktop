function manageProviders(){
  modal.classList.remove('chat-search','library')
  modal.classList.add('managing')
  by('back').hidden=false
  by('back').onclick=settings
  by('filter').hidden=by('feature-footer').hidden=true
  by('heading').textContent='模型服务'
  const list=by('list'),loading=el('p','','正在读取配置…')
  list.replaceChildren(loading)
  motion.page(1)
  by('back').focus()
  call('providers').then(items=>{
    if(!loading.isConnected||!modal.open)return
    loading.remove()
    const names={gpt:'OpenAI Chat Completions',claude:'Anthropic Messages',gemini:'Google GenerateContent'}
    for(const item of items){
      const row=button('server',item.name,()=>editProvider(item))
      row.dataset.provider=item.id
      row.lastChild.append(el('em','',names[item.id]))
      row.append(el('small','',item.configured?item.models.length+' 个模型':'未配置'),icon('chevron-right'))
      list.append(row)
    }
  }).catch(()=>{loading.textContent='无法读取模型配置'})
}

function editProvider(item){
  by('heading').textContent=item.name+' 接口'
  by('back').onclick=manageProviders
  const panel=el('div','provider-panel')
  panel.innerHTML=`
    <label>接口地址<input id="provider-url" spellcheck="false" autocomplete="off"></label>
    <label>API 密钥<input id="provider-key" type="password" autocomplete="off"></label>
    <div class="provider-line"><strong id="provider-count"></strong><button id="provider-fetch">从上游获取</button></div>
    <div class="provider-line"><input id="provider-id" aria-label="模型 ID" placeholder="筛选或输入自定义模型 ID" spellcheck="false"><button id="provider-add">添加</button></div>
    <div id="provider-models"></div>
    <div id="provider-status" role="status"></div>
    <footer><button id="provider-remove">移除配置</button><button id="provider-save" class="primary">保存</button></footer>`
  by('list').replaceChildren(panel)
  const url=by('provider-url'),key=by('provider-key'),query=by('provider-id')
  const count=by('provider-count'),rows=by('provider-models'),status=by('provider-status')
  const fetchButton=by('provider-fetch'),save=by('provider-save'),remove=by('provider-remove')
  const selected=new Set(item.models)
  let remote=[],revision=0
  url.value=url.placeholder=item.url
  key.placeholder=item.configured?'已加密保存 · 留空沿用原密钥':'输入 API 密钥'
  remove.hidden=!item.configured
  status.textContent='密钥由系统加密，仅保存在本机。'
  modal.addEventListener('close',()=>{key.value='';panel.remove()},{once:true})
  function render(){
    count.textContent='已选模型 · '+selected.size
    rows.replaceChildren()
    const filter=query.value.trim().toLowerCase()
    for(const id of new Set([...selected,...remote])){
      if(!id.toLowerCase().includes(filter))continue
      const row=el('label',''),check=el('input','')
      check.type='checkbox'
      check.checked=selected.has(id)
      check.onchange=()=>{
        if(check.checked)selected.add(id)
        else selected.delete(id)
        count.textContent='已选模型 · '+selected.size
      }
      row.append(check,el('span','',id))
      rows.append(row)
    }
    if(!rows.childElementCount)rows.append(el('small','',filter?'无匹配项，可直接添加该 ID':'获取上游列表，或手动添加模型'))
  }
  query.oninput=render
  by('provider-add').onclick=()=>{
    const id=query.value.trim()
    if(!id){query.focus();return}
    selected.add(id)
    query.value=''
    render()
    rows.scrollTop=rows.scrollHeight
  }
  query.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)by('provider-add').click()}
  const credentials=()=>({id:item.id,url:url.value.trim(),key:key.value.trim()})
  url.oninput=key.oninput=()=>{
    revision++
    remote=[]
    fetchButton.disabled=false
    status.textContent=item.configured&&url.value.trim()!==item.url?'变更地址后请重新填写密钥。':'密钥由系统加密，仅保存在本机。'
    render()
  }
  fetchButton.onclick=async()=>{
    const token=++revision
    fetchButton.disabled=true
    status.textContent='正在获取模型…'
    try{
      const result=await call('discoverModels',credentials())
      if(token!==revision)return
      remote=result
      query.value=''
      render()
      status.textContent=remote.length?'获取到 '+remote.length+' 个模型，请勾选后保存。':'上游没有可用模型，可手动添加。'
    }catch(e){if(token===revision)status.textContent=e.message.split('Error: ').pop()}
    finally{if(token===revision)fetchButton.disabled=false}
  }
  async function persist(clear){
    revision++
    save.disabled=remove.disabled=true
    try{
      await call('saveProvider',clear?{id:item.id,remove:true}:{...credentials(),models:[...selected]})
      key.value=''
      if(panel.isConnected&&modal.open)manageProviders()
    }catch(e){
      status.textContent=e.message.split('Error: ').pop()
      save.disabled=remove.disabled=fetchButton.disabled=false
    }
  }
  save.onclick=()=>persist(false)
  remove.onclick=()=>{
    remove.textContent='确认移除'
    remove.onclick=()=>persist(true)
    remove.onblur=()=>{remove.textContent='移除配置';remove.onclick=confirmRemove}
  }
  const confirmRemove=remove.onclick
  render()
  motion.page(1)
  url.focus()
}
