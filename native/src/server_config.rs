use std::env;
use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};

use crate::connection::Destination;

pub fn parse_server_txt(contents: &str) -> Result<Option<Destination>> {
    let body = contents.strip_prefix('\u{feff}').unwrap_or(contents);
    for line in body.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let destination = Destination::parse(trimmed)
            .with_context(|| format!("Invalid URL in server.txt: {trimmed}"))?;
        return Ok(Some(destination));
    }
    Ok(None)
}

fn macos_app_bundle_parent(exe: &Path) -> Option<&Path> {
    let macos_dir = exe.parent()?;
    if macos_dir.file_name()?.to_str()? != "MacOS" {
        return None;
    }
    let contents_dir = macos_dir.parent()?;
    if contents_dir.file_name()?.to_str()? != "Contents" {
        return None;
    }
    let bundle_dir = contents_dir.parent()?;
    if bundle_dir.extension()?.to_str()? != "app" {
        return None;
    }
    bundle_dir.parent()
}

pub fn find_server_txt_for(
    appimage: Option<&Path>,
    owd: Option<&Path>,
    current_exe: Option<&Path>,
    cwd: Option<&Path>,
    is_windows: bool,
) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    let push_dir = |out: &mut Vec<PathBuf>, dir: Option<&Path>| {
        if let Some(dir) = dir.filter(|d| !d.as_os_str().is_empty()) {
            out.push(dir.join("server.txt"));
        }
    };

    if let Some(appimage_path) = appimage.filter(|p| !p.as_os_str().is_empty()) {
        push_dir(&mut candidates, appimage_path.parent());
        push_dir(&mut candidates, owd);
        push_dir(&mut candidates, cwd);
    } else if is_windows {
        push_dir(&mut candidates, current_exe.and_then(Path::parent));
        push_dir(&mut candidates, cwd);
    } else {
        push_dir(
            &mut candidates,
            current_exe.and_then(macos_app_bundle_parent),
        );
        push_dir(&mut candidates, cwd);
        push_dir(&mut candidates, current_exe.and_then(Path::parent));
    }

    candidates.into_iter().find(|path| path.is_file())
}

pub fn find_server_txt(
    appimage: Option<&Path>,
    owd: Option<&Path>,
    current_exe: Option<&Path>,
    cwd: Option<&Path>,
) -> Option<PathBuf> {
    find_server_txt_for(appimage, owd, current_exe, cwd, cfg!(windows))
}

pub fn discover_server_txt() -> Result<Option<(PathBuf, Destination)>> {
    let appimage = env::var_os("APPIMAGE").map(PathBuf::from);
    let owd = env::var_os("OWD").map(PathBuf::from);
    let exe = env::var_os("TABLETOP_PORTABLE_EXE")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| env::current_exe().ok());
    let cwd = env::current_dir().ok();
    let Some(path) = find_server_txt(
        appimage.as_deref(),
        owd.as_deref(),
        exe.as_deref(),
        cwd.as_deref(),
    ) else {
        return Ok(None);
    };
    let contents = fs::read_to_string(&path)
        .with_context(|| format!("Could not read {}", path.display()))?;
    Ok(parse_server_txt(&contents)?.map(|dest| (path, dest)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = env::temp_dir().join(format!("tabletop-server-txt-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parses_bom_comments_blank_lines_and_urls() {
        assert!(parse_server_txt("\u{feff}\n  # comment\n   \n").unwrap().is_none());

        let origin = parse_server_txt("\u{feff}# server\n\n  https://table.example.com  \nhttp://ignored.example\n")
            .unwrap()
            .unwrap();
        assert_eq!(origin.base.as_str(), "https://table.example.com/");
        assert_eq!(origin.room, None);

        let invite = parse_server_txt("  http://127.0.0.1:3000/t/abc_123  ")
            .unwrap()
            .unwrap();
        assert_eq!(invite.base.as_str(), "http://127.0.0.1:3000/");
        assert_eq!(invite.room.as_deref(), Some("abc_123"));
    }

    #[test]
    fn rejects_disallowed_schemes_and_invalid_entries() {
        for bad in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "ftp://table.example.com/",
            "http://user:pass@table.example.com/",
            "not a url",
            "https://table.example.com/t/bad/path",
        ] {
            assert!(parse_server_txt(bad).is_err(), "expected error for {bad}");
        }
    }

    #[test]
    fn follows_platform_search_order() {
        let root = temp_dir("order");
        let appimage_dir = root.join("appimage");
        let owd_dir = root.join("owd");
        let exe_dir = root.join("exe");
        let cwd_dir = root.join("cwd");
        for d in [&appimage_dir, &owd_dir, &exe_dir, &cwd_dir] {
            fs::create_dir_all(d).unwrap();
            fs::write(d.join("server.txt"), "http://127.0.0.1:3000\n").unwrap();
        }
        let appimage = appimage_dir.join("Tabletop.AppImage");
        let exe = exe_dir.join("tabletop");

        // AppImage prefers dirname($APPIMAGE), then $OWD, then cwd.
        assert_eq!(
            find_server_txt_for(Some(&appimage), Some(&owd_dir), Some(&exe), Some(&cwd_dir), false),
            Some(appimage_dir.join("server.txt"))
        );
        fs::remove_file(appimage_dir.join("server.txt")).unwrap();
        assert_eq!(
            find_server_txt_for(Some(&appimage), Some(&owd_dir), Some(&exe), Some(&cwd_dir), false),
            Some(owd_dir.join("server.txt"))
        );

        // Windows prefers executable directory before cwd.
        assert_eq!(
            find_server_txt_for(None, None, Some(&exe), Some(&cwd_dir), true),
            Some(exe_dir.join("server.txt"))
        );
        // Unpacked/dev Unix prefers cwd before executable directory.
        assert_eq!(
            find_server_txt_for(None, None, Some(&exe), Some(&cwd_dir), false),
            Some(cwd_dir.join("server.txt"))
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn prefers_portable_exe_directory_on_windows() {
        let root = temp_dir("portable");
        let portable_dir = root.join("portable");
        let cwd_dir = root.join("cwd");
        fs::create_dir_all(&portable_dir).unwrap();
        fs::create_dir_all(&cwd_dir).unwrap();
        fs::write(portable_dir.join("server.txt"), "https://portable.example.com\n").unwrap();
        fs::write(cwd_dir.join("server.txt"), "https://cwd.example.com\n").unwrap();
        let portable_exe = portable_dir.join("tabletop.exe");
        assert_eq!(
            find_server_txt_for(None, None, Some(&portable_exe), Some(&cwd_dir), true),
            Some(portable_dir.join("server.txt"))
        );
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn prefers_macos_app_bundle_parent_before_cwd() {
        let root = temp_dir("macos_app");
        let apps_dir = root.join("apps");
        let macos_bin = apps_dir.join("Tabletop.app/Contents/MacOS/Tabletop");
        let cwd_dir = root.join("cwd");
        fs::create_dir_all(macos_bin.parent().unwrap()).unwrap();
        fs::create_dir_all(&cwd_dir).unwrap();
        fs::write(apps_dir.join("server.txt"), "https://bundle.example.com\n").unwrap();
        fs::write(cwd_dir.join("server.txt"), "https://cwd.example.com\n").unwrap();
        assert_eq!(
            find_server_txt_for(None, None, Some(&macos_bin), Some(&cwd_dir), false),
            Some(apps_dir.join("server.txt"))
        );
        let _ = fs::remove_dir_all(&root);
    }
}
