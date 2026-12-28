import { readFile } from 'node:fs/promises'
import { loadModels } from '../client/src/models.ts'

/** The client fetches its models; tests read them from the disk. */
export const models = () => loadModels(async url => { const b = await readFile(url); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer })
