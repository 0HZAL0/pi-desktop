const create=new URLSearchParams(location.search).get('action')==='create'
const [password,repeat]=document.querySelectorAll('input')
const submit=document.querySelector('button'),out=document.querySelector('output')
if(create){
  document.querySelector('h1').textContent='设置便携密码'
  document.querySelector('p').textContent='可用 4～6 位数字，建议用至少 8 个字符的长密码。忘记密码将无法恢复加密内容。'
  repeat.hidden=false
  repeat.required=true
  submit.textContent='设置密码并进入'
}
document.querySelector('form').onsubmit=async event=>{
  event.preventDefault()
  if(submit.disabled)return
  if(create&&password.value!==repeat.value){out.textContent='两次输入的密码不一致';return}
  submit.disabled=true
  out.textContent='正在解锁…'
  const error=await window.unlock(password.value)
  password.value=repeat.value=''
  if(error){submit.disabled=false;out.textContent=error;password.focus()}
  else out.textContent='正在打开工作区…'
}
