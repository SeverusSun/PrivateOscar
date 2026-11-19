import { useCallback, useEffect, useRef, useState } from 'react'
import { StickerEngineClient } from '@/sticker/engine/client'
import type { EngineReady, SegmentResult } from '@/sticker/engine/protocol'
import type { StickerPoint } from '@/sticker/types'
import { deleteShot, putShot } from '@/sticker/db'
import { DEFAULT_OUTLINE, buildStickerPng, type StickerOutline, type StickerPng } from '@/lib/sticker/export'
import { paintMaskStroke } from '@/lib/sticker/maskPaint'

export const MAX_IMPORT_EDGE = 2048
const MASK_HISTORY_LIMIT = 20

export type ShotStatus = 'queued' | 'encoding' | 'ready' | 'error'

export type Shot = {
  id: string
  name: string
  previewUrl: string
  width: number
  height: number
  status: ShotStatus
  encodeMs?: number
  error?: string
  points: StickerPoint[]
  mask?: SegmentResult
  segmentMs?: number
  sticker?: StickerPng & { outline: StickerOutline }
  pictureId?: string
  uploaded?: boolean
}

function errorMessage(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause)
}

export function useStickerWorkbench() {
  const engineRef = useRef<StickerEngineClient | null>(null)
  const bitmaps = useRef(new Map<string, ImageBitmap>())
  const queue = useRef<string[]>([])
  const pumping = useRef(false)
  const shotsRef = useRef<Shot[]>([])
  const maskHistory = useRef(new Map<string, Uint8ClampedArray[]>())
  const [engine, setEngine] = useState<EngineReady | null>(null)
  const [shots, setShots] = useState<Shot[]>([])
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    shotsRef.current = shots
  }, [shots])

  useEffect(() => () => {
    engineRef.current?.dispose()
    engineRef.current = null
    for (const bitmap of bitmaps.current.values()) bitmap.close()
    bitmaps.current.clear()
  }, [])

  const patchShot = useCallback((id: string, patch: Partial<Shot>) => {
    setShots((list) => list.map((shot) => (shot.id === id ? { ...shot, ...patch } : shot)))
  }, [])

  const getEngine = useCallback(async () => {
    if (!engineRef.current) engineRef.current = new StickerEngineClient()
    if (engine) return engineRef.current
    setBusy('加载本地贴纸模型…')
    try {
      const ready = await engineRef.current.init()
      setEngine(ready)
      return engineRef.current
    } finally {
      setBusy(null)
    }
  }, [engine])

  const encodeShot = useCallback(async (id: string) => {
    const bitmap = bitmaps.current.get(id)
    if (!bitmap) return
    patchShot(id, { status: 'encoding', error: undefined })
    try {
      const client = await getEngine()
      // worker 会转移 bitmap 所有权，这里传副本，原图留给预览与导出。
      const copy = await createImageBitmap(bitmap)
      const encoded = await client.encode(id, copy)
      patchShot(id, { status: 'ready', encodeMs: encoded.encodeMs, error: undefined })
    } catch (cause) {
      patchShot(id, { status: 'error', error: errorMessage(cause) })
    }
  }, [getEngine, patchShot])

  const pump = useCallback(async () => {
    if (pumping.current) return
    pumping.current = true
    try {
      while (queue.current.length > 0) {
        const id = queue.current.shift()
        if (!id) continue
        await encodeShot(id)
      }
    } finally {
      pumping.current = false
    }
  }, [encodeShot])

  const addFiles = useCallback(async (files: File[]) => {
    setError(null)
    const added: Shot[] = []
    for (const file of files) {
      try {
        const bitmap = await createImageBitmap(file)
        const scale = Math.min(1, MAX_IMPORT_EDGE / Math.max(bitmap.width, bitmap.height))
        const capped = scale < 1
          ? await createImageBitmap(bitmap, {
              resizeWidth: Math.round(bitmap.width * scale),
              resizeHeight: Math.round(bitmap.height * scale),
              resizeQuality: 'high',
            })
          : bitmap
        if (capped !== bitmap) bitmap.close()
        const id = crypto.randomUUID().replaceAll('-', '')
        bitmaps.current.set(id, capped)
        await putShot({ id, name: file.name, blob: file, addedAt: Date.now() })
        added.push({
          id,
          name: file.name,
          previewUrl: URL.createObjectURL(file),
          width: capped.width,
          height: capped.height,
          status: 'queued',
          points: [],
        })
        queue.current.push(id)
      } catch (cause) {
        setError(`读取「${file.name}」失败：${errorMessage(cause)}`)
      }
    }
    if (added.length > 0) {
      setShots((list) => [...list, ...added])
      setCurrentId((current) => current ?? added[0].id)
      void pump()
    }
  }, [pump])

  const removeShot = useCallback(async (id: string) => {
    queue.current = queue.current.filter((queued) => queued !== id)
    const removed = shotsRef.current.find((shot) => shot.id === id)
    if (removed) URL.revokeObjectURL(removed.previewUrl)
    bitmaps.current.get(id)?.close()
    bitmaps.current.delete(id)
    maskHistory.current.delete(id)
    await deleteShot(id).catch(() => undefined)
    setShots((list) => list.filter((shot) => shot.id !== id))
    setCurrentId((current) => (current === id ? null : current))
  }, [])

  const clearShots = useCallback(async () => {
    queue.current = []
    for (const bitmap of bitmaps.current.values()) bitmap.close()
    bitmaps.current.clear()
    maskHistory.current.clear()
    const ids = shotsRef.current.map((shot) => shot.id)
    for (const shot of shotsRef.current) URL.revokeObjectURL(shot.previewUrl)
    setShots([])
    setCurrentId(null)
    await Promise.all(ids.map((id) => deleteShot(id).catch(() => undefined)))
  }, [])

  const reEncode = useCallback(async (id: string) => {
    if (!bitmaps.current.has(id)) {
      const shot = shotsRef.current.find((item) => item.id === id)
      setError(`「${shot?.name ?? id}」的原始截图已不在内存中，请重新导入`)
      return false
    }
    await encodeShot(id)
    return true
  }, [encodeShot])

  const runSegment = useCallback(async (id: string, points: StickerPoint[]) => {
    if (points.length === 0) {
      patchShot(id, { mask: undefined, sticker: undefined, points })
      return
    }
    setBusy('分割中…')
    try {
      const client = await getEngine()
      let result: SegmentResult
      try {
        result = await client.segment(id, points)
      } catch (cause) {
        // worker 的 embedding 缓存被淘汰后需要重新编码一次再重试。
        if (!errorMessage(cause).includes('尚未编码')) throw cause
        await encodeShot(id)
        result = await client.segment(id, points)
      }
      maskHistory.current.delete(id)
      patchShot(id, { mask: result, segmentMs: result.segmentMs, points, sticker: undefined })
    } catch (cause) {
      setError(errorMessage(cause))
      patchShot(id, { points })
    } finally {
      setBusy(null)
    }
  }, [encodeShot, getEngine, patchShot])

  const addPoint = useCallback(async (id: string, x: number, y: number, label: 0 | 1) => {
    const shot = shotsRef.current.find((item) => item.id === id)
    if (!shot) return
    const points = [...shot.points, { x, y, label }]
    patchShot(id, { points })
    await runSegment(id, points)
  }, [patchShot, runSegment])

  const undoPoint = useCallback(async (id: string) => {
    const shot = shotsRef.current.find((item) => item.id === id)
    if (!shot || shot.points.length === 0) return
    const points = shot.points.slice(0, -1)
    patchShot(id, { points })
    await runSegment(id, points)
  }, [patchShot, runSegment])

  const clearPoints = useCallback(async (id: string) => {
    maskHistory.current.delete(id)
    patchShot(id, { points: [], mask: undefined, sticker: undefined })
  }, [patchShot])

  // 画笔：按下时先快照蒙版，撤销时整步回退。
  const beginMaskStroke = useCallback((id: string) => {
    const shot = shotsRef.current.find((item) => item.id === id)
    const mask = shot?.mask?.masks[0]
    if (!shot || !mask) return false
    const stack = maskHistory.current.get(id) ?? []
    stack.push(new Uint8ClampedArray(mask.alpha))
    if (stack.length > MASK_HISTORY_LIMIT) stack.shift()
    maskHistory.current.set(id, stack)
    return true
  }, [])

  const paintMask = useCallback((id: string, fromX: number, fromY: number, toX: number, toY: number, radius: number) => {
    const shot = shotsRef.current.find((item) => item.id === id)
    const mask = shot?.mask?.masks[0]
    if (!shot || !mask) return
    paintMaskStroke(mask.alpha, shot.width, shot.height, fromX, fromY, toX, toY, radius)
  }, [])

  const commitMaskStroke = useCallback((id: string) => {
    const shot = shotsRef.current.find((item) => item.id === id)
    if (!shot?.mask) return
    patchShot(id, { mask: { ...shot.mask }, sticker: undefined })
  }, [patchShot])

  const undoMaskStroke = useCallback((id: string) => {
    const shot = shotsRef.current.find((item) => item.id === id)
    const previous = maskHistory.current.get(id)?.pop()
    if (!shot?.mask || !previous) return
    shot.mask.masks[0].alpha.set(previous)
    patchShot(id, { mask: { ...shot.mask }, sticker: undefined })
  }, [patchShot])

  const canUndoMask = useCallback((id: string) => (maskHistory.current.get(id)?.length ?? 0) > 0, [])

  const generate = useCallback(async (id: string, outline: StickerOutline = DEFAULT_OUTLINE) => {
    const shot = shotsRef.current.find((item) => item.id === id)
    const bitmap = bitmaps.current.get(id)
    if (!shot?.mask || !bitmap) throw new Error('请先点选主体并生成蒙版')
    const sticker = await buildStickerPng(bitmap, shot.mask, outline)
    patchShot(id, { sticker: { ...sticker, outline } })
    return sticker
  }, [patchShot])

  const markUploaded = useCallback((id: string, pictureId: string) => {
    patchShot(id, { uploaded: true, pictureId })
  }, [patchShot])

  return {
    engine,
    markUploaded,
    shots,
    currentId,
    busy,
    error,
    setError,
    setCurrentId,
    addFiles,
    removeShot,
    clearShots,
    addPoint,
    undoPoint,
    clearPoints,
    beginMaskStroke,
    paintMask,
    commitMaskStroke,
    undoMaskStroke,
    canUndoMask,
    reEncode,
    generate,
  }
}

export type StickerWorkbench = ReturnType<typeof useStickerWorkbench>
