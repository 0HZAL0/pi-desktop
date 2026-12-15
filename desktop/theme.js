// Run before any visible markup or third-party scripts, including on reload.
function theme(dark){
  document.body.classList.toggle('dark',dark)
  localStorage.theme=dark?'dark':'light'
  return window.pi.call('theme',dark)
}
theme(localStorage.theme==='dark')
