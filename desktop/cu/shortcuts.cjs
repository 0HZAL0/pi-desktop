// Only one chord is sent per call. Application switching and the Windows
// file dialogs go through chat.cjs so focus and file permissions still apply.
const codes={
  ctrl:17,shift:16,alt:18,enter:13,tab:9,escape:27,backspace:8,delete:46,insert:45,
  home:36,end:35,left:37,up:38,right:39,down:40,pageup:33,pagedown:34,space:32,
  plus:187,minus:189,comma:188,period:190,slash:191,semicolon:186,quote:222,
  bracketleft:219,bracketright:221,backslash:220
}
const aliases={
  control:'ctrl',ctl:'ctrl',option:'alt',return:'enter',esc:'escape',del:'delete',
  ins:'insert',pgup:'pageup',pgdn:'pagedown',pgdown:'pagedown',spacebar:'space',
  arrowleft:'left',arrowright:'right',arrowup:'up',arrowdown:'down',
  '=':'plus','-':'minus',',':'comma','.':'period','/':'slash',';':'semicolon',
  '[':'bracketleft',']':'bracketright','\\':'backslash',"'":'quote',
  回车:'enter',空格:'space',退格:'backspace',删除:'delete',上:'up',下:'down',左:'left',右:'right'
}
const modifiers=['ctrl','alt','shift']
const navigation='left right up down home end pageup pagedown'
const rules={
  '':navigation+' enter tab escape space delete backspace insert f1 f2 f3 f4 f5 f6 f7 f8 f9 f10 f11 f12',
  shift:navigation+' enter tab space insert f3 f4 f5 f6 f7 f8 f9 f10 f11 f12',
  ctrl:navigation+' a b c d e f g h i j k l m n p q r t u v w x y z tab enter insert backspace delete space f2 f3 f4 f5 f6 f9 f10 f11 f12 plus minus comma period slash semicolon quote bracketleft bracketright backslash',
  'ctrl+shift':navigation+' a b c d e f g h i j k l m n p r t u v w x y z tab enter space f3 f4 f5 f6 f10 f12 plus minus comma period slash bracketleft bracketright backslash',
  alt:navigation+' enter d e f h i m n o p r s t v w x f8 f9 f10 f11 f12',
  'alt+shift':navigation+' f10'
}
const allowed=new Map(Object.entries(rules).map(([k,v])=>[k,new Set(v.split(' '))]))
const clipboard=new Map([
  ['ctrl+c','copy'],['ctrl+insert','copy'],['ctrl+x','cut'],
  ['ctrl+v','paste'],['shift+insert','paste'],['ctrl+shift+v','paste_plain']
])
const files=new Map([['ctrl+o','open_file'],['ctrl+s','save_file'],['ctrl+shift+s','save_as']])
function parse(value){
  if(typeof value!=='string'||!value.trim()||value.length>60)throw Error('请指定一组快捷键')
  const parts=value.normalize('NFKC').toLowerCase().replace(/\s/g,'').replace(/\+\+$/,'+plus')
    .split('+').map(k=>Object.hasOwn(aliases,k)?aliases[k]:k)
  const key=parts.pop()
  if(!key||parts.some(k=>!modifiers.includes(k))||new Set(parts).size!==parts.length)
    throw Error('每次只发送一组应用内快捷键，修饰键使用 Ctrl、Alt 或 Shift')
  const mods=modifiers.filter(k=>parts.includes(k))
  const chord=[...mods,key].join('+')
  if(files.has(chord))return {action:files.get(chord),chord}
  if(chord==='alt+tab')return {action:'switch',chord}
  const digit=/^[0-9]$/.test(key)&&['ctrl','alt','ctrl+shift'].includes(mods.join('+'))
  if(!digit&&!allowed.get(mods.join('+'))?.has(key))throw Error('不支持该按键组合，请使用应用内快捷键或控件')
  const code=Object.hasOwn(codes,key)?codes[key]:/^f\d+$/.test(key)?111+Number(key.slice(1)):key.toUpperCase().charCodeAt(0)
  return {action:clipboard.get(chord)||'hotkey',chord,codes:[...mods.map(k=>codes[k]),code].join('+')}
}
function shortcut(value){
  const parsed=parse(value)
  if(!parsed.codes)throw Error('请用窗口切换或文件操作处理该快捷键')
  return parsed.codes
}
module.exports={parse,shortcut}
