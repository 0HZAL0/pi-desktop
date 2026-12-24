for(const b of document.querySelectorAll('button'))b.onclick=async()=>{
  const [t]=await chrome.tabs.query({currentWindow:true,active:true})
  const result=await chrome.runtime.sendMessage({op:b.id,key:document.querySelector('input').value,id:t.id,url:t.url})
  document.querySelector('output').textContent=result
}
