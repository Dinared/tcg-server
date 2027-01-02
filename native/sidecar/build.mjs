import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { rolldown } from 'rolldown'

const ROOT = join(import.meta.dirname, '..', '..')
const OUT_DIR = join(ROOT, 'native', 'target', 'sidecar')
const DIST_DIR = join(ROOT, 'dist')
const BINARY_NAME = process.platform === 'win32' ? 'tabletop-server.exe' : 'tabletop-server'
const BINARY_PATH = join(OUT_DIR, BINARY_NAME)

if (process.argv.includes('--build-client')) {
  const res = spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' })
  if (res.status !== 0) process.exit(res.status ?? 1)
}

if (!existsSync(join(DIST_DIR, 'index.html'))) {
  console.error('dist/index.html is missing. Run "npm run build" first (or pass --build-client).')
  process.exit(1)
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (entry.isFile()) out.push(full)
  }
  return out
}

mkdirSync(OUT_DIR, { recursive: true })

const bundlePath = join(OUT_DIR, 'server.mjs')
const bundle = await rolldown({
  input: join(import.meta.dirname, 'entry.ts'),
  platform: 'node',
  external: ['vite', 'bufferutil', 'utf-8-validate'],
})
try {
  await bundle.write({
    file: bundlePath,
    format: 'esm',
    codeSplitting: false,
  })
} finally {
  await bundle.close()
}

const pluginFiles = [
  'plugins/magic/plugin.json',
  'plugins/magic/keywords.json',
  'plugins/pokemon/plugin.json',
  'plugins/pokemon/keywords.json',
].filter(rel => existsSync(join(ROOT, rel))).map(rel => join(ROOT, rel))

const assetFiles = [...walk(DIST_DIR), ...pluginFiles]
const assets = {}
const files = []
const hasher = createHash('sha256')
for (const abs of assetFiles) {
  const key = relative(ROOT, abs).split(sep).join('/')
  files.push(key)
  assets[key] = abs
  hasher.update(key)
  hasher.update('\0')
  hasher.update(readFileSync(abs))
  hasher.update('\0')
}
const hash = hasher.digest('hex').slice(0, 16)
const manifestPath = join(OUT_DIR, '__manifest__.json')
writeFileSync(manifestPath, JSON.stringify({ hash, files }))
assets['__manifest__.json'] = manifestPath

const seaBinName = process.platform === 'win32' ? 'node.exe' : 'node'
const cachedSeaNode = join(homedir(), '.local', 'share', 'node-sea', 'bin', seaBinName)
const seaCandidates = [
  process.env.NODE_SEA_BIN,
  process.execPath,
  existsSync(cachedSeaNode) ? cachedSeaNode : null,
].filter(Boolean)

const seaNode = seaCandidates.find(bin => {
  if (!existsSync(bin)) return false
  const res = spawnSync(bin, ['--help'], { encoding: 'utf8' })
  return (res.stdout ?? '').includes('--build-sea')
}) ?? null
const seaConfigPath = join(OUT_DIR, 'sea-config.json')

if (seaNode) {
  console.log(`Building SEA with ${seaNode} (--build-sea)`)
  writeFileSync(seaConfigPath, JSON.stringify({
    main: bundlePath,
    mainFormat: 'module',
    output: BINARY_PATH,
    disableExperimentalSEAWarning: true,
    useCodeCache: false,
    assets,
  }, null, 2))
  const seaResult = spawnSync(seaNode, ['--build-sea', seaConfigPath], { cwd: ROOT, stdio: 'inherit' })
  if (seaResult.status !== 0) process.exit(seaResult.status ?? 1)
} else {
  const blobPath = join(OUT_DIR, 'sea-prep.blob')
  writeFileSync(seaConfigPath, JSON.stringify({
    main: bundlePath,
    mainFormat: 'module',
    output: blobPath,
    disableExperimentalSEAWarning: true,
    useCodeCache: false,
    assets,
  }, null, 2))
  const blobResult = spawnSync(process.execPath, ['--experimental-sea-config', seaConfigPath], { cwd: ROOT, stdio: 'inherit' })
  if (blobResult.status !== 0) process.exit(blobResult.status ?? 1)

  copyFileSync(process.execPath, BINARY_PATH)
  if (process.platform !== 'win32') chmodSync(BINARY_PATH, 0o755)
  if (process.platform === 'darwin') {
    const unsign = spawnSync('codesign', ['--remove-signature', BINARY_PATH], { stdio: 'inherit' })
    if (unsign.status !== 0) process.exit(unsign.status ?? 1)
  }

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  const injectArgs = [
    '--yes',
    'postject',
    BINARY_PATH,
    'NODE_SEA_BLOB',
    blobPath,
    '--sentinel-fuse',
    'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
    '--overwrite',
    ...(process.platform === 'darwin' ? ['--macho-segment-name', 'NODE_SEA'] : []),
  ]
  const injectResult = spawnSync(npxCmd, injectArgs, { cwd: ROOT, stdio: 'inherit' })
  if (injectResult.status !== 0) {
    console.error('postject injection failed. Install Node >= 25.5 or set NODE_SEA_BIN to a Node binary supporting --build-sea.')
    process.exit(injectResult.status ?? 1)
  }
  rmSync(blobPath, { force: true })

  if (process.platform === 'darwin') {
    const sign = spawnSync('codesign', ['--sign', '-', BINARY_PATH], { stdio: 'inherit' })
    if (sign.status !== 0) process.exit(sign.status ?? 1)
  }
}
if (process.platform !== 'win32') chmodSync(BINARY_PATH, 0o755)

const sizeMb = (readFileSync(BINARY_PATH).byteLength / (1024 * 1024)).toFixed(1)
console.log(`Built server sidecar: ${BINARY_PATH} (${sizeMb} MB, ${files.length} assets, hash ${hash})`)
