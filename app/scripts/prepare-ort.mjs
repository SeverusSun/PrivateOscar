#!/usr/bin/env node
// Copies the onnxruntime-web WASM runtime into app/public/ort so the sticker
// engine never depends on a CDN (jsDelivr is blocked or slow in mainland China).
import { copyFile, mkdir, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = join(here, '..', 'node_modules', 'onnxruntime-web', 'dist')
const target = join(here, '..', 'public', 'ort')

await mkdir(target, { recursive: true })
const entries = await readdir(source)
const wanted = entries.filter((name) => /^ort-wasm-simd-threaded.*\.(mjs|wasm)$/.test(name))
for (const name of wanted) {
  await copyFile(join(source, name), join(target, name))
}
console.log(`copied ${wanted.length} ORT runtime files to ${target}`)
