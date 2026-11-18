import { AutoProcessor, RawImage, SamModel, env, type Tensor } from '@huggingface/transformers'
import type {
  EncodedImage,
  EngineBackend,
  EngineInitOptions,
  EngineMask,
  EngineReady,
  EngineRequest,
  EngineResponse,
  SegmentResult,
} from './protocol'

const DEFAULT_MODEL = 'Xenova/slimsam-77-uniform'

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<EngineRequest>) => void) | null
  postMessage: (message: EngineResponse, transfer?: Transferable[]) => void
}

env.allowLocalModels = true
env.allowRemoteModels = false
env.localModelPath = `${new URL('/', self.location.href).pathname}models/`

const onnx = (env.backends as { onnx?: { wasm?: Record<string, unknown> } }).onnx
if (onnx?.wasm) {
  onnx.wasm.wasmPaths = `${new URL('/', self.location.href).pathname}ort/`
  onnx.wasm.numThreads = 1
}

type SamModelLike = {
  get_image_embeddings(inputs: { pixel_values: Tensor }): Promise<{
    image_embeddings: Tensor
    image_positional_embeddings: Tensor
  }>
  (inputs: Record<string, unknown>): Promise<{ pred_masks: Tensor; iou_scores: Tensor }>
}

type SamProcessorLike = {
  (image: RawImage): Promise<{
    pixel_values: Tensor
    original_sizes: number[][]
    reshaped_input_sizes: number[][]
  }>
  reshape_input_points(points: number[][][], originalSizes: number[][], reshapedSizes: number[][]): Tensor
  image_processor: {
    add_input_labels(labels: number[][], points: Tensor): Tensor
  }
  post_process_masks(masks: Tensor, originalSizes: number[][], reshapedSizes: number[][]): Promise<Tensor[]>
}

type Loaded = {
  model: SamModelLike
  processor: SamProcessorLike
  backend: EngineBackend
  dtype: string
  modelId: string
}

type EncodedImageState = {
  imageId: string
  width: number
  height: number
  originalSizes: number[][]
  reshapedInputSizes: number[][]
  embeddings: Tensor
  positionalEmbeddings: Tensor
}

let loaded: Loaded | null = null
// 每张图的 embedding ≈ 8MB，保留最近 3 张，切图时不用重新编码。
const ENCODED_CACHE_LIMIT = 3
const encodedCache = new Map<string, EncodedImageState>()

function rememberEncoded(state: EncodedImageState) {
  encodedCache.delete(state.imageId)
  encodedCache.set(state.imageId, state)
  while (encodedCache.size > ENCODED_CACHE_LIMIT) {
    const oldest = encodedCache.keys().next().value
    if (oldest === undefined) break
    encodedCache.delete(oldest)
  }
}

function send(message: EngineResponse, transfer?: Transferable[]) {
  scope.postMessage(message, transfer)
}

async function loadEngine(options: EngineInitOptions = {}): Promise<Loaded> {
  if (loaded) return loaded

  const started = performance.now()
  // 默认走 wasm：headless/无 GPU 环境里 navigator.gpu 存在但拿不到 adapter，
  // 先试 webgpu 会白白多花一次失败初始化。需要 WebGPU 时由调用方显式传 backend。
  const requested: EngineBackend = options.backend ?? 'wasm'
  const dtype = options.dtype ?? (requested === 'webgpu' ? 'fp16' : 'q8')
  const modelId = options.modelId ?? DEFAULT_MODEL
  if (onnx?.wasm && options.threads) onnx.wasm.numThreads = options.threads

  let backend = requested
  let model: unknown
  try {
    model = await SamModel.from_pretrained(modelId, { device: requested, dtype })
  } catch (error) {
    if (requested !== 'webgpu') throw error
    backend = 'wasm'
    model = await SamModel.from_pretrained(modelId, { device: 'wasm', dtype: 'q8' })
  }
  const processor = await AutoProcessor.from_pretrained(modelId)

  const ready: EngineReady = {
    backend,
    dtype,
    modelId,
    loadMs: Math.round(performance.now() - started),
    fallback: backend !== requested,
  }
  loaded = {
    model: model as SamModelLike,
    processor: processor as unknown as SamProcessorLike,
    backend,
    dtype,
    modelId,
  }
  send({ type: 'ready', ready })
  return loaded
}

