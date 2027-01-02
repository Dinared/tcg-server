use std::time::Duration;

#[cfg(any(target_os = "linux", target_os = "macos"))]
use std::io::{ErrorKind, Read, Write};
#[cfg(any(target_os = "linux", target_os = "macos"))]
use std::process::{Command, Stdio};
#[cfg(any(target_os = "linux", target_os = "macos"))]
use std::thread;
#[cfg(any(target_os = "linux", target_os = "macos"))]
use std::time::Instant;

const CLIPBOARD_TIMEOUT: Duration = Duration::from_millis(1500);
const MAX_CLIPBOARD_BYTES: usize = 4 * 1024 * 1024;
#[cfg(any(target_os = "linux", target_os = "macos"))]
const MAX_STDERR_BYTES: usize = 8192;

fn normalize_newlines(s: String) -> String {
    if s.contains("\r\n") {
        s.replace("\r\n", "\n")
    } else {
        s
    }
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
enum CmdError {
    NotFound,
    Failed(String),
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
struct ReadOutput {
    success: bool,
    stdout: Vec<u8>,
    stderr: Vec<u8>,
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn read_capped<R: Read>(mut reader: R, cap: usize) -> Vec<u8> {
    let mut out = Vec::new();
    let mut buf = [0u8; 8192];
    loop {
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                if out.len() < cap {
                    let take = n.min(cap - out.len());
                    out.extend_from_slice(&buf[..take]);
                }
            }
            Err(err) if err.kind() == ErrorKind::Interrupted => continue,
            Err(_) => break,
        }
    }
    out
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn run_write_cmd(
    program: &str,
    args: &[&str],
    data: &[u8],
    envs: &[(&str, &str)],
) -> Result<(), CmdError> {
    run_write_cmd_with_timeout(program, args, data, envs, CLIPBOARD_TIMEOUT)
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn run_write_cmd_with_timeout(
    program: &str,
    args: &[&str],
    data: &[u8],
    envs: &[(&str, &str)],
    timeout: Duration,
) -> Result<(), CmdError> {
    let mut cmd = Command::new(program);
    // Selection-holding daemons (wl-copy, xclip -in, xsel --input) fork and inherit stdio;
    // piping stdout/stderr would block waiting for the background holder to exit.
    cmd.args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    for (k, v) in envs {
        cmd.env(k, v);
    }
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) if err.kind() == ErrorKind::NotFound => return Err(CmdError::NotFound),
        Err(err) => return Err(CmdError::Failed(format!("{program}: {err}"))),
    };

    let writer = child.stdin.take().map(|mut stdin| {
        let payload = data.to_vec();
        thread::spawn(move || -> std::io::Result<()> {
            let res = stdin.write_all(&payload);
            drop(stdin);
            res
        })
    });

    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    // Detach writer thread so inherited stdin FDs in grandchild processes
                    // cannot block the timeout return.
                    return Err(CmdError::Failed(format!("{program} timed out")));
                }
                thread::sleep(Duration::from_millis(10));
            }
            Err(err) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(CmdError::Failed(format!("{program}: {err}")));
            }
        }
    };

    if !status.success() {
        return Err(CmdError::Failed(format!("{program} exited with {status}")));
    }
    let write_res = writer.and_then(|h| h.join().ok()).unwrap_or(Ok(()));
    if let Err(err) = write_res
        && err.kind() != ErrorKind::BrokenPipe
    {
        return Err(CmdError::Failed(format!("{program} stdin write: {err}")));
    }
    Ok(())
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn run_read_cmd(
    program: &str,
    args: &[&str],
    envs: &[(&str, &str)],
) -> Result<ReadOutput, CmdError> {
    run_read_cmd_with_timeout(program, args, envs, CLIPBOARD_TIMEOUT)
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn run_read_cmd_with_timeout(
    program: &str,
    args: &[&str],
    envs: &[(&str, &str)],
    timeout: Duration,
) -> Result<ReadOutput, CmdError> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for (k, v) in envs {
        cmd.env(k, v);
    }
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) if err.kind() == ErrorKind::NotFound => return Err(CmdError::NotFound),
        Err(err) => return Err(CmdError::Failed(format!("{program}: {err}"))),
    };

    let stdout_handle = child
        .stdout
        .take()
        .map(|s| thread::spawn(move || read_capped(s, MAX_CLIPBOARD_BYTES)));
    let stderr_handle = child
        .stderr
        .take()
        .map(|s| thread::spawn(move || read_capped(s, MAX_STDERR_BYTES)));

    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    // Detach reader threads so inherited stdout/stderr FDs in grandchild
                    // processes cannot defeat the timeout.
                    return Err(CmdError::Failed(format!("{program} timed out")));
                }
                thread::sleep(Duration::from_millis(10));
            }
            Err(err) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(CmdError::Failed(format!("{program}: {err}")));
            }
        }
    };

    let stdout = stdout_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();
    let stderr = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    Ok(ReadOutput {
        success: status.success(),
        stdout,
        stderr,
    })
}

