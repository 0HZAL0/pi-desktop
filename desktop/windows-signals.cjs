const fs=require('node:fs')
const path=require('node:path')

// Read only the foreground window's public geometry and class. No process scanning.
function windowsSignals(){
  const koffi=require('koffi')
  const user=koffi.load('user32.dll')
  const state=koffi.load('shell32.dll').func('int SHQueryUserNotificationState(_Out_ int *state)')
  const foreground=user.func('void *GetForegroundWindow()')
  const monitor=user.func('void *MonitorFromWindow(void *window, unsigned int flags)')
  const monitorInfo=user.func('int GetMonitorInfoW(void *monitor, void *info)')
  const rect=user.func('int GetWindowRect(void *window, void *rect)')
  const className=user.func('int GetClassNameW(void *window, void *name, int length)')
  const style=user.func('uint32_t GetWindowLongW(void *window, int index)')
  function gaming(){
    const status=[0]
    if(state(status)===0&&status[0]===3)return true
    const hwnd=foreground()
    if(!hwnd||style(hwnd,-16)&0x00c00000)return false // WS_CAPTION
    const r=Buffer.alloc(16),m=Buffer.alloc(40),name=Buffer.alloc(512)
    m.writeUInt32LE(m.length)
    if(!rect(hwnd,r)||!monitorInfo(monitor(hwnd,2),m))return false
    if(!r.equals(m.subarray(4,20)))return false
    const cls=name.toString('utf16le',0,2*className(hwnd,name,256))
    if(/^(Progman|WorkerW|Shell_TrayWnd|Chrome_WidgetWin.*|MozillaWindowClass|ApplicationFrameWindow|screenClass|Qt.*QWindowIcon|mpv|VLC.*|PotPlayer.*)$/i.test(cls))return false
    return status[0]===2||/UnityWndClass|UnrealWindow|GLFW|SDL|Valve001|Godot|CryENGINE|LaunchUnreal/i.test(cls)
  }
  const reg=koffi.load('advapi32.dll').func('int RegGetValueW(intptr_t key, str16 subkey, str16 value, uint32_t flags, void *type, void *data, _Inout_ uint32_t *size)')
  function systemTone(){
    const bytes=Buffer.alloc(65536),length=[bytes.length]
    const result=reg(-2147483647,'AppEvents\\Schemes\\Apps\\.Default\\Notification.Default\\.Current',null,6,null,bytes,length)
    const file=result===0?bytes.toString('utf16le',0,length[0]).replace(/\0+$/,''):path.join(process.env.SystemRoot,'Media','Windows Notify System Generic.wav')
    if(!file)throw Error('Windows 通知音设为无，请选择其他提示音')
    if(!/^[A-Z]:\\.*\.wav$/i.test(file)||fs.statSync(file).size>10485760)throw Error('无法读取 Windows 通知音')
    return fs.readFileSync(file)
  }
  return {gaming,systemTone}
}
module.exports=windowsSignals
