use std::env;
use std::fs::{self, File};
use std::io::{self, ErrorKind, Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const TRAILER_MAGIC: [u8; 8] = *b"TTPACK01";
pub const TRAILER_LEN: usize = 64;
pub const TRAILER_VERSION: u32 = 1;
pub const READY_MARKER: &str = ".ready";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackTrailer {
    pub version: u32,
    pub flags: u32,
    pub build_hash: [u8; 16],
    pub payload_offset: u64,
    pub payload_len: u64,
    pub payload_crc32: u32,
}

impl PackTrailer {
    pub fn build_hash_hex(&self) -> String {
        let mut out = String::with_capacity(32);
        for b in &self.build_hash {
            use std::fmt::Write as _;
            let _ = write!(&mut out, "{b:02x}");
        }
        out
    }

    pub fn encode(&self) -> [u8; TRAILER_LEN] {
        encode_trailer(self)
    }
}

pub struct Crc32Hasher {
    state: u32,
}

impl Default for Crc32Hasher {
    fn default() -> Self {
        Self::new()
    }
}

impl Crc32Hasher {
    pub const fn new() -> Self {
        Self { state: !0u32 }
    }

    pub fn update(&mut self, bytes: &[u8]) {
        let mut crc = self.state;
        for &b in bytes {
            crc ^= u32::from(b);
            for _ in 0..8 {
                let mask = (crc & 1).wrapping_neg();
                crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
            }
        }
        self.state = crc;
    }

    pub const fn finalize(self) -> u32 {
        !self.state
    }
}

pub fn crc32_ieee(bytes: &[u8]) -> u32 {
    let mut h = Crc32Hasher::new();
    h.update(bytes);
    h.finalize()
}

pub fn encode_trailer(t: &PackTrailer) -> [u8; TRAILER_LEN] {
    let mut buf = [0u8; TRAILER_LEN];
    buf[0..8].copy_from_slice(&TRAILER_MAGIC);
    buf[8..12].copy_from_slice(&t.version.to_le_bytes());
    buf[12..16].copy_from_slice(&t.flags.to_le_bytes());
    buf[16..32].copy_from_slice(&t.build_hash);
    buf[32..40].copy_from_slice(&t.payload_offset.to_le_bytes());
    buf[40..48].copy_from_slice(&t.payload_len.to_le_bytes());
    buf[48..52].copy_from_slice(&t.payload_crc32.to_le_bytes());
    // Bytes 52..64 reserved (zero).
    buf
}

pub fn decode_trailer(buf: &[u8; TRAILER_LEN]) -> io::Result<PackTrailer> {
    if buf[0..8] != TRAILER_MAGIC {
        return Err(io::Error::new(
            ErrorKind::InvalidData,
            "Invalid TTPACK01 trailer magic",
        ));
    }
    let version = u32::from_le_bytes(buf[8..12].try_into().unwrap());
    if version != TRAILER_VERSION {
        return Err(io::Error::new(
            ErrorKind::InvalidData,
            format!("Unsupported TTPACK01 version {version}"),
        ));
    }
    let flags = u32::from_le_bytes(buf[12..16].try_into().unwrap());
    let mut build_hash = [0u8; 16];
    build_hash.copy_from_slice(&buf[16..32]);
    let payload_offset = u64::from_le_bytes(buf[32..40].try_into().unwrap());
    let payload_len = u64::from_le_bytes(buf[40..48].try_into().unwrap());
    let payload_crc32 = u32::from_le_bytes(buf[48..52].try_into().unwrap());
    Ok(PackTrailer {
        version,
        flags,
        build_hash,
        payload_offset,
        payload_len,
        payload_crc32,
    })
}

pub fn read_trailer_from_file(file: &mut File) -> io::Result<Option<PackTrailer>> {
    let file_len = file.metadata()?.len();
    if file_len < TRAILER_LEN as u64 {
        return Ok(None);
    }
    file.seek(SeekFrom::End(-(TRAILER_LEN as i64)))?;
    let mut buf = [0u8; TRAILER_LEN];
    file.read_exact(&mut buf)?;
    if buf[0..8] != TRAILER_MAGIC {
        return Ok(None);
    }
    let trailer = decode_trailer(&buf)?;
    let end = trailer
        .payload_offset
        .checked_add(trailer.payload_len)
        .and_then(|v| v.checked_add(TRAILER_LEN as u64))
        .ok_or_else(|| io::Error::new(ErrorKind::InvalidData, "TTPACK01 payload bounds overflow"))?;
    if end > file_len {
        return Err(io::Error::new(
            ErrorKind::InvalidData,
            "TTPACK01 payload exceeds executable size",
        ));
    }
    Ok(Some(trailer))
}

pub fn verify_payload_crc32(file: &mut File, trailer: &PackTrailer) -> io::Result<()> {
    file.seek(SeekFrom::Start(trailer.payload_offset))?;
    let mut remaining = trailer.payload_len;
    let mut buf = [0u8; 64 * 1024];
    let mut hasher = Crc32Hasher::new();
    while remaining > 0 {
        let want = (buf.len() as u64).min(remaining) as usize;
        let read = file.read(&mut buf[..want])?;
        if read == 0 {
            return Err(io::Error::new(
                ErrorKind::UnexpectedEof,
                "Truncated TTPACK01 payload while checking CRC32",
            ));
        }
        hasher.update(&buf[..read]);
        remaining -= read as u64;
    }
    let got = hasher.finalize();
    if got != trailer.payload_crc32 {
        return Err(io::Error::new(
            ErrorKind::InvalidData,
            format!(
                "TTPACK01 CRC32 mismatch: expected 0x{:08x}, got 0x{:08x}",
                trailer.payload_crc32, got
            ),
        ));
    }
    Ok(())
}

pub fn runtime_cache_root() -> PathBuf {
    if let Some(override_dir) = env::var_os("TABLETOP_RUNTIME_CACHE_DIR").filter(|v| !v.is_empty())
    {
        return PathBuf::from(override_dir);
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(local) = env::var_os("LOCALAPPDATA").or_else(|| env::var_os("APPDATA")) {
            return PathBuf::from(local).join("Tabletop").join("runtime");
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(home) = env::var_os("HOME") {
            return PathBuf::from(home)
                .join("Library")
                .join("Caches")
                .join("Tabletop")
                .join("runtime");
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(xdg) = env::var_os("XDG_CACHE_HOME").filter(|v| !v.is_empty()) {
            return PathBuf::from(xdg).join("tabletop").join("runtime");
        }
        if let Some(home) = env::var_os("HOME").filter(|v| !v.is_empty()) {
            return PathBuf::from(home)
                .join(".cache")
                .join("tabletop")
                .join("runtime");
        }
    }
    env::temp_dir().join("tabletop-runtime")
}

fn c_str_field(bytes: &[u8]) -> &[u8] {
    let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
    &bytes[..end]
}

fn parse_octal_u64(field: &[u8]) -> io::Result<u64> {
    let raw = c_str_field(field);
    let trimmed = raw
        .iter()
        .copied()
        .skip_while(|b| b.is_ascii_whitespace())
        .take_while(|b| !b.is_ascii_whitespace())
        .collect::<Vec<u8>>();
    if trimmed.is_empty() {
        return Ok(0);
    }
    let s = std::str::from_utf8(&trimmed)
        .map_err(|_| io::Error::new(ErrorKind::InvalidData, "Invalid UTF-8 in tar octal field"))?;
    u64::from_str_radix(s, 8)
        .map_err(|_| io::Error::new(ErrorKind::InvalidData, format!("Invalid tar octal: {s}")))
}

fn validate_safe_rel_path(raw: &str) -> io::Result<PathBuf> {
    if raw.is_empty() {
        return Err(io::Error::new(ErrorKind::InvalidData, "Empty tar entry path"));
    }
    if raw.contains('\0') {
        return Err(io::Error::new(ErrorKind::InvalidData, "NUL byte in tar entry path"));
    }
    if raw.starts_with('/') || raw.starts_with('\\') || raw.contains(':') {
        return Err(io::Error::new(
            ErrorKind::InvalidData,
            format!("Disallowed tar entry path: {raw}"),
        ));
    }
    let normalized = raw.replace('\\', "/");
    let mut out = PathBuf::new();
    for part in normalized.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return Err(io::Error::new(
                ErrorKind::InvalidData,
                format!("Parent traversal rejected in tar entry: {raw}"),
            ));
        }
        out.push(part);
    }
    // Double-check via std::path::Path components.
    for comp in out.components() {
        match comp {
            Component::Normal(_) => {}
            _ => {
                return Err(io::Error::new(
                    ErrorKind::InvalidData,
                    format!("Unsafe component in tar entry: {raw}"),
                ));
            }
        }
    }
    if out.as_os_str().is_empty() {
        return Ok(PathBuf::from("."));
    }
    Ok(out)
}

fn discard_bytes<R: Read>(reader: &mut R, mut count: u64) -> io::Result<()> {
    let mut buf = [0u8; 8192];
    while count > 0 {
        let want = (buf.len() as u64).min(count) as usize;
        let read = reader.read(&mut buf[..want])?;
        if read == 0 {
            return Err(io::Error::new(
                ErrorKind::UnexpectedEof,
                "Unexpected EOF skipping tar entry payload",
            ));
        }
        count -= read as u64;
    }
    Ok(())
}

/// Pure-Rust POSIX USTAR tar extractor rejecting absolute paths, `..`, drive prefixes, and links.
pub fn extract_ustar_tar<R: Read>(mut reader: R, dest: &Path) -> io::Result<()> {
    fs::create_dir_all(dest)?;
    let mut header = [0u8; 512];
    let mut gnu_long_name: Option<String> = None;

    loop {
        match reader.read_exact(&mut header) {
            Ok(()) => {}
            Err(e) if e.kind() == ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e),
        }
        if header.iter().all(|&b| b == 0) {
            break;
        }
        let size = parse_octal_u64(&header[124..136])?;
        let mode = parse_octal_u64(&header[100..108]).unwrap_or(0o644) as u32;
        let typeflag = header[156];
        let pad = (512 - (size % 512)) % 512;

        if typeflag == b'L' {
            let mut name_buf = vec![0u8; size as usize];
            reader.read_exact(&mut name_buf)?;
            discard_bytes(&mut reader, pad)?;
            let name = String::from_utf8(c_str_field(&name_buf).to_vec()).map_err(|_| {
                io::Error::new(ErrorKind::InvalidData, "Invalid UTF-8 in GNU longname")
            })?;
            gnu_long_name = Some(name);
            continue;
        }
        if typeflag == b'x' || typeflag == b'g' {
            // Skip PAX extended metadata headers safely.
            discard_bytes(&mut reader, size + pad)?;
            continue;
        }

        let rel_str = if let Some(long) = gnu_long_name.take() {
            long
        } else {
            let name = std::str::from_utf8(c_str_field(&header[0..100])).map_err(|_| {
                io::Error::new(ErrorKind::InvalidData, "Invalid UTF-8 in tar filename")
            })?;
            let prefix = if &header[257..263] == b"ustar\0" || &header[257..263] == b"ustar " {
                std::str::from_utf8(c_str_field(&header[345..500])).map_err(|_| {
                    io::Error::new(ErrorKind::InvalidData, "Invalid UTF-8 in tar prefix")
                })?
            } else {
                ""
            };
            if prefix.is_empty() {
                name.to_owned()
            } else {
                format!("{prefix}/{name}")
            }
        };

        let rel_path = validate_safe_rel_path(&rel_str)?;
        let target = dest.join(&rel_path);

        match typeflag {
            b'5' => {
                fs::create_dir_all(&target)?;
                discard_bytes(&mut reader, size + pad)?;
            }
            b'0' | 0 => {
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent)?;
                }
                let mut file = File::create(&target)?;
                let mut remaining = size;
                let mut buf = [0u8; 64 * 1024];
                while remaining > 0 {
                    let want = (buf.len() as u64).min(remaining) as usize;
                    let read = reader.read(&mut buf[..want])?;
                    if read == 0 {
                        return Err(io::Error::new(
                            ErrorKind::UnexpectedEof,
                            "Unexpected EOF inside tar file entry",
                        ));
                    }
                    file.write_all(&buf[..read])?;
                    remaining -= read as u64;
                }
                file.flush()?;
                drop(file);
                discard_bytes(&mut reader, pad)?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let perms = fs::Permissions::from_mode(if (mode & 0o111) != 0 {
                        mode & 0o755
                    } else {
                        mode & 0o644
                    });
                    let _ = fs::set_permissions(&target, perms);
                }
                #[cfg(not(unix))]
                {
                    let _ = mode;
                }
            }
            b'1' | b'2' => {
                return Err(io::Error::new(
                    ErrorKind::InvalidData,
                    format!("Links rejected in runtime tar archive: {rel_str}"),
                ));
            }
            other => {
                return Err(io::Error::new(
                    ErrorKind::InvalidData,
                    format!("Unsupported tar entry type {other:?}: {rel_str}"),
                ));
            }
        }
    }
    Ok(())
}

