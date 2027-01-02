#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')

const FRAMEWORK_NAME = 'Chromium Embedded Framework.framework'
const APP_NAME = 'Tabletop'
const BUNDLE_ID = 'com.tabletop.desktop'
const VERSION = '0.1.0'
const HELPERS = [
  'Tabletop Helper (GPU)',
  'Tabletop Helper (Renderer)',
  'Tabletop Helper (Plugin)',
  'Tabletop Helper (Alerts)',
  'Tabletop Helper',
]

function parseArgs(argv) {
  const opts = {
    desktopBin: path.join(repoRoot, 'native/desktop/target/release/tabletop-desktop'),
    sidecar: path.join(repoRoot, 'native/target/sidecar/tabletop-server'),
    cefDir: process.env.CEF_PATH || '',
    outDir: path.join(repoRoot, 'native/target/package'),
    arch: process.arch === 'arm64' ? 'arm64' : 'x86_64',
    skipDmg: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--desktop-bin') opts.desktopBin = path.resolve(argv[++i])
    else if (a === '--sidecar') opts.sidecar = path.resolve(argv[++i])
    else if (a === '--cef-dir') opts.cefDir = path.resolve(argv[++i])
    else if (a === '--out-dir') opts.outDir = path.resolve(argv[++i])
    else if (a === '--arch') opts.arch = argv[++i]
    else if (a === '--skip-dmg') opts.skipDmg = true
    else throw new Error(`Unknown option: ${a}`)
  }
  return opts
}

function findFramework(root, depth = 0) {
  if (!root || !fs.existsSync(root) || depth > 3) return null
  const direct = path.join(root, FRAMEWORK_NAME)
  if (fs.existsSync(direct)) return direct
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const found = findFramework(path.join(root, entry.name), depth + 1)
    if (found) return found
  }
  return null
}

