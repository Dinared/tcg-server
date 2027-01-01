import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import sea from 'node:sea'
import { registerOwnCode } from '../../server/ownCode.ts'
import { sources as magicSources } from '../../plugins/magic/sources.ts'
import { music as pokemonMusic } from '../../plugins/pokemon/music.ts'
import { code as pokemonRules } from '../../plugins/pokemon/rules.ts'
import { sources as pokemonSources } from '../../plugins/pokemon/sources.ts'

process.env.NODE_ENV ??= 'production'
process.env.NO_VITE = '1'

if (sea.isSea() && !process.env.APP_ROOT) {
  const manifest = JSON.parse(sea.getAsset('__manifest__.json', 'utf8')) as { hash: string; files: string[] }
  const appRoot = join(process.env.DATA_DIR || tmpdir(), '.runtime', manifest.hash)
  const readyFile = join(appRoot, '.ready')
  if (!existsSync(readyFile)) {
    mkdirSync(appRoot, { recursive: true })
    for (const rel of manifest.files) {
      const target = join(appRoot, rel)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, new Uint8Array(sea.getRawAsset(rel)))
    }
    writeFileSync(readyFile, manifest.hash)
  }
  process.env.APP_ROOT = appRoot
}

registerOwnCode('sources', 'sources', [magicSources, pokemonSources])
registerOwnCode('rules', 'code', [pokemonRules])
registerOwnCode('music', 'music', [pokemonMusic])
