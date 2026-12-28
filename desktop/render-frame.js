// Opaque-origin frame. Load only packaged engines, never remote resources.
const engines=new Map()
function load(kind,code){
  if(!engines.has(kind))engines.set(kind,new Promise((resolve,reject)=>{
    const script=document.createElement('script')
    if(kind==='math'){
      window.MathJax={startup:{typeset:false},svg:{fontCache:'none'},tex:{packages:{'[-]':['require','autoload','html']},maxBuffer:16000}}

    }
    script.textContent=code
    document.head.append(script)
    resolve(kind==='math'?MathJax.startup.promise:undefined)
  }))
  return engines.get(kind)
}
let serial=0
addEventListener('message',async e=>{
  if(e.source!==parent||!e.ports[0])return
  const {kind,text,display,dark}=e.data,port=e.ports[0]
  try{
    if(!['math','mermaid'].includes(kind))throw Error('未知组件')
    if(e.data.code){
      try{await load(kind,e.data.code)}catch(e){engines.delete(kind);throw e}
      port.postMessage({ready:true})
      return
    }
    if(!engines.has(kind)||!text.trim()||text.length>16000)throw Error('请检查源码长度')
    let svg,mml
    if(kind==='math'){
      const options={display}
      const result=await MathJax.tex2svgPromise(text,options)
      if(result.querySelector('[data-mjx-error]'))throw Error('请检查公式语法')
      svg=result.querySelector('svg')
      mml=await MathJax.tex2mmlPromise(text,options)
      svg.style.color=dark?'#eee':'#242424'
    }else{
      if(/%%\s*\{|^\s*---/.test(text))throw Error('不支持内嵌配置')
      mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:dark?'dark':'default',htmlLabels:false,flowchart:{htmlLabels:false},maxEdges:300,suppressErrorRendering:true})
      const result=await mermaid.render('diagram'+(++serial),text)
      svg=new DOMParser().parseFromString(result.svg,'image/svg+xml').documentElement
      if(svg.localName!=='svg')throw Error('图表格式错误')
      const [, ,w,h]=svg.getAttribute('viewBox').split(/[, ]+/).map(Number)
      if(w>0&&h>0){svg.setAttribute('width',w);svg.setAttribute('height',h)}
    }
    svg.querySelectorAll('script,foreignObject,iframe,object,embed,animate,set').forEach(n=>n.remove())
    for(const node of [svg,...svg.querySelectorAll('*')])for(const attr of [...node.attributes]){
      if(/^on/i.test(attr.name)||attr.localName==='href'&&!attr.value.startsWith('#'))node.removeAttributeNode(attr)
    }
    const source=new XMLSerializer().serializeToString(svg)
    if(source.length>4000000||/@import|url\(\s*['"]?(?:https?:|file:|\/\/)/i.test(source))throw Error('请检查图表内容')
    port.postMessage({source,mml})
  }catch{port.postMessage({error:'无法预览，请检查源码'})}
  finally{port.close()}
})
