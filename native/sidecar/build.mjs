import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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

const seaConfigPath = join(OUT_DIR, 'sea-config.json')
writeFileSync(seaConfigPath, JSON.stringify({
  main: bundlePath,
  mainFormat: 'module',
  output: BINARY_PATH,
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
  assets,
}, null, 2))

const seaResult = spawnSync(process.execPath, ['--build-sea', seaConfigPath], { cwd: ROOT, stdio: 'inherit' })
if (seaResult.status !== 0) process.exit(seaResult.status ?? 1)
if (process.platform !== 'win32') chmodSync(BINARY_PATH, 0o755)

const sizeMb = (readFileSync(BINARY_PATH).byteLength / (1024 * 1024)).toFixed(1)
console.log(`Built server sidecar: ${BINARY_PATH} (${sizeMb} MB, ${files.length} assets, hash ${hash})`)
