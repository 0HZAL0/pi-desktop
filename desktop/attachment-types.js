// The picker, drop handler and parser share one extension policy. Never trust a supplied MIME.
const attachmentTypes=(()=>{
  const types={
    image:'png jpg jpeg gif webp bmp avif',
    document:'pdf docx xlsx pptx epub zip rtf',
    media:'wav mp3 ogg flac m4a mp4 webm mov',
    text:'txt md markdown mdx rst log csv tsv json jsonl jsonc yaml yml toml ini conf config properties cfg xml svg html htm xhtml css scss sass less sql graphql js mjs cjs jsx ts mts cts tsx vue svelte py pyi ipynb rb php go rs java kt kts scala swift dart lua sh bash zsh ps1 bat cmd c h cc cpp cxx hpp cs fs vb r pl asm m mm gradle cmake tex diff patch srt vtt'
  }
  const map=new Map(Object.entries(types).flatMap(([kind,list])=>list.split(' ').map(ext=>[ext,kind])))
  const ext=name=>name.split('.').pop().toLowerCase()
  const kind=name=>/(^|[\\/])(Dockerfile|Makefile|CMakeLists.txt|LICENSE|README|\.gitignore|\.editorconfig)$/i.test(name)?'text':name.includes('.')&&map.get(ext(name))
  const skip=name=>name.split(/[\\/]/).some(k=>/^(?:\.|node_modules$|dist$|build$|target$|vendor$|__pycache__$|venv$)/i.test(k)||/^(id_rsa|id_ed25519|credentials\.json|secrets?\..+)$/i.test(k))
  return {kind,ext,skip}
})()
if(typeof module!=='undefined')module.exports=attachmentTypes
