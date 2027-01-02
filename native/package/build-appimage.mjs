#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')

const desktopDir = path.resolve(process.env.DESKTOP_DIR || path.join(repoRoot, 'native/desktop/target/release'))
const sidecarBin = path.resolve(process.env.SIDECAR_BIN || path.join(repoRoot, 'native/target/sidecar/tabletop-server'))
const outRoot = path.resolve(process.env.OUT_DIR || path.join(repoRoot, 'native/target/package'))
const appDir = path.join(outRoot, 'AppDir')
const binDir = path.join(appDir, 'usr/bin')

const keepLocales = new Set(
  (process.env.LOCALES || 'en-US')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => (s.endsWith('.pak') ? s : `${s}.pak`)),
)

const fmtMB = bytes => `${(bytes / (1024 * 1024)).toFixed(2)} MB`

function dirSize(dir) {
  if (!fs.existsSync(dir)) return 0
  let total = 0
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) total += dirSize(full)
    else if (entry.isFile()) total += fs.statSync(full).size
  }
  return total
}

function copyFile(src, dst, mode) {
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.copyFileSync(src, dst)
  if (mode !== undefined) fs.chmodSync(dst, mode)
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name)
    const to = path.join(dst, entry.name)
    if (entry.isDirectory()) copyDir(from, to)
    else if (entry.isFile()) fs.copyFileSync(from, to)
  }
}

const desktopBin = path.join(desktopDir, 'tabletop-desktop')
if (!fs.existsSync(desktopBin)) {
  console.error(`Missing desktop binary: ${desktopBin}`)
  process.exit(1)
}
if (!fs.existsSync(sidecarBin)) {
  console.error(`Missing sidecar binary: ${sidecarBin}`)
  process.exit(1)
}

fs.rmSync(appDir, { recursive: true, force: true })
fs.mkdirSync(binDir, { recursive: true })

copyFile(desktopBin, path.join(binDir, 'tabletop-desktop'), 0o755)
copyFile(sidecarBin, path.join(binDir, 'tabletop-server'), 0o755)

const entries = fs.readdirSync(desktopDir, { withFileTypes: true })
for (const entry of entries) {
  if (!entry.isFile()) continue
  const n = entry.name
  if (
    n.endsWith('.so') ||
    /\.so\.\d+/.test(n) ||
    n.endsWith('.pak') ||
    n.endsWith('.bin') ||
    n === 'icudtl.dat' ||
    n === 'vk_swiftshader_icd.json'
  ) {
    const mode = n.includes('.so') ? 0o755 : 0o644
    copyFile(path.join(desktopDir, n), path.join(binDir, n), mode)
  }
}

const srcLocales = path.join(desktopDir, 'locales')
const dstLocales = path.join(binDir, 'locales')
if (fs.existsSync(srcLocales)) {
  const beforeLocales = dirSize(srcLocales)
  fs.mkdirSync(dstLocales, { recursive: true })
  let keptCount = 0
  for (const file of fs.readdirSync(srcLocales)) {
    if (keepLocales.has(file)) {
      fs.copyFileSync(path.join(srcLocales, file), path.join(dstLocales, file))
      keptCount++
    }
  }
  const afterLocales = dirSize(dstLocales)
  console.log(`[appimage] locales pruned (${keptCount} kept): ${fmtMB(beforeLocales)} -> ${fmtMB(afterLocales)}`)
}

const libcef = path.join(binDir, 'libcef.so')
if (fs.existsSync(libcef)) {
  const before = fs.statSync(libcef).size
  const stripRes = spawnSync('strip', ['--strip-unneeded', libcef], { stdio: 'inherit' })
  if (stripRes.status === 0) {
    const after = fs.statSync(libcef).size
    console.log(`[appimage] libcef.so stripped: ${fmtMB(before)} -> ${fmtMB(after)}`)
  } else {
    console.warn('[appimage] strip --strip-unneeded failed; keeping unstripped libcef.so')
  }
}

copyFile(path.join(__dirname, 'AppRun'), path.join(appDir, 'AppRun'), 0o755)
copyFile(path.join(__dirname, 'tabletop.desktop'), path.join(appDir, 'tabletop.desktop'), 0o644)
copyFile(path.join(__dirname, 'tabletop.svg'), path.join(appDir, 'tabletop.svg'), 0o644)
const pngIcon = path.join(__dirname, 'tabletop.png')
if (fs.existsSync(pngIcon)) {
  copyFile(pngIcon, path.join(appDir, 'tabletop.png'), 0o644)
  copyFile(pngIcon, path.join(appDir, '.DirIcon'), 0o644)
}

const totalBytes = dirSize(appDir)
console.log(`[appimage] AppDir staged at ${appDir} (${fmtMB(totalBytes)})`)

const appimagetool = process.env.APPIMAGETOOL || 'appimagetool'
const check = spawnSync('which', [appimagetool], { stdio: 'ignore' })
if (check.status === 0) {
  const outImage = path.join(outRoot, 'Tabletop-x86_64.AppImage')
  execFileSync(appimagetool, [appDir, outImage], {
    stdio: 'inherit',
    env: { ...process.env, ARCH: process.env.ARCH || 'x86_64' },
  })
  console.log(`[appimage] Built ${outImage} (${fmtMB(fs.statSync(outImage).size)})`)
} else {
  console.log('[appimage] appimagetool not found; runnable AppDir is staged and ready for appimagetool.')
}
