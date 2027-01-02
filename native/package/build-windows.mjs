#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')

const TRAILER_MAGIC = Buffer.from('TTPACK01', 'ascii')
const TRAILER_LEN = 64
const TRAILER_VERSION = 1

function parseArgs(argv) {
  const nativeRelease = path.join(repoRoot, 'native/desktop/target/release')
  const tripleRelease = path.join(repoRoot, 'native/desktop/target/x86_64-pc-windows-msvc/release')
  const defaultDesktopDir = fs.existsSync(path.join(nativeRelease, 'tabletop-desktop.exe'))
    ? nativeRelease
    : tripleRelease
  const nativeBoot = path.join(repoRoot, 'native/bootstrapper/target/release/tabletop-bootstrapper.exe')
  const opts = {
    desktopDir: defaultDesktopDir,
    sidecar: path.join(repoRoot, 'native/target/sidecar/tabletop-server.exe'),
    bootstrapper: nativeBoot,
    out: path.join(repoRoot, 'native/target/package/tabletop.exe'),
    zstdLevel: '19',
    stageDir: null,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--desktop-dir') opts.desktopDir = path.resolve(argv[++i])
    else if (a === '--sidecar') opts.sidecar = path.resolve(argv[++i])
    else if (a === '--bootstrapper') opts.bootstrapper = path.resolve(argv[++i])
    else if (a === '--out') opts.out = path.resolve(argv[++i])
    else if (a === '--zstd-level') opts.zstdLevel = argv[++i]
    else if (a === '--stage-dir') opts.stageDir = path.resolve(argv[++i])
    else throw new Error(`Unknown option: ${a}`)
  }
  return opts
}

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return (~c) >>> 0
}

function octalField(value, width) {
  const s = value.toString(8).padStart(width - 1, '0')
  return Buffer.from(`${s}\0`, 'ascii')
}

function makeTarHeader(relName, mode, size, typeflag) {
  const header = Buffer.alloc(512, 0)
  let name = relName.replaceAll('\\', '/')
  let prefix = ''
  if (Buffer.byteLength(name, 'utf8') > 100) {
    const idx = name.lastIndexOf('/')
    if (idx < 0) throw new Error(`Tar entry name too long for USTAR: ${name}`)
    prefix = name.slice(0, idx)
    name = name.slice(idx + 1)
    if (Buffer.byteLength(name, 'utf8') > 100 || Buffer.byteLength(prefix, 'utf8') > 155) {
      throw new Error(`Tar entry exceeds USTAR prefix+name limits: ${relName}`)
    }
  }
  header.write(name, 0, 'utf8')
  octalField(mode, 8).copy(header, 100)
  octalField(0, 8).copy(header, 108)
  octalField(0, 8).copy(header, 116)
  octalField(size, 12).copy(header, 124)
  octalField(0, 12).copy(header, 136)
  header.fill(0x20, 148, 156)
  header[156] = typeflag.charCodeAt(0)
  header.write('ustar\0', 257, 'ascii')
  header.write('00', 263, 'ascii')
  if (prefix) header.write(prefix, 345, 'utf8')
  let sum = 0
  for (let i = 0; i < 512; i++) sum += header[i]
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii')
  return header
}

function writeUstarTar(srcDir, outPath) {
  const fd = fs.openSync(outPath, 'w')
  try {
    const walk = dir => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const full = path.join(dir, entry.name)
        const rel = path.relative(srcDir, full).replaceAll('\\', '/')
        if (entry.isDirectory()) {
          fs.writeSync(fd, makeTarHeader(`${rel}/`, 0o755, 0, '5'))
          walk(full)
        } else if (entry.isFile()) {
          const stat = fs.statSync(full)
          const mode = (stat.mode & 0o111) !== 0 ? 0o755 : 0o644
          fs.writeSync(fd, makeTarHeader(rel, mode, stat.size, '0'))
          const data = fs.readFileSync(full)
          fs.writeSync(fd, data)
          const pad = (512 - (stat.size % 512)) % 512
          if (pad > 0) fs.writeSync(fd, Buffer.alloc(pad, 0))
        }
      }
    }
    walk(srcDir)
    fs.writeSync(fd, Buffer.alloc(1024, 0))
  } finally {
    fs.closeSync(fd)
  }
}

function signIfConfigured(filePath) {
  const cmd = process.env.SIGNTOOL_CMD?.trim()
  if (!cmd) return
  const parts = cmd.split(/\s+/).concat(filePath)
  console.log(`[windows] Signing ${filePath}`)
  execFileSync(parts[0], parts.slice(1), { stdio: 'inherit' })
}