#[cfg(target_os = "linux")]
fn is_empty_clipboard_stderr(stderr: &str) -> bool {
    let lower = stderr.to_ascii_lowercase();
    lower.contains("nothing is copied") || lower.contains("no selection") || lower.contains("empty")
}

#[cfg(target_os = "linux")]
fn is_no_suitable_type_stderr(stderr: &str) -> bool {
    let lower = stderr.to_ascii_lowercase();
    lower.contains("no suitable type")
        || lower.contains("target string not available")
        || lower.contains("cannot convert")
}

#[cfg(target_os = "linux")]
pub fn write_text(text: &str) -> Result<(), String> {
    let has_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty());
    let has_x11 = std::env::var_os("DISPLAY").is_some_and(|v| !v.is_empty());
    let mut last_err: Option<String> = None;

    if has_wayland {
        match run_write_cmd("wl-copy", &[], text.as_bytes(), &[]) {
            Ok(()) => return Ok(()),
            Err(CmdError::NotFound) => {}
            Err(CmdError::Failed(err)) => {
                last_err = Some(err);
                if !has_x11 {
                    return Err(last_err.unwrap());
                }
            }
        }
    }

    if has_x11 {
        for (bin, args) in [
            ("xclip", &["-selection", "clipboard", "-in"][..]),
            ("xsel", &["--clipboard", "--input"][..]),
        ] {
            match run_write_cmd(bin, args, text.as_bytes(), &[]) {
                Ok(()) => return Ok(()),
                Err(CmdError::NotFound) => {}
                Err(CmdError::Failed(err)) => last_err = Some(err),
            }
        }
    }

    Err(last_err.unwrap_or_else(|| {
        "No clipboard utility found (install wl-clipboard, xclip, or xsel)".to_owned()
    }))
}

#[cfg(target_os = "linux")]
pub fn read_text() -> Result<String, String> {
    let has_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty());
    let has_x11 = std::env::var_os("DISPLAY").is_some_and(|v| !v.is_empty());
    let mut last_err: Option<String> = None;

    if has_wayland {
        match run_read_cmd(
            "wl-paste",
            &["--no-newline", "--type", "text/plain;charset=utf-8"],
            &[],
        ) {
            Ok(out) if out.success => {
                return Ok(normalize_newlines(
                    String::from_utf8_lossy(&out.stdout).into_owned(),
                ));
            }
            Ok(out) => {
                let stderr = String::from_utf8_lossy(&out.stderr);
                if is_empty_clipboard_stderr(&stderr) {
                    return Ok(String::new());
                }
                if is_no_suitable_type_stderr(&stderr) {
                    match run_read_cmd("wl-paste", &["--no-newline", "--type", "text/plain"], &[]) {
                        Ok(fallback) if fallback.success => {
                            return Ok(normalize_newlines(
                                String::from_utf8_lossy(&fallback.stdout).into_owned(),
                            ));
                        }
                        Ok(fallback) => {
                            let fb_err = String::from_utf8_lossy(&fallback.stderr);
                            if is_empty_clipboard_stderr(&fb_err)
                                || is_no_suitable_type_stderr(&fb_err)
                            {
                                return Ok(String::new());
                            }
                            last_err = Some(format!("wl-paste: {}", fb_err.trim()));
                        }
                        Err(CmdError::NotFound) => {}
                        Err(CmdError::Failed(err)) => last_err = Some(err),
                    }
                } else {
                    last_err = Some(format!("wl-paste: {}", stderr.trim()));
                }
            }
            Err(CmdError::NotFound) => {}
            Err(CmdError::Failed(err)) => last_err = Some(err),
        }
    }

    if has_x11 {
        for (bin, args) in [
            ("xclip", &["-selection", "clipboard", "-out"][..]),
            ("xsel", &["--clipboard", "--output"][..]),
        ] {
            match run_read_cmd(bin, args, &[]) {
                Ok(out) if out.success => {
                    return Ok(normalize_newlines(
                        String::from_utf8_lossy(&out.stdout).into_owned(),
                    ));
                }
                Ok(out) => {
                    let stderr = String::from_utf8_lossy(&out.stderr);
                    if is_empty_clipboard_stderr(&stderr) || is_no_suitable_type_stderr(&stderr) {
                        return Ok(String::new());
                    }
                    last_err = Some(format!("{bin}: {}", stderr.trim()));
                }
                Err(CmdError::NotFound) => {}
                Err(CmdError::Failed(err)) => last_err = Some(err),
            }
        }
    }

    Err(last_err.unwrap_or_else(|| {
        "No clipboard utility found (install wl-clipboard, xclip, or xsel)".to_owned()
    }))
}

