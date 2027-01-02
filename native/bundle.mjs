import { rolldown } from 'rolldown'
import { fileURLToPath } from 'node:url'

const bundle = await rolldown({
  input: fileURLToPath(new URL('./bridge.ts', import.meta.url)),
  platform: 'neutral',
})
try {
  await bundle.write({ file: process.argv[2], format: 'iife' })
} finally {
  await bundle.close()
}
