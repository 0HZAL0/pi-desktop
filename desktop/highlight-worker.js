// Use the local grammars only. Convert the highlighter's span markup to
// offsets into the ORIGINAL string. No HTML crosses into the document.
function syntaxTokens(source,html){
  const tokens=[]
  const entities={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#x27;':"'"}
  const token=/<span class="([\w -]+)">|<\/span>|[^<]+/gy
  let index=0,offset=0,depth=0
  while(index<html.length){
    const match=token.exec(html)
    if(!match)return null
    index=token.lastIndex
    if(match[1]){
      if(++depth>128)return null
      tokens.push(match[1])
    }else if(match[0]==='</span>'){
      if(--depth<0)return null
      tokens.push(null)
    }else{
      const text=match[0].replace(/&(?:amp|lt|gt|quot|#x27);/g,e=>entities[e])
      if(!source.startsWith(text,offset))return null
      offset+=text.length
      tokens.push(offset)
    }
  }
  return depth===0&&offset===source.length?tokens:null
}
if(typeof module!=='undefined')module.exports={syntaxTokens}
else{
  importScripts('../node_modules/@highlightjs/cdn-assets/highlight.min.js',
    ...['powershell','dos','dockerfile','dart'].map(lang=>'../node_modules/@highlightjs/cdn-assets/languages/'+lang+'.min.js'))
  self.onmessage=({data:{source,language}})=>{
    try{
      self.postMessage(syntaxTokens(source,hljs.highlight(source,{language,ignoreIllegals:true}).value))
    }catch{self.postMessage(null)}
  }
}