#[cfg(target_os = "macos")]
fn macos_lang_env() -> &'static [(&'static str, &'static str)] {
    if std::env::var_os("LANG").is_some_and(|v| !v.is_empty()) {
        &[]
    } else {
        &[("LANG", "en_US.UTF-8")]
    }
}

#[cfg(target_os = "macos")]
pub fn write_text(text: &str) -> Result<(), String> {
    run_write_cmd("pbcopy", &[], text.as_bytes(), macos_lang_env()).map_err(|err| match err {
        CmdError::NotFound => "pbcopy not found".to_owned(),
        CmdError::Failed(msg) => msg,
    })
}

#[cfg(target_os = "macos")]
pub fn read_text() -> Result<String, String> {
    let out = run_read_cmd("pbpaste", &[], macos_lang_env()).map_err(|err| match err {
        CmdError::NotFound => "pbpaste not found".to_owned(),
        CmdError::Failed(msg) => msg,
    })?;
    if !out.success {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(format!("pbpaste failed: {}", stderr.trim()));
    }
    Ok(normalize_newlines(
        String::from_utf8_lossy(&out.stdout).into_owned(),
    ))
}

#[cfg(target_os = "windows")]
mod win {
    use std::ffi::c_void;
    use std::ptr;
    use std::thread;
    use std::time::Duration;

    use super::{MAX_CLIPBOARD_BYTES, normalize_newlines};