function xmlEscape(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function makeInfoPlist({ executable, name, identifier, isHelper }) {
  const uiElement = isHelper ? '  <key>LSUIElement</key>\n  <true/>\n' : ''
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>English</string>
  <key>CFBundleDisplayName</key>
  <string>${xmlEscape(name)}</string>
  <key>CFBundleExecutable</key>
  <string>${xmlEscape(executable)}</string>
  <key>CFBundleIdentifier</key>
  <string>${xmlEscape(identifier)}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>${xmlEscape(name)}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${VERSION}</string>
  <key>CFBundleSignature</key>
  <string>????</string>
  <key>CFBundleVersion</key>
  <string>${VERSION}</string>
  <key>LSEnvironment</key>
  <dict>
    <key>MallocNanoZone</key>
    <string>0</string>
  </dict>
  <key>LSFileQuarantineEnabled</key>
  <true/>
  <key>LSMinimumSystemVersion</key>
  <string>11.0</string>
${uiElement}  <key>NSBluetoothAlwaysUsageDescription</key>
  <string>Tabletop uses Bluetooth for audio devices.</string>
  <key>NSCameraUsageDescription</key>
  <string>Tabletop does not require camera access by default.</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSMicrophoneUsageDescription</key>
  <string>Tabletop uses your microphone for table voice chat.</string>
  <key>NSSupportsAutomaticGraphicsSwitching</key>
  <true/>
</dict>
</plist>
`
}

function codesignPath(targetPath, identity, entitlementsPath) {
  const args = ['--force', '--sign', identity]
  if (identity !== '-') {
    args.push('--options', 'runtime', '--timestamp')
    if (entitlementsPath) args.push('--entitlements', entitlementsPath)
  }
  args.push(targetPath)
  execFileSync('codesign', args, { stdio: 'inherit' })
}

function dirSize(dir) {
  if (!fs.existsSync(dir)) return 0
  let total = 0
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    const stat = fs.lstatSync(full)
    if (stat.isDirectory()) total += dirSize(full)
    else if (stat.isFile()) total += stat.size
  }
  return total
}

const fmtMB = bytes => `${(bytes / (1024 * 1024)).toFixed(2)} MB`

const opts = parseArgs(process.argv.slice(2))
if (!fs.existsSync(opts.desktopBin)) {
  console.error(`Missing desktop binary: ${opts.desktopBin}`)
  process.exit(1)
}
if (!fs.existsSync(opts.sidecar)) {
  console.error(`Missing sidecar binary: ${opts.sidecar}`)
  process.exit(1)
}
const frameworkSrc = findFramework(opts.cefDir)
if (!frameworkSrc) {
  console.error(`Could not find ${FRAMEWORK_NAME} under '${opts.cefDir || '(unset CEF_PATH)'}'. Pass --cef-dir or set CEF_PATH.`)
  process.exit(1)
}

const appDir = path.join(opts.outDir, `${APP_NAME}.app`)
const contentsDir = path.join(appDir, 'Contents')
const macosDir = path.join(contentsDir, 'MacOS')
const frameworksDir = path.join(contentsDir, 'Frameworks')
const resourcesDir = path.join(contentsDir, 'Resources')

fs.rmSync(appDir, { recursive: true, force: true })
fs.mkdirSync(macosDir, { recursive: true })
fs.mkdirSync(frameworksDir, { recursive: true })
fs.mkdirSync(resourcesDir, { recursive: true })

const mainBinDst = path.join(macosDir, APP_NAME)
const sidecarDst = path.join(macosDir, 'tabletop-server')
fs.copyFileSync(opts.desktopBin, mainBinDst)
fs.chmodSync(mainBinDst, 0o755)
fs.copyFileSync(opts.sidecar, sidecarDst)
fs.chmodSync(sidecarDst, 0o755)
fs.writeFileSync(
  path.join(contentsDir, 'Info.plist'),
  makeInfoPlist({ executable: APP_NAME, name: APP_NAME, identifier: BUNDLE_ID, isHelper: false }),
)

const frameworkDst = path.join(frameworksDir, FRAMEWORK_NAME)
execFileSync('cp', ['-R', frameworkSrc, frameworkDst], { stdio: 'inherit' })

const keepLocales = new Set(
  (process.env.LOCALES || 'en')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => (s.endsWith('.lproj') ? s : `${s.replace('-', '_')}.lproj`)),
)
const fwResources = path.join(frameworkDst, 'Resources')
if (fs.existsSync(fwResources)) {
  const before = dirSize(fwResources)
  let removed = 0
  for (const entry of fs.readdirSync(fwResources, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.endsWith('.lproj')) continue
    if (!keepLocales.has(entry.name)) {
      fs.rmSync(path.join(fwResources, entry.name), { recursive: true, force: true })
      removed++
    }
  }
  console.log(`[macos] Pruned ${removed} .lproj directories: ${fmtMB(before)} -> ${fmtMB(dirSize(fwResources))}`)
}

for (const helperName of HELPERS) {
  const slug = helperName.toLowerCase().replace(/[^a-z0-9]+/g, '.')
  const helperApp = path.join(frameworksDir, `${helperName}.app`)
  const helperContents = path.join(helperApp, 'Contents')
  const helperMacos = path.join(helperContents, 'MacOS')
  fs.mkdirSync(helperMacos, { recursive: true })
  const helperBin = path.join(helperMacos, helperName)
  fs.copyFileSync(opts.desktopBin, helperBin)
  fs.chmodSync(helperBin, 0o755)
  fs.writeFileSync(
    path.join(helperContents, 'Info.plist'),
    makeInfoPlist({
      executable: helperName,
      name: helperName,
      identifier: `${BUNDLE_ID}.${slug}`,
      isHelper: true,
    }),
  )
}

const identity = process.env.APPLE_SIGN_IDENTITY?.trim() || '-'
const entitlements = process.env.APPLE_ENTITLEMENTS?.trim() || ''
if (process.platform === 'darwin') {
  codesignPath(sidecarDst, identity, entitlements)
  codesignPath(frameworkDst, identity, '')
  for (const helperName of HELPERS) {
    codesignPath(path.join(frameworksDir, `${helperName}.app`), identity, entitlements)
  }
  codesignPath(appDir, identity, entitlements)
} else {
  console.log('[macos] Non-macOS host detected; skipping codesign and hdiutil.')
}

console.log(`[macos] Built ${appDir} (${fmtMB(dirSize(appDir))})`)

if (process.platform === 'darwin' && !opts.skipDmg) {
  const dmgPath = path.join(opts.outDir, `${APP_NAME}-${opts.arch}.dmg`)
  fs.rmSync(dmgPath, { force: true })
  execFileSync('hdiutil', ['create', '-volname', APP_NAME, '-srcfolder', appDir, '-ov', '-format', 'UDZO', dmgPath], {
    stdio: 'inherit',
  })
  console.log(`[macos] Built ${dmgPath} (${fmtMB(fs.statSync(dmgPath).size)})`)
}