function encodeTrailer({ version, flags, buildHash, payloadOffset, payloadLen, payloadCrc32 }) {
  const buf = Buffer.alloc(TRAILER_LEN, 0)
  TRAILER_MAGIC.copy(buf, 0)
  buf.writeUInt32LE(version, 8)
  buf.writeUInt32LE(flags, 12)
  buildHash.copy(buf, 16)
  buf.writeBigUInt64LE(BigInt(payloadOffset), 32)
  buf.writeBigUInt64LE(BigInt(payloadLen), 40)
  buf.writeUInt32LE(payloadCrc32 >>> 0, 48)
  return buf
}

const keepLocales = new Set(
  (process.env.LOCALES || 'en-US')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => (s.endsWith('.pak') ? s : `${s}.pak`)),
)

const opts = parseArgs(process.argv.slice(2))
if (!fs.existsSync(opts.bootstrapper)) {
  console.error(`Missing bootstrapper binary: ${opts.bootstrapper}`)
  process.exit(1)
}

const tempStage = opts.stageDir ? null : fs.mkdtempSync(path.join(path.dirname(opts.out), '.win-stage-'))
fs.mkdirSync(path.dirname(opts.out), { recursive: true })
const stage = opts.stageDir || tempStage

try {
  if (!opts.stageDir) {
    if (!fs.existsSync(opts.desktopDir)) {
      console.error(`Missing desktop directory: ${opts.desktopDir}`)
      process.exit(1)
    }
    for (const entry of fs.readdirSync(opts.desktopDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue
      const n = entry.name
      if (
        n === 'tabletop-desktop.exe' ||
        n === 'tabletop-desktop' ||
        n.endsWith('.dll') ||
        n.endsWith('.pak') ||
        n.endsWith('.bin') ||
        n.endsWith('.dat') ||
        n.endsWith('.json') ||
        n.endsWith('.manifest')
      ) {
        const dst = path.join(stage, n)
        fs.copyFileSync(path.join(opts.desktopDir, n), dst)
        if (n.endsWith('.exe') || n.endsWith('.dll')) signIfConfigured(dst)
      }
    }
    if (fs.existsSync(opts.sidecar)) {
      const sideDst = path.join(stage, path.basename(opts.sidecar))
      fs.copyFileSync(opts.sidecar, sideDst)
      signIfConfigured(sideDst)
    }
    const srcLocales = path.join(opts.desktopDir, 'locales')
    if (fs.existsSync(srcLocales)) {
      const dstLocales = path.join(stage, 'locales')
      fs.mkdirSync(dstLocales, { recursive: true })
      for (const file of fs.readdirSync(srcLocales)) {
        if (keepLocales.has(file)) fs.copyFileSync(path.join(srcLocales, file), path.join(dstLocales, file))
      }
    }
  }

  const tarPath = `${opts.out}.payload.tar`
  const zstPath = `${tarPath}.zst`
  writeUstarTar(stage, tarPath)

  const zstdRes = spawnSync('zstd', ['-f', '-q', `-${opts.zstdLevel}`, tarPath, '-o', zstPath], { stdio: 'inherit' })
  if (zstdRes.error?.code === 'ENOENT') {
    console.error('[windows] zstd CLI not found on PATH. Install zstd (e.g. choco install zstd) and retry.')
    process.exit(1)
  }
  if (zstdRes.status !== 0) {
    console.error('[windows] zstd compression failed')
    process.exit(1)
  }

  const bootBytes = fs.readFileSync(opts.bootstrapper)
  const payloadBytes = fs.readFileSync(zstPath)
  const buildHash = crypto.createHash('sha256').update(payloadBytes).digest().subarray(0, 16)
  const payloadCrc32 = crc32(payloadBytes)
  const trailer = encodeTrailer({
    version: TRAILER_VERSION,
    flags: 0,
    buildHash,
    payloadOffset: bootBytes.length,
    payloadLen: payloadBytes.length,
    payloadCrc32,
  })

  fs.writeFileSync(opts.out, Buffer.concat([bootBytes, payloadBytes, trailer]))
  fs.rmSync(tarPath, { force: true })
  fs.rmSync(zstPath, { force: true })
  signIfConfigured(opts.out)
  console.log(`[windows] Packed ${opts.out} (${(fs.statSync(opts.out).size / (1024 * 1024)).toFixed(2)} MB, hash=${buildHash.toString('hex')})`)
} finally {
  if (tempStage) fs.rmSync(tempStage, { recursive: true, force: true })
}
