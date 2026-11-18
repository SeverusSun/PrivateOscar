import type {
  EncodedImage,
  EngineBackend,
  EngineInitOptions,
  EngineReady,
  EngineResponse,
  SegmentResult,
} from './protocol'
import type { StickerPoint } from '../types'

type Pending = {
  resolve: (value: never) => void
  reject: (error: Error) => void
}

export class StickerEngineClient {
  private worker: Worker
  private ready: (() => void) | null = null
  private readyError: ((error: Error) => void) | null = null
  private readyValue: EngineReady | null = null
  private pending = new Map<string, Pending>()
  private nextRequestId = 1
  private latestRequestId = 0
  private disposed = false

  constructor() {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (event: MessageEvent<EngineResponse>) => this.handleMessage(event.data)
    this.worker.onerror = (event) => this.failAll(new Error(event.message || '贴纸引擎异常退出'))
  }

  init(options: EngineInitOptions = {}): Promise<EngineReady> {
    if (this.readyValue) return Promise.resolve(this.readyValue)
    const promise = new Promise<EngineReady>((resolve, reject) => {
      this.ready = () => resolve(this.readyValue as EngineReady)
      this.readyError = reject
    })
    this.worker.postMessage({ type: 'init', options })
    return promise
  }

  encode(imageId: string, image: ImageBitmap): Promise<EncodedImage> {
    const key = `encode:${imageId}`
    const promise = this.expect<EncodedImage>(key)
    this.worker.postMessage({ type: 'encode', imageId, image }, [image])
    return promise
  }

  async segment(imageId: string, points: StickerPoint[]): Promise<SegmentResult> {
    const reqId = this.nextRequestId++
    this.latestRequestId = reqId
    const pending = this.expect<SegmentResult>(`segment:${reqId}`)
    this.worker.postMessage({ type: 'segment', imageId, reqId, points })
    const result = await pending
    if (result.reqId !== this.latestRequestId) throw new Error('stale segmentation result')
    return result
  }

  get backend(): EngineBackend | null {
    return this.readyValue?.backend ?? null
  }

  dispose() {
    this.disposed = true
    this.failAll(new Error('贴纸引擎已关闭'))
    this.worker.terminate()
  }

  private expect<T>(key: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.pending.set(key, { resolve: resolve as Pending['resolve'], reject })
    })
  }

  private handleMessage(message: EngineResponse) {
    if (this.disposed) return
    switch (message.type) {
      case 'ready':
        this.readyValue = message.ready
        this.ready?.()
        this.ready = null
        break
      case 'encoded': {
        const pending = this.pending.get(`encode:${message.encoded.imageId}`)
        if (pending) {
          this.pending.delete(`encode:${message.encoded.imageId}`)
          pending.resolve(message.encoded as never)
        }
        break
      }
      case 'mask': {
        const key = `segment:${message.result.reqId}`
        const pending = this.pending.get(key)
        if (pending) {
          this.pending.delete(key)
          pending.resolve(message.result as never)
        }
        break
      }
      case 'error': {
        const error = new Error(message.message)
        if (message.reqId) {
          const key = `segment:${message.reqId}`
          const pending = this.pending.get(key)
          if (pending) {
            this.pending.delete(key)
            pending.reject(error)
            return
          }
        }
        if (this.readyError) {
          this.readyError(error)
          this.readyError = null
        } else {
          this.failAll(error)
        }
        break
      }
    }
  }

  private failAll(error: Error) {
    this.readyError?.(error)
    this.readyError = null
    for (const pending of this.pending.values()) pending.reject(error)
    this.pending.clear()
  }
}