async function encodeImage(imageId: string, image: ImageBitmap): Promise<EncodedImage> {
  const engine = await loadEngine()
  const started = performance.now()

  const canvas = new OffscreenCanvas(image.width, image.height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建 2D 画布')
  context.drawImage(image, 0, 0)
  const pixels = context.getImageData(0, 0, image.width, image.height)

  const raw = new RawImage(new Uint8Array(pixels.data.buffer.slice(0)), image.width, image.height, 4)
  const inputs = await engine.processor(raw)
  const embeddings = await engine.model.get_image_embeddings({ pixel_values: inputs.pixel_values })

  rememberEncoded({
    imageId,
    width: image.width,
    height: image.height,
    originalSizes: inputs.original_sizes,
    reshapedInputSizes: inputs.reshaped_input_sizes,
    embeddings: embeddings.image_embeddings,
    positionalEmbeddings: embeddings.image_positional_embeddings,
  })

  return {
    imageId,
    width: image.width,
    height: image.height,
    encodeMs: Math.round(performance.now() - started),
  }
}

async function segment(
  imageId: string,
  reqId: number,
  points: { x: number; y: number; label: 0 | 1 }[],
): Promise<SegmentResult> {
  const engine = await loadEngine()
  const encoded = encodedCache.get(imageId)
  if (!encoded) throw new Error('贴纸引擎尚未编码该图片')
  if (points.length === 0) throw new Error('至少需要一个点')
  const started = performance.now()

  const flatPoints = points.map((point) => [point.x, point.y])
  const labels = points.map((point) => point.label)
  const inputPoints = engine.processor.reshape_input_points(
    [flatPoints],
    encoded.originalSizes,
    encoded.reshapedInputSizes,
  )
  const inputLabels = engine.processor.image_processor.add_input_labels([labels], inputPoints)

  const outputs = await engine.model({
    image_embeddings: encoded.embeddings,
    image_positional_embeddings: encoded.positionalEmbeddings,
    input_points: inputPoints,
    input_labels: inputLabels,
  })
  const masks = await engine.processor.post_process_masks(
    outputs.pred_masks,
    encoded.originalSizes,
    encoded.reshapedInputSizes,
  )

  const scores = Array.from(outputs.iou_scores.data as Float32Array)
  const maskTensor = masks[0]
  const dims = maskTensor.dims as number[]
  const count = dims[dims.length - 3]
  const height = dims[dims.length - 2]
  const width = dims[dims.length - 1]
  const data = maskTensor.data as Uint8Array | Float32Array | Int32Array

  const candidates: EngineMask[] = []
  for (let index = 0; index < count; index++) {
    const start = index * height * width
    const alpha = new Uint8ClampedArray(height * width)
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[start + i] ? 255 : 0
    candidates.push({ score: scores[index] ?? 0, alpha, width, height })
  }

  // SAM 的三个候选是「局部/部件/整体」，iou_scores 才是可靠排序依据。
  candidates.sort((left, right) => right.score - left.score)
  return { reqId, imageId, masks: candidates, segmentMs: Math.round(performance.now() - started) }
}

scope.onmessage = (event: MessageEvent<EngineRequest>) => {
  const request = event.data
  const run = async () => {
    switch (request.type) {
      case 'init':
        await loadEngine(request.options)
        break
      case 'encode':
        send({ type: 'encoded', encoded: await encodeImage(request.imageId, request.image) })
        break
      case 'segment':
        send({ type: 'mask', result: await segment(request.imageId, request.reqId, request.points) })
        break
      case 'reset':
        encodedCache.clear()
        break
    }
  }
  run().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    send({
      type: 'error',
      reqId: request.type === 'segment' ? request.reqId : undefined,
      message,
      stack: error instanceof Error ? error.stack : undefined,
    })
  })
}