    const CF_UNICODETEXT: u32 = 13;
    const GMEM_MOVEABLE: u32 = 0x0002;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn OpenClipboard(hwnd: *mut c_void) -> i32;
        fn CloseClipboard() -> i32;
        fn EmptyClipboard() -> i32;
        fn GetClipboardData(format: u32) -> *mut c_void;
        fn SetClipboardData(format: u32, mem: *mut c_void) -> *mut c_void;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GlobalAlloc(flags: u32, bytes: usize) -> *mut c_void;
        fn GlobalFree(mem: *mut c_void) -> *mut c_void;
        fn GlobalLock(mem: *mut c_void) -> *mut c_void;
        fn GlobalUnlock(mem: *mut c_void) -> i32;
    }

    struct ClipboardGuard;

    impl ClipboardGuard {
        fn open() -> Result<Self, String> {
            for attempt in 0..10 {
                if unsafe { OpenClipboard(ptr::null_mut()) } != 0 {
                    return Ok(Self);
                }
                if attempt < 9 {
                    thread::sleep(Duration::from_millis(5));
                }
            }
            Err("OpenClipboard failed".to_owned())
        }
    }

    impl Drop for ClipboardGuard {
        fn drop(&mut self) {
            unsafe {
                let _ = CloseClipboard();
            }
        }
    }

    pub fn write_text(text: &str) -> Result<(), String> {
        let _guard = ClipboardGuard::open()?;
        if unsafe { EmptyClipboard() } == 0 {
            return Err("EmptyClipboard failed".to_owned());
        }
        let mut utf16: Vec<u16> = text.encode_utf16().collect();
        utf16.push(0);
        let byte_len = utf16.len() * std::mem::size_of::<u16>();
        let hmem = unsafe { GlobalAlloc(GMEM_MOVEABLE, byte_len) };
        if hmem.is_null() {
            return Err("GlobalAlloc failed".to_owned());
        }
        let dst = unsafe { GlobalLock(hmem) } as *mut u16;
        if dst.is_null() {
            unsafe {
                let _ = GlobalFree(hmem);
            }
            return Err("GlobalLock failed".to_owned());
        }
        unsafe {
            ptr::copy_nonoverlapping(utf16.as_ptr(), dst, utf16.len());
            let _ = GlobalUnlock(hmem);
        }
        if unsafe { SetClipboardData(CF_UNICODETEXT, hmem) }.is_null() {
            unsafe {
                let _ = GlobalFree(hmem);
            }
            return Err("SetClipboardData failed".to_owned());
        }
        Ok(())
    }

    pub fn read_text() -> Result<String, String> {
        let _guard = ClipboardGuard::open()?;
        let hmem = unsafe { GetClipboardData(CF_UNICODETEXT) };
        if hmem.is_null() {
            return Ok(String::new());
        }
        let src = unsafe { GlobalLock(hmem) } as *const u16;
        if src.is_null() {
            return Err("GlobalLock failed".to_owned());
        }
        let max_units = MAX_CLIPBOARD_BYTES / 2;
        let mut len = 0usize;
        while len < max_units {
            if unsafe { *src.add(len) } == 0 {
                break;
            }
            len += 1;
        }
        let slice = unsafe { std::slice::from_raw_parts(src, len) };
        let text = String::from_utf16_lossy(slice);
        unsafe {
            let _ = GlobalUnlock(hmem);
        }
        Ok(normalize_newlines(text))
    }
}

#[cfg(target_os = "windows")]
pub fn write_text(text: &str) -> Result<(), String> {
    win::write_text(text)
}

#[cfg(target_os = "windows")]
pub fn read_text() -> Result<String, String> {
    win::read_text()
}

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
pub fn write_text(_text: &str) -> Result<(), String> {
    Err("Clipboard not supported on this platform".to_owned())
}

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
pub fn read_text() -> Result<String, String> {
    Err("Clipboard not supported on this platform".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_crlf_newlines() {
        assert_eq!(normalize_newlines("a\r\nb\r\nc".to_owned()), "a\nb\nc");
        assert_eq!(normalize_newlines("plain".to_owned()), "plain");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn classifies_linux_clipboard_stderr() {
        assert!(is_empty_clipboard_stderr("Nothing is copied\n"));
        assert!(is_empty_clipboard_stderr("xsel: no selection"));
        assert!(!is_empty_clipboard_stderr("permission denied"));

        assert!(is_no_suitable_type_stderr(
            "No suitable type of content copied\n"
        ));
        assert!(is_no_suitable_type_stderr(
            "Error: target STRING not available"
        ));
        assert!(is_no_suitable_type_stderr("cannot convert clipboard"));
        assert!(!is_no_suitable_type_stderr("Nothing is copied\n"));
    }

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[test]
    fn terminates_timed_out_subprocess() {
        let start = Instant::now();
        let res = run_read_cmd_with_timeout("sleep", &["5"], &[], Duration::from_millis(80));
        assert!(matches!(res, Err(CmdError::Failed(msg)) if msg.contains("timed out")));
        assert!(start.elapsed() < Duration::from_secs(2));
    }

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[test]
    fn timeout_does_not_block_on_inherited_pipes() {
        let start = Instant::now();
        let res = run_read_cmd_with_timeout(
            "sh",
            &["-c", "sleep 2; true"],
            &[],
            Duration::from_millis(80),
        );
        assert!(matches!(res, Err(CmdError::Failed(msg)) if msg.contains("timed out")));
        assert!(start.elapsed() < Duration::from_secs(1));
    }
}
