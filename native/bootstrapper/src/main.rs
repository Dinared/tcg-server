#![cfg_attr(all(not(debug_assertions), target_os = "windows"), windows_subsystem = "windows")]

#[path = "../../src/runtime_cache.rs"]
mod runtime_cache;

use std::env;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

use runtime_cache::{
    PackTrailer, ensure_runtime_extracted, extract_ustar_tar, read_trailer_from_file,
    runtime_cache_root, verify_payload_crc32,
};

fn extract_zstd_tar(file: &mut File, trailer: &PackTrailer, dest: &Path) -> io::Result<()> {
    verify_payload_crc32(file, trailer)?;
    file.seek(SeekFrom::Start(trailer.payload_offset))?;
    let limited = file.take(trailer.payload_len);
    let decoder = ruzstd::decoding::StreamingDecoder::new(limited)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, format!("zstd decode error: {e}")))?;
    extract_ustar_tar(decoder, dest)
}

fn prepend_path(dir: &Path) -> Option<std::ffi::OsString> {
    let mut parts = vec![dir.to_path_buf()];
    if let Some(existing) = env::var_os("PATH") {
        parts.extend(env::split_paths(&existing));
    }
    env::join_paths(parts).ok()
}

fn run() -> io::Result<i32> {
    let exe = env::current_exe()?;
    let mut file = File::open(&exe)?;
    let Some(trailer) = read_trailer_from_file(&mut file)? else {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "No TTPACK01 runtime trailer found. Pack this bootstrapper with native/package/build-windows.mjs.",
        ));
    };

    let cache_root = runtime_cache_root();
    let hash_hex = trailer.build_hash_hex();
    let extracted_dir: PathBuf = ensure_runtime_extracted(&cache_root, &hash_hex, |tmp| {
        extract_zstd_tar(&mut file, &trailer, tmp)
    })?;

    let desktop_name = if cfg!(windows) {
        "tabletop-desktop.exe"
    } else {
        "tabletop-desktop"
    };
    let desktop_bin = extracted_dir.join(desktop_name);
    if !desktop_bin.is_file() {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            format!("Extracted runtime missing {}", desktop_bin.display()),
        ));
    }

    let mut cmd = Command::new(&desktop_bin);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd.args(env::args_os().skip(1))
        .env("TABLETOP_PORTABLE_EXE", &exe)
        .env("TABLETOP_RUNTIME_DIR", &extracted_dir);
    if let Some(new_path) = prepend_path(&extracted_dir) {
        cmd.env("PATH", new_path);
    }

    let status = cmd.status()?;
    Ok(status.code().unwrap_or(1))
}

fn main() -> ExitCode {
    match run() {
        Ok(code) => ExitCode::from(code.clamp(0, 255) as u8),
        Err(err) => {
            eprintln!("[bootstrapper] {err}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::process::Stdio;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn decompresses_real_zstd_tar_with_trailer() {
        // Skip gracefully if system zstd CLI isn't installed.
        if Command::new("zstd").arg("--version").stdout(Stdio::null()).stderr(Stdio::null()).status().is_err() {
            return;
        }
        let mut tar_bytes = Vec::new();
        let mut h = [0u8; 512];
        let name = b"tabletop-desktop";
        h[..name.len()].copy_from_slice(name);
        h[100..108].copy_from_slice(b"0000755\0");
        h[108..116].copy_from_slice(b"0000000\0");
        h[116..124].copy_from_slice(b"0000000\0");
        let body = b"#!/bin/sh\necho ok\n";
        let size_s = format!("{:011o}\0", body.len());
        h[124..136].copy_from_slice(size_s.as_bytes());
        h[136..148].copy_from_slice(b"00000000000\0");
        h[148..156].copy_from_slice(b"        ");
        h[156] = b'0';
        h[257..263].copy_from_slice(b"ustar\0");
        h[263..265].copy_from_slice(b"00");
        let sum: u32 = h.iter().map(|&b| u32::from(b)).sum();
        h[148..156].copy_from_slice(format!("{sum:06o}\0 ").as_bytes());
        tar_bytes.extend_from_slice(&h);
        tar_bytes.extend_from_slice(body);
        let pad = (512 - (body.len() % 512)) % 512;
        tar_bytes.extend(std::iter::repeat_n(0u8, pad + 1024));

        let mut child = Command::new("zstd")
            .args(["-q", "-c", "-3"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(&tar_bytes).unwrap();
        let compressed = child.wait_with_output().unwrap();
        assert!(compressed.status.success());

        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let root = env::temp_dir().join(format!("tabletop-boot-test-{nanos}"));
        std::fs::create_dir_all(&root).unwrap();
        let pack_path = root.join("bundle.bin");
        let mut pack = vec![0u8; 8];
        let offset = pack.len() as u64;
        pack.extend_from_slice(&compressed.stdout);
        let trailer = PackTrailer {
            version: runtime_cache::TRAILER_VERSION,
            flags: 0,
            build_hash: [0x12; 16],
            payload_offset: offset,
            payload_len: compressed.stdout.len() as u64,
            payload_crc32: runtime_cache::crc32_ieee(&compressed.stdout),
        };
        pack.extend_from_slice(&trailer.encode());
        std::fs::write(&pack_path, &pack).unwrap();

        let mut f = File::open(&pack_path).unwrap();
        let read_t = read_trailer_from_file(&mut f).unwrap().unwrap();
        let dest = root.join("out");
        extract_zstd_tar(&mut f, &read_t, &dest).unwrap();
        assert_eq!(std::fs::read(dest.join("tabletop-desktop")).unwrap(), body);

        let _ = std::fs::remove_dir_all(&root);
    }
}
