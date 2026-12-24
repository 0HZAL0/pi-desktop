use super::*;

use std::sync::{
    atomic::{AtomicUsize, Ordering},
    mpsc, OnceLock,
};
use windows::Win32::{
    Foundation::{LRESULT, POINT, RECT},
    System::Threading::{QueryFullProcessImageNameW, PROCESS_NAME_WIN32},
    UI::Input::KeyboardAndMouse::*,
};
static STOP: OnceLock<Instant> = OnceLock::new();
static MARK: AtomicUsize = AtomicUsize::new(0);
static USER: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
fn takeover() {
    USER.store(true, Ordering::SeqCst);
    stop();
}
fn stop() {
    STOP.get_or_init(Instant::now);
}
fn running() -> Result<()> {
    ensure!(STOP.get().is_none(), "人工接管或已撤销");
    Ok(())
}
fn may_type(before: &str, value: &str) -> bool {
    before.is_empty()
        && !value.trim().is_empty()
        && value.encode_utf16().count() <= 180
        && !value.chars().any(char::is_control)
}
fn same_bounds(old: [i32; 4], now: [i32; 4]) -> bool {
    old == now
}
fn bounds(doc: isize) -> Result<[i32; 4]> {
    let mut r = RECT::default();
    unsafe {
        GetWindowRect(handle(doc), &mut r)?;
    }
    ensure!(
        r.right - r.left > 180 && r.bottom - r.top > 120,
        "正文区域太小"
    );
    Ok([r.left, r.top, r.right, r.bottom])
}
fn trusted_exe(pid: u32) -> Result<bool> {
    let mut buf = [0u16; 1024];
    let mut size = buf.len() as u32;
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)?;
        let query = QueryFullProcessImageNameW(
            h,
            PROCESS_NAME_WIN32,
            windows::core::PWSTR(buf.as_mut_ptr()),
            &mut size,
        );
        CloseHandle(h)?;
        query?;
    }
    let expected = std::env::var("ProgramFiles")? + r"\Windows NT\Accessories\wordpad.exe";
    Ok(expected.eq_ignore_ascii_case(&String::from_utf16(&buf[..size as usize])?))
}
fn caption(id: Identity) -> String {
    let mut title = [0u16; 512];
    let n = unsafe { GetWindowTextW(handle(id.window), &mut title) };
    String::from_utf16_lossy(&title[..n.max(0) as usize])
}
unsafe extern "system" fn list(h: HWND, p: LPARAM) -> BOOL {
    if unsafe { IsWindowVisible(h) }.as_bool() && class(h) == "WordPadClass" {
        // EnumWindows calls us synchronously on the owning thread.
        unsafe { &mut *(p.0 as *mut Vec<u32>) }.push(pid_of(h));
    }
    BOOL(1)
}
pub fn windows() -> Result<()> {
    let mut pids: Vec<u32> = Vec::new();
    unsafe {
        EnumWindows(Some(list), LPARAM(&mut pids as *mut Vec<u32> as isize))?;
    }
    let mut rows = Vec::new();
    for pid in pids {
        if let Ok(id) = identity(pid, true) {
            if trusted_exe(pid).unwrap_or(false) {
                if let Ok(rect) = bounds(id.editor) {
                    rows.push(json!({"pid":pid,"created":id.created.to_string(),"window":id.window,"editor":id.editor,
                      "title":caption(id),"bounds":rect}));
                }
            }
        }
    }
    println!("{}", json!({"windows":rows}));
    Ok(())
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Action {
    Inspect,
    Background,
    Type,
    Select,
    Drag,
    Click,
    Scroll,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Choice {
    pid: u32,
    created: String,
    window: isize,
    editor: isize,
    title: String,
    bounds: [i32; 4],
    action: Action,
    #[serde(default)]
    text: String,
}
impl Choice {
    fn verify(&self) -> Result<Identity> {
        let id = identity(self.pid, true)?;
        ensure!(
            self.created == id.created.to_string()
                && self.window == id.window
                && self.editor == id.editor
                && self.title == caption(id)
                && same_bounds(self.bounds, bounds(id.editor)?),
            "目标窗口、文档或位置已变化"
        );
        running()?;
        Ok(id)
    }
    fn focused(&self, p: POINT) -> Result<()> {
        self.verify()?;
        let mut info = GUITHREADINFO {
            cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
            ..Default::default()
        };
        unsafe {
            GetGUIThreadInfo(0, &mut info)?;
            ensure!(
                GetForegroundWindow() == handle(self.window)
                    && info.hwndActive == handle(self.window)
                    && info.hwndFocus == handle(self.editor)
                    && info.hwndMenuOwner.is_invalid()
                    && (info.hwndCapture.is_invalid() || info.hwndCapture == handle(self.editor)),
                "目标已失焦"
            );
            ensure!(WindowFromPoint(p) == handle(self.editor), "正文有遮挡");
        }
        running()
    }
}
// Only distinguish this helper's events from takeover. Never collect keys or coordinates.
unsafe extern "system" fn mouse_hook(n: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    if n >= 0
        && unsafe { (*(l.0 as *const MSLLHOOKSTRUCT)).dwExtraInfo } != MARK.load(Ordering::Relaxed)
    {
        takeover();
    }
    unsafe { CallNextHookEx(None, n, w, l) }
}
unsafe extern "system" fn key_hook(n: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    if n >= 0
        && unsafe { (*(l.0 as *const KBDLLHOOKSTRUCT)).dwExtraInfo } != MARK.load(Ordering::Relaxed)
    {
        takeover();
    }
    unsafe { CallNextHookEx(None, n, w, l) }
}
fn watch() -> Result<()> {
    let (tx, rx) = mpsc::sync_channel(1);
    thread::spawn(move || unsafe {
        let m = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook), None, 0);
        let k = SetWindowsHookExW(WH_KEYBOARD_LL, Some(key_hook), None, 0);
        let _ = tx.send(m.is_ok() && k.is_ok());
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
            DispatchMessageW(&msg);
        }
        stop();
    });
    ensure!(rx.recv_timeout(Duration::from_secs(2))?, "无法启用接管保护");
    Ok(())
}
fn mouse(flags: MOUSE_EVENT_FLAGS, x: i32, y: i32, data: u32) -> INPUT {
    INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx: x,
                dy: y,
                mouseData: data,
                dwFlags: flags,
                dwExtraInfo: MARK.load(Ordering::Relaxed),
                ..Default::default()
            },
        },
    }
}
fn key(vk: VIRTUAL_KEY, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: scan,
                dwFlags: flags,
                dwExtraInfo: MARK.load(Ordering::Relaxed),
                ..Default::default()
            },
        },
    }
}
fn send(i: INPUT) -> Result<()> {
    ensure!(
        unsafe { SendInput(&[i], std::mem::size_of::<INPUT>() as i32) } == 1,
        "系统拒绝输入"
    );
    Ok(())
}
fn move_to(p: POINT) -> Result<INPUT> {
    unsafe {
        let x = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let y = GetSystemMetrics(SM_YVIRTUALSCREEN);
        let w = GetSystemMetrics(SM_CXVIRTUALSCREEN);
        let h = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        ensure!(
            w > 0 && h > 0 && p.x >= x && p.x < x + w && p.y >= y && p.y < y + h,
            "超出显示范围"
        );
        Ok(mouse(
            MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
            ((p.x - x) * 65536 + w / 2) / w,
            ((p.y - y) * 65536 + h / 2) / h,
            0,
        ))
    }
}

