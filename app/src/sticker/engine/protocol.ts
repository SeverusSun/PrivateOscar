import type { StickerPoint } from '../types'

export type EngineBackend = 'webgpu' | 'wasm'

export type EngineInitOptions = {
  backend?: EngineBackend
  /** `q8` for WASM runs fastest; `fp16` needs WebGPU. */
  dtype?: 'q8' | 'fp16' | 'fp32'
  modelId?: string
  /** WASM 线程数（需 crossOriginIsolated，即 COOP/COEP 生效）。 */
  threads?: number
}

export type InitRequest = { type: 'init'; options?: EngineInitOptions }
export type EncodeRequest = {
  type: 'encode'
  imageId: string
  /** Full-resolution (already capped by the caller) pixels. */
  image: ImageBitmap
}
export type SegmentRequest = {
  type: 'segment'
  imageId: string
  reqId: number
  points: StickerPoint[]
}
export type ResetRequest = { type: 'reset' }

export type EngineRequest = InitRequest | EncodeRequest | SegmentRequest | ResetRequest

export type EngineMask = {
  score: number
  /** Row-major alpha at full image resolution, 0-255. */
  alpha: Uint8ClampedArray
  width: number
  height: number
}

export type EncodedImage = {
  imageId: string
  width: number
  height: number
  encodeMs: number
}

export type SegmentResult = {
  reqId: number
  imageId: string
  masks: EngineMask[]
  segmentMs: number
}

export type EngineReady = {
  backend: EngineBackend
  dtype: string
  modelId: string
  loadMs: number
  /** True when the runtime falls back from the requested backend. */
  fallback: boolean
}

export type EngineResponse =
  | { type: 'ready'; ready: EngineReady }
  | { type: 'encoded'; encoded: EncodedImage }
  | { type: 'mask'; result: SegmentResult }
  | { type: 'error'; reqId?: number; message: string; stack?: string }
