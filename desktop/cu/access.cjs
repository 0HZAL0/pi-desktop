const path=require('node:path').win32
const rules=['inherit','read','ask','deny','allow']
const valid=exe=>typeof exe==='string'&&/^[a-z]:\\[^:"<>|?*\x00-\x1f]+\.exe$/i.test(exe)&&path.normalize(exe)===exe
const same=(a,b)=>!!a&&!!b&&a.toLowerCase()===b.toLowerCase()
function preferences(p){
  return {defaultOn:p?.defaultOn===true,border:p?.border!==false,pointer:p?.pointer!==false,sound:p?.sound!==false,
    apps:Array.isArray(p?.apps)?p.apps.filter(a=>valid(a?.exe)&&rules.includes(a.rule)).map(a=>({...a})):[],
    history:Array.isArray(p?.history)?p.history.slice(0,100):[]}
}
function ruleFor(apps,name,exe){
  const stem=v=>path.basename(v||'').replace(/\.exe$/i,'').toLowerCase()
  const matches=apps.filter(a=>stem(a.exe)===stem(name)||same(a.exe,exe))
  for(const key of ['deny','read','ask'])if(matches.some(a=>a.rule===key))return key
  return matches.some(a=>a.rule==='allow'&&same(a.exe,exe))?'allow':'inherit'
}
module.exports={preferences,ruleFor,valid,same,rules}
