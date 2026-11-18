#!/usr/bin/env node
// Downloads the SlimSAM ONNX files used by the sticker engine into app/public/models.
// Run once after cloning: node scripts/fetch-models.mjs
// Override the mirror with STICKER_MODEL_BASE when hf-mirror is unreachable.
import { createWriteStream } from 'node:fs'
import { mkdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'

const here = dirname(fileURLToPath(import.meta.url))
const modelId = process.env.STICKER_MODEL_ID ?? 'Xenova/slimsam-77-uniform'
const base = process.env.STICKER_MODEL_BASE ?? `https://hf-mirror.com/${modelId}/resolve/main`
const target = join(here, '..', 'public', 'models', modelId)

const dtypes = process.argv.includes('--all')
  ? ['', '_fp16', '_quantized']
  : ['_quantized', '_fp16']

const files = [
  'config.json',
  'preprocessor_config.json',
  ...dtypes.flatMap((suffix) => [
    `onnx/vision_encoder${suffix}.onnx`,
    `onnx/prompt_encoder_mask_decoder${suffix}.onnx`,
  ]),
]

async function sizeOf(path) {
  try {
    return (await stat(path)).size
  } catch {
    return 0
  }
}

async function download(file) {
  const destination = join(target, file)
  const head = await fetch(`${base}/${file}`, { method: 'HEAD' })
  if (!head.ok) throw new Error(`${head.status} ${file}`)
  const expected = Number(head.headers.get('content-length') ?? 0)
  if ((await sizeOf(destination)) === expected) {
    console.log(`skip  ${file} (${expected} bytes)`)
    return
  }
  await mkdir(dirname(destination), { recursive: true })
  const response = await fetch(`${base}/${file}`)
  if (!response.ok || !response.body) throw new Error(`${response.status} ${file}`)
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination))
  console.log(`saved ${file} (${expected} bytes)`)
}

for (const file of files) await download(file)
console.log(`models ready in ${target}`)