struct Dispatch {
    held: Vec<INPUT>,
    events: u32,
    last: Option<Instant>,
}
impl Dispatch {
    fn issue(&mut self, input: INPUT, release: Option<INPUT>) -> Result<()> {
        running()?;
        send(input)?;
        self.last = Some(Instant::now());
        self.events += 1;
        if let Some(up) = release {
            self.held.push(up);
        }
        if std::env::args().nth(2).as_deref() == Some("--trace") {
            println!("{}", json!({"event":self.events}));
        }
        Ok(())
    }
    fn release(&mut self) -> Result<()> {
        while let Some(up) = self.held.last() {
            send(*up)?;
            self.held.pop();
        }
        Ok(())
    }
    fn execute(&mut self, c: &Choice) -> Result<Value> {
        ensure!(trusted_exe(c.pid)?, "应用不匹配");
        c.verify()?;
        if c.action == Action::Inspect {
            let length = message(c.editor, WM_GETTEXTLENGTH, 0, 0)?;
            c.verify()?;
            return Ok(json!({"empty":length==0,"length":length}));
        }
        let before = read(c.editor)?;
        c.verify()?;
        if matches!(c.action, Action::Background | Action::Type) {
            ensure!(may_type(&before, &c.text), "只能向空白正文输入普通文本");
        }
        if c.action == Action::Background {
            let data: Vec<_> = c.text.encode_utf16().chain([0]).collect();
            ensure!(
                message(c.editor, WM_GETTEXTLENGTH, 0, 0)? == 0,
                "正文已变化"
            );
            c.verify()?;
            ensure!(
                message(c.editor, WM_SETTEXT, 0, data.as_ptr() as isize)? != 0,
                "后台写入待核实"
            );
            c.verify()?;
            ensure!(read(c.editor)? == c.text, "后台回读不符");
            return Ok(json!({"verified":true}));
        }
        let [l, t, r, b] = c.bounds;
        let pt = POINT {
            x: (l + r) / 2,
            y: (t + b) / 2,
        };
        // The user activates the target. Never steal focus or follow a popup.
        let start = Instant::now();
        while unsafe { GetForegroundWindow() } != handle(c.window) {
            running()?;
            ensure!(
                start.elapsed() < Duration::from_secs(15),
                "等待切换到目标超时"
            );
            thread::sleep(Duration::from_millis(30));
        }
        thread::sleep(Duration::from_millis(450));
        c.focused(pt)?;
        ensure!(released(), "请先松开鼠标和修饰键");
        watch()?;
        c.focused(pt)?;
        // Preflight every physical pixel before moving the cursor, then verify
        // each segment again while the button is held.
        if c.action == Action::Drag {
            for dx in 0..=72 {
                ensure!(
                    unsafe {
                        WindowFromPoint(POINT {
                            x: pt.x + dx,
                            y: pt.y,
                        })
                    } == handle(c.editor),
                    "拖动路径有遮挡"
                );
            }
            c.focused(pt)?;
        }
        ensure!(read(c.editor)? == before, "内容已变化");
        if c.action == Action::Select {
            self.issue(
                key(VK_CONTROL, 0, KEYBD_EVENT_FLAGS(0)),
                Some(key(VK_CONTROL, 0, KEYEVENTF_KEYUP)),
            )?;
            thread::sleep(Duration::from_millis(85));
            c.focused(pt)?;
            self.issue(
                key(VIRTUAL_KEY(65), 0, KEYBD_EVENT_FLAGS(0)),
                Some(key(VIRTUAL_KEY(65), 0, KEYEVENTF_KEYUP)),
            )?;
            self.release()?;
        } else {
            self.issue(move_to(pt)?, None)?;
            thread::sleep(Duration::from_millis(35));
            c.focused(pt)?;
            let mut actual = POINT::default();
            unsafe {
                GetCursorPos(&mut actual)?;
            }
            ensure!(
                (actual.x - pt.x).abs() <= 2 && (actual.y - pt.y).abs() <= 2,
                "鼠标已移开"
            );
            c.focused(actual)?;
            if c.action == Action::Scroll {
                self.issue(mouse(MOUSEEVENTF_WHEEL, 0, 0, (-120_i32) as u32), None)?;
            } else {
                self.issue(
                    mouse(MOUSEEVENTF_LEFTDOWN, 0, 0, 0),
                    Some(mouse(MOUSEEVENTF_LEFTUP, 0, 0, 0)),
                )?;
                if c.action == Action::Drag {
                    for i in 1..=24 {
                        let next = POINT {
                            x: pt.x + i * 3,
                            y: pt.y,
                        };
                        thread::sleep(Duration::from_millis(12));
                        c.focused(next)?;
                        self.issue(move_to(next)?, None)?;
                    }
                }
                self.release()?;
            }
        }
        if c.action == Action::Type {
            thread::sleep(Duration::from_millis(60));
            ensure!(
                message(c.editor, WM_GETTEXTLENGTH, 0, 0)? == 0,
                "正文已变化"
            );
            for unit in c.text.encode_utf16() {
                c.focused(pt)?;
                self.issue(
                    key(VIRTUAL_KEY(0), unit, KEYEVENTF_UNICODE),
                    Some(key(
                        VIRTUAL_KEY(0),
                        unit,
                        KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                    )),
                )?;
                self.release()?;
                thread::sleep(Duration::from_millis(18));
            }
        }
        thread::sleep(Duration::from_millis(100));
        c.focused(pt)?;
        let after = read(c.editor)?;
        ensure!(
            if c.action == Action::Type {
                after == c.text
            } else {
                after == before
            },
            "结果待核实"
        );
        Ok(json!({"verified":c.action==Action::Type,"unchanged":after==before}))
    }
}
impl Drop for Dispatch {
    fn drop(&mut self) {
        let _ = self.release();
    }
}
fn released() -> bool {
    [
        VK_CONTROL, VK_SHIFT, VK_MENU, VK_LWIN, VK_RWIN, VK_LBUTTON, VK_RBUTTON, VK_MBUTTON,
    ]
    .iter()
    .all(|v| unsafe { GetAsyncKeyState(i32::from(v.0)) } >= 0)
}
pub fn run() -> Result<()> {
    let mut line = String::new();
    io::stdin().read_line(&mut line)?;
    let choice: Choice = serde_json::from_str(&line)?;
    let start = Instant::now();
    MARK.store(0x50490000 | std::process::id() as usize, Ordering::Relaxed);
    thread::spawn(|| loop {
        if unsafe { GetAsyncKeyState(27) } < 0 {
            takeover();
            break;
        }
        thread::sleep(Duration::from_millis(10));
    });
    // Any second line or a closed pipe revokes this single-action permit.
    thread::spawn(|| {
        let _ = io::stdin().read_line(&mut String::new());
        stop();
    });
    let mut actor = Dispatch {
        held: Vec::new(),
        events: 0,
        last: None,
    };
    let result = actor.execute(&choice);
    actor.release()?;
    thread::sleep(Duration::from_millis(25));
    let mut receipt = result.unwrap_or_else(|e| json!({"error":e.to_string()}));
    receipt["events"] = json!(actor.events);
    receipt["takeover"] = json!(USER.load(Ordering::SeqCst));
    receipt["released"] = json!(released());
    receipt["lastUs"] = json!(actor.last.map(|t| t.duration_since(start).as_micros()));
    receipt["stopUs"] = json!(STOP.get().map(|t| t.duration_since(start).as_micros()));
    println!("{}", receipt);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_nonempty_destination() {
        assert!(!may_type("already edited", "abc"));
    }
    #[test]
    fn rejects_shortcuts_in_text() {
        assert!(!may_type("", "abc\r"));
    }
    #[test]
    fn accepts_plain_chinese() {
        assert!(may_type("", "测试 123"));
    }
    #[test]
    fn invalidates_geometry() {
        assert!(!same_bounds([1, 2, 3, 4], [1, 3, 3, 4]));
    }
}
