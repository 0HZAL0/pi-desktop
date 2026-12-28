const {key:messageKey}=require('./message-identity.js')
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const fs=require('node:fs'),path=require('node:path')

if(isMainThread){
  let worker,serial=0,idle
  const pending=new Map()
  module.exports=function search(data,chats,query,options){
    if(typeof query!=='string'||!query.trim())return []
    clearTimeout(idle)
    if(!worker){
      const thread=worker=new Worker(__filename,{workerData:path.join(data,'sessions')})
      thread.on('message',({id,hits})=>{
        pending.get(id)?.resolve(hits)
        pending.delete(id)
        if(!pending.size)idle=setTimeout(()=>{worker=null;thread.terminate()},120000).unref()
      })
      function stopped(){
        if(worker!==thread)return
        clearTimeout(idle)
        worker=null
        for(const job of pending.values())job.reject(Error('无法搜索会话内容'))
        pending.clear()
      }
      thread.on('error',stopped)
      thread.on('exit',stopped)
    }
    const sessions=chats.filter(c=>options?.archive||!c.archivedAt).map(({id,folder})=>({id,folder}))
    return new Promise((resolve,reject)=>{
      const id=++serial
      worker.postMessage({id,sessions,query,options})
      pending.set(id,{resolve,reject})
    })
  }
}else{
  const {findMostRecentSession,loadEntriesFromFile}=require('../node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js')
  const {marked}=require('marked')
  const attachments=require('./attachment-record.cjs')
  const versions=require('./message-versions.cjs')
  const {join,split}=require('./ux-rules.js')
  const cache=new Map()
  let cachedChars=0
  function plainText(tokens,separator=''){
    return tokens.map(t=>{
      if(t.type==='table')return plainText([...t.header,...t.rows.flat()],' ')
      if(t.type==='list')return plainText(t.items,' ')
      if(t.type==='html'||t.type==='image')return ''
      if(t.type==='br'||t.type==='space')return ' '
      if(t.tokens)return plainText(t.tokens,t.type==='blockquote'||t.type==='list_item'?' ':'')
      return t.text||''
    }).join(separator)
  }
  function messages({id,folder}){
    const file=findMostRecentSession(path.join(workerData,id),folder)
    if(!file)return []
    const {mtimeMs,size}=fs.statSync(file)
    const previous=cache.get(id)
    if(previous?.file===file&&previous.mtimeMs===mtimeMs&&previous.size===size)return previous.texts
    // Follow Pi's active branch backwards without opening or rewriting the session.
    const entries=loadEntriesFromFile(file)
    const byId=new Map(entries.map(e=>[e.id,e]))
    const texts=[],edits=new Map()
    let chars=0
    for(let e=entries.at(-1);e&&byId.delete(e.id);e=byId.get(e.parentId)){
      if(versions.edited(e)&&!edits.has(e.targetId))edits.set(e.targetId,e.replacement?.content)
      if(e.type!=='message')continue
      const m=e.message
      if(m?.role!=='user'&&m?.role!=='assistant')continue
      const content=edits.get(e.id)??m.content
      const text=typeof content==='string'?content:
        content.filter(part=>part.type==='text').map(part=>part.text).join('\n')
      if(!text)continue
      const layout=m.role==='user'&&attachments.read(e,byId.get(e.parentId))
      const body=layout?.plain!=null?join(layout.plain,split(text,layout).items):
        m.role==='assistant'?plainText(marked.lexer(text),' '):text
      const value=body.replace(/\s+/g,' ').trim()
      texts.push({text:value,role:m.role,at:new Date(m.timestamp??e.timestamp).getTime(),key:messageKey({...m,entryId:e.id})})
      chars+=value.length
    }
    cachedChars+=chars-(previous?.chars||0)
    cache.set(id,{file,mtimeMs,size,texts,chars})
    while(cachedChars>16*1024*1024){
      const key=cache.keys().next().value
      cachedChars-=cache.get(key).chars
      cache.delete(key)
    }
    return texts
  }
  parentPort.on('message',({id,sessions,query,options})=>{
    const pattern=new RegExp(RegExp.escape(query),'iu')
    const hits=[]
    for(const session of sessions){
      try{
        const rows=messages(session)
        if(options?.context){
          const index=options.key?rows.findIndex(t=>t.key===options.key):0
          if(index>=0)for(let i=Math.min(rows.length-1,index+1);i>=Math.max(index-1,0);i--){
            const t=rows[i],matched=i===index
            const pos=matched?Math.max(0,t.text.search(pattern)):0
            const start=Math.max(0,pos-1600),end=Math.min(t.text.length,start+5000)
            hits.push({...t,matched,text:(start?'…':'')+t.text.slice(start,end)+(end<t.text.length?'…':'')})
          }
          continue
        }
        const found=[]
        let first
        for(const {text,key,role,at} of rows){
          if(options?.role&&options.role!==role)continue
          if(options?.start!=null&&!(at>=options.start)||options?.end!=null&&!(at<options.end))continue
          first??=key
          const match=pattern.exec(text)
          if(!match)continue
          const start=Math.max(0,match.index-28),end=match.index+match[0].length+54
          const snippet=(start?'…':'')+text.slice(start,end)+(end<text.length?'…':'')
          if(options?.all)found.push({snippet,key,role,at})
          else{hits.push([session.id,{snippet,key}]);break}
        }
        if(options?.all&&first)hits.push([session.id,found,first])
      }catch{ /* A missing or damaged transcript must not block the other sessions. */ }
    }
    parentPort.postMessage({id,hits})
  })
}
