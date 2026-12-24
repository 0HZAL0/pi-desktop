mod control;
use anyhow::{ensure, Result};
use freefall_win_sys::{
    capture::WinCapturer, dpi::ensure_per_monitor_dpi_aware, input_bg::WinBackgroundActuator,
    session::is_session_locked,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::{self, BufRead, Write},
    thread,
    time::{Duration, Instant},
};
use windows::Win32::{
    Foundation::{CloseHandle, BOOL, FILETIME, HWND, LPARAM, WPARAM},
    System::Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION},
    UI::{
        Input::KeyboardAndMouse::{GetAsyncKeyState, IsWindowEnabled},
        WindowsAndMessaging::*,
    },
};

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
struct Identity {
    pid: u32,
    created: u64,
    window: isize,
    editor: isize,
}
fn permits(old: Identity, new: Identity, fresh: bool, stopped: bool) -> bool {
    old == new && fresh && !stopped
}
fn handle(raw: isize) -> HWND {
    HWND(raw as *mut _)
}
fn pid_of(h: HWND) -> u32 {
    let mut pid = 0;
    unsafe {
        GetWindowThreadProcessId(h, Some(&mut pid));
    }
    pid
}
fn class(h: HWND) -> String {
    let mut data = [0u16; 128];
    let n = unsafe { GetClassNameW(h, &mut data) };
    String::from_utf16_lossy(&data[..n as usize])
}
struct Search {
    pid: u32,
    hits: Vec<isize>,
}
// Enumeration is synchronous. The pointer refers to the stack-local Search.
unsafe extern "system" fn collect(h: HWND, arg: LPARAM) -> BOOL {
    let s = unsafe { &mut *(arg.0 as *mut Search) };
    if pid_of(h) == s.pid && unsafe { IsWindowVisible(h) }.as_bool() {
        s.hits.push(h.0 as isize);
    }
    BOOL(1)
}
fn identity(pid: u32, wordpad: bool) -> Result<Identity> {
    ensure!(pid > 0 && !is_session_locked(), "locked");
    let mut t = FILETIME::default();
    let mut search = Search { pid, hits: vec![] };
    let arg = LPARAM(&mut search as *mut Search as isize);
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)?;
        let status = GetProcessTimes(
            process,
            &mut t,
            &mut FILETIME::default(),
            &mut FILETIME::default(),
            &mut FILETIME::default(),
        );
        CloseHandle(process)?;
        status?;
        EnumWindows(Some(collect), arg)?;
    }
    ensure!(search.hits.len() == 1, "ambiguous window");
    let window = search.hits[0];
    let h = handle(window);
    ensure!(
        unsafe { IsWindowEnabled(h) }.as_bool()
            && unsafe { GetLastActivePopup(h) } == h
            && !unsafe { IsIconic(h) }.as_bool(),
        "popup or hidden"
    );
    let editor = if wordpad {
        ensure!(class(h) == "WordPadClass", "not wordpad");
        let doc = unsafe { FindWindowExW(h, None, windows::core::w!("RICHEDIT50W"), None)? };
        ensure!(
            pid_of(doc) == pid
                && unsafe { IsWindowVisible(doc) }.as_bool()
                && unsafe { GetDlgCtrlID(doc) } == 59648,
            "ambiguous document"
        );
        doc.0 as isize
    } else {
        0
    };
    Ok(Identity {
        pid,
        created: (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime),
        window,
        editor,
    })
}
fn message(h: isize, msg: u32, w: usize, l: isize) -> Result<usize> {
    let mut result = 0;
    let ok = unsafe {
        SendMessageTimeoutW(
            handle(h),
            msg,
            WPARAM(w),
            LPARAM(l),
            SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT,
            1500,
            Some(&mut result),
        )
    };
    ensure!(ok.0 != 0, "window unavailable");
    Ok(result)
}
fn read(doc: isize) -> Result<String> {
    let mut buf = [0u16; 1025];
    let n = message(doc, WM_GETTEXT, buf.len(), buf.as_mut_ptr() as isize)?;
    ensure!(n < 1024, "unexpected length");
    Ok(String::from_utf16(&buf[..n])?
        .trim_end_matches(['\r', '\n'])
        .to_owned())
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase", deny_unknown_fields)]
enum Request {
    Bind { pid: u32, wordpad: bool },
    Observe,
    Check,
    Fill { text: String, revision: u64 },
}
struct Actor {
    target: Option<Identity>,
    ui: WinBackgroundActuator,
    capture: WinCapturer,
    revision: u64,
    spent: bool,
}
impl Actor {
    fn validate(&self) -> Result<Identity> {
        let original = self.target.ok_or_else(|| anyhow::anyhow!("no binding"))?;
        let actual = identity(original.pid, original.editor != 0)?;
        ensure!(
            permits(original, actual, true, is_session_locked()),
            "target changed"
        );
        Ok(actual)
    }
    fn run(&mut self, r: Request) -> Result<Value> {
        if let Request::Bind { pid, wordpad } = r {
            ensure!(self.target.is_none(), "cannot rebind");
            let id = identity(pid, wordpad)?;
            self.target = Some(id);
            self.ui.set_preferred_hwnd(id.window);
            return Ok(json!({"hwnd":id.window}));
        }
        let target = self.validate()?;
        if matches!(r, Request::Check) {
            return Ok(json!({"hwnd":target.window}));
        }
        if let Request::Fill { text, revision } = r {
            ensure!(
                target.editor != 0
                    && !self.spent
                    && !text.is_empty()
                    && text.len() <= 256
                    && !text.chars().any(char::is_control),
                "forbidden"
            );
            ensure!(read(target.editor)?.is_empty(), "document changed");
            ensure!(
                permits(
                    target,
                    self.validate()?,
                    revision > 0 && revision == self.revision,
                    is_session_locked()
                ),
                "stale"
            );
            self.spent = true;
            let data: Vec<u16> = text.encode_utf16().chain([0]).collect();
            // Only the bound blank RichEdit control. No focus change or keyboard fallback.
            ensure!(
                message(target.editor, WM_SETTEXT, 0, data.as_ptr() as isize)? != 0,
                "pending verification"
            );
            self.validate()?;
            ensure!(read(target.editor)? == text, "pending verification");
        }
        let frame = self.capture.capture_hwnd_raw(target.window)?;
        self.validate()?;
        let ax = self.ui.query_cached(
            Some(if target.editor != 0 {
                "wordpad.exe"
            } else {
                "excel.exe"
            }),
            0,
            true,
        )?;
        ensure!(
            ax.root_hwnd == Some(target.window as u64),
            "unexpected root"
        );
        self.validate()?;
        self.revision += 1;
        let value = if target.editor != 0 {
            Some(read(target.editor)?)
        } else {
            None
        };
        Ok(
            json!({"revision":self.revision,"hwnd":target.window,"width":frame.width,"height":frame.height,
 "elements":ax.elements.len(),"state":ax.state_id,"text":value}),
        )
    }
}
fn main() -> Result<()> {
    ensure!(ensure_per_monitor_dpi_aware(), "DPI");
    match std::env::args().nth(1).as_deref() {
        Some("--windows") => return control::windows(),
        Some("--control") => return control::run(),
        _ => {}
    }
    // Stop even when the COM thread or Pi is waiting. No keystroke data leaves this process.
    thread::spawn(|| {
        let mut down = false;
        let mut last: Option<Instant> = None;
        loop {
            let pressed = unsafe { GetAsyncKeyState(27) } < 0;
            if pressed && !down {
                if last.is_some_and(|t| t.elapsed() < Duration::from_secs(1)) {
                    std::process::exit(42)
                }
                last = Some(Instant::now());
            }
            down = pressed;
            thread::sleep(Duration::from_millis(12));
        }
    });
    let mut actor = Actor {
        target: None,
        ui: WinBackgroundActuator::new(),
        capture: WinCapturer::new(80),
        revision: 0,
        spent: false,
    };
    for line in io::stdin().lock().lines() {
        let req = serde_json::from_str(&line?)?;
        let result = match actor.run(req) {
            Ok(v) => v,
            Err(e) => json!({"error":e.to_string()}),
        };
        writeln!(io::stdout(), "{}", result)?;
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    const OWN: Identity = Identity {
        pid: 5,
        created: 21,
        window: 39,
        editor: 7,
    };
    #[test]
    fn accepts_current() {
        assert!(permits(OWN, OWN, true, false))
    }
    #[test]
    fn rejects_pid_reuse() {
        assert!(!permits(OWN, Identity { created: 22, ..OWN }, true, false))
    }
    #[test]
    fn rejects_other_window() {
        assert!(!permits(OWN, Identity { window: 88, ..OWN }, true, false))
    }
    #[test]
    fn rejects_replaced_control() {
        assert!(!permits(OWN, Identity { editor: 100, ..OWN }, true, false))
    }
    #[test]
    fn rejects_stale() {
        assert!(!permits(OWN, OWN, false, false))
    }
    #[test]
    fn rejects_stopped() {
        assert!(!permits(OWN, OWN, true, true))
    }
}