fn validate_build_hash(hash: &str) -> io::Result<()> {
    if hash.is_empty() || !hash.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            format!("Invalid build hash '{hash}'"),
        ));
    }
    Ok(())
}

fn prune_old_hashes(cache_root: &Path, keep_hash: &str) {
    let Ok(entries) = fs::read_dir(cache_root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str == keep_hash || name_str.contains(".tmp-") {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            let _ = fs::remove_dir_all(path);
        }
    }
}

/// Ensures `<cache_root>/<build_hash_hex>` exists with `.ready`, extracting atomically when cold
/// and pruning stale sibling build-hash directories.
pub fn ensure_runtime_extracted<F>(
    cache_root: &Path,
    build_hash_hex: &str,
    extract_fn: F,
) -> io::Result<PathBuf>
where
    F: FnOnce(&Path) -> io::Result<()>,
{
    validate_build_hash(build_hash_hex)?;
    fs::create_dir_all(cache_root)?;
    let final_dir = cache_root.join(build_hash_hex);
    if final_dir.join(READY_MARKER).is_file() {
        prune_old_hashes(cache_root, build_hash_hex);
        return Ok(final_dir);
    }

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let tmp_dir = cache_root.join(format!("{build_hash_hex}.tmp-{}-{nanos}", std::process::id()));
    if tmp_dir.exists() {
        let _ = fs::remove_dir_all(&tmp_dir);
    }
    fs::create_dir_all(&tmp_dir)?;

    if let Err(err) = extract_fn(&tmp_dir) {
        let _ = fs::remove_dir_all(&tmp_dir);
        return Err(err);
    }
    if let Err(err) = fs::write(tmp_dir.join(READY_MARKER), build_hash_hex.as_bytes()) {
        let _ = fs::remove_dir_all(&tmp_dir);
        return Err(err);
    }

    if let Err(rename_err) = fs::rename(&tmp_dir, &final_dir) {
        let _ = fs::remove_dir_all(&tmp_dir);
        if final_dir.join(READY_MARKER).is_file() {
            prune_old_hashes(cache_root, build_hash_hex);
            return Ok(final_dir);
        }
        return Err(rename_err);
    }

    prune_old_hashes(cache_root, build_hash_hex);
    Ok(final_dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn temp_root(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = env::temp_dir().join(format!("tabletop-runtime-cache-{label}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn push_tar_header(out: &mut Vec<u8>, name: &str, typeflag: u8, mode: u32, size: u64) {
        let mut h = [0u8; 512];
        let nb = name.as_bytes();
        h[..nb.len()].copy_from_slice(nb);
        let mode_s = format!("{mode:07o}\0");
        h[100..108].copy_from_slice(mode_s.as_bytes());
        h[108..116].copy_from_slice(b"0000000\0");
        h[116..124].copy_from_slice(b"0000000\0");
        let size_s = format!("{size:011o}\0");
        h[124..136].copy_from_slice(size_s.as_bytes());
        h[136..148].copy_from_slice(b"00000000000\0");
        h[148..156].copy_from_slice(b"        ");
        h[156] = typeflag;
        h[257..263].copy_from_slice(b"ustar\0");
        h[263..265].copy_from_slice(b"00");
        let sum: u32 = h.iter().map(|&b| u32::from(b)).sum();
        let sum_s = format!("{sum:06o}\0 ");
        h[148..156].copy_from_slice(sum_s.as_bytes());
        out.extend_from_slice(&h);
    }

    fn make_tar_file(name: &str, typeflag: u8, mode: u32, body: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        push_tar_header(&mut out, name, typeflag, mode, body.len() as u64);
        out.extend_from_slice(body);
        let pad = (512 - (body.len() % 512)) % 512;
        out.extend(std::iter::repeat_n(0u8, pad));
        out.extend(std::iter::repeat_n(0u8, 1024));
        out
    }

    #[test]
    fn trailer_round_trips_and_detects_crc_corruption() {
        let root = temp_root("trailer");
        let path = root.join("pack.bin");
        let payload = b"hello payload bytes";
        let trailer = PackTrailer {
            version: TRAILER_VERSION,
            flags: 3,
            build_hash: [0xab; 16],
            payload_offset: 12,
            payload_len: payload.len() as u64,
            payload_crc32: crc32_ieee(payload),
        };
        let mut data = vec![0x90u8; 12];
        data.extend_from_slice(payload);
        data.extend_from_slice(&trailer.encode());
        fs::write(&path, &data).unwrap();

        let mut f = File::open(&path).unwrap();
        let read = read_trailer_from_file(&mut f).unwrap().unwrap();
        assert_eq!(read, trailer);
        assert_eq!(read.build_hash_hex(), "ab".repeat(16));
        verify_payload_crc32(&mut f, &read).unwrap();

        // Corrupt a payload byte.
        data[15] ^= 0xff;
        fs::write(&path, &data).unwrap();
        let mut f2 = File::open(&path).unwrap();
        let read2 = read_trailer_from_file(&mut f2).unwrap().unwrap();
        assert!(verify_payload_crc32(&mut f2, &read2).is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn ustar_extractor_extracts_files_and_rejects_traversal_and_links() {
        let root = temp_root("tar");
        let good = make_tar_file("bin/hello.txt", b'0', 0o755, b"hi tabletop");
        let dest = root.join("ok");
        extract_ustar_tar(Cursor::new(good), &dest).unwrap();
        assert_eq!(fs::read_to_string(dest.join("bin/hello.txt")).unwrap(), "hi tabletop");

        for (bad_name, kind) in [
            ("../escape.txt", b'0'),
            ("/etc/passwd", b'0'),
            ("C:\\evil.exe", b'0'),
            ("link", b'2'),
        ] {
            let bad = make_tar_file(bad_name, kind, 0o644, b"x");
            assert!(
                extract_ustar_tar(Cursor::new(bad), &root.join("bad")).is_err(),
                "expected rejection for {bad_name} (kind {kind})"
            );
        }

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn ensure_runtime_extracted_handles_cold_warm_and_pruning() {
        let root = temp_root("atomic");
        let old_dir = root.join("deadbeef");
        fs::create_dir_all(&old_dir).unwrap();
        fs::write(old_dir.join(READY_MARKER), "deadbeef").unwrap();

        let mut calls = 0usize;
        let first = ensure_runtime_extracted(&root, "0123abcd", |tmp| {
            calls += 1;
            fs::write(tmp.join("payload.bin"), b"ok").unwrap();
            Ok(())
        })
        .unwrap();
        assert_eq!(calls, 1);
        assert!(first.join(READY_MARKER).is_file());
        assert!(!old_dir.exists(), "old hash directory must be pruned");

        // Warm call skips extract_fn.
        let second = ensure_runtime_extracted(&root, "0123abcd", |_| {
            calls += 1;
            Ok(())
        })
        .unwrap();
        assert_eq!(calls, 1);
        assert_eq!(first, second);

        let _ = fs::remove_dir_all(&root);
    }
}
