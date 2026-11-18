import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { Loader2, MousePointerClick, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { StickerEngineClient } from '@/sticker/engine/client'
import type { EncodedImage, EngineReady, SegmentResult } from '@/sticker/engine/protocol'
import type { StickerPoint } from '@/sticker/types'

type Timing = { label: string; ms: number }
type PocReport = {
  engine: EngineReady | null
  encode: EncodedImage | null
  segment: SegmentResult | null
  coverage: number | null
  timings: Timing[]
}

const MAX_EDGE = 2048
const PROBE_SIZE = 1024

let autoProbeStarted = false

function drawProbeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建 2D 画布')
  const gradient = context.createLinearGradient(0, 0, width, height)
  gradient.addColorStop(0, '#1d3557')
  gradient.addColorStop(1, '#457b9d')
  context.fillStyle = gradient
  context.fillRect(0, 0, width, height)
  context.fillStyle = '#e63946'
  context.beginPath()
  context.arc(width / 2, height / 2, Math.min(width, height) * 0.28, 0, Math.PI * 2)
  context.fill()
  context.fillStyle = '#f1faee'
  context.font = `${Math.round(height * 0.12)}px sans-serif`
  context.textAlign = 'center'
  context.fillText('SAMPLE', width / 2, height * 0.9)
  return canvas
}

function circleCoverage(result: SegmentResult, width: number, height: number): number {
  const mask = result.masks[0]
  const radius = Math.min(width, height) * 0.28
  const cx = width / 2
  const cy = height / 2
  let inside = 0
  let total = 0
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const inCircle = (x - cx) ** 2 + (y - cy) ** 2 <= radius * radius
      if (!inCircle) continue
      total++
      if (mask.alpha[y * width + x] > 0) inside++
    }
  }
  return total === 0 ? 0 : inside / total
}

export default function StickerPoc() {
  const engineRef = useRef<StickerEngineClient | null>(null)
  const [engine, setEngine] = useState<EngineReady | null>(null)
  const [source, setSource] = useState<ImageBitmap | null>(null)
  const [encoded, setEncoded] = useState<EncodedImage | null>(null)
  const [points, setPoints] = useState<StickerPoint[]>([])
  const [result, setResult] = useState<SegmentResult | null>(null)
  const [timings, setTimings] = useState<Timing[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<PocReport | null>(null)
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const addTiming = useCallback((label: string, ms: number) => {
    setTimings((current) => [...current.filter((item) => item.label !== label), { label, ms }])
  }, [])

  const paint = useCallback(
    (bitmap: ImageBitmap | null, mask: SegmentResult | null, dots: StickerPoint[]) => {
      const base = baseCanvasRef.current
      const overlay = overlayCanvasRef.current
      if (!base || !overlay) return
      if (bitmap) {
        base.width = bitmap.width
        base.height = bitmap.height
        overlay.width = bitmap.width
        overlay.height = bitmap.height
        const baseContext = base.getContext('2d')
        const overlayContext = overlay.getContext('2d')
        if (!baseContext || !overlayContext) return
        baseContext.clearRect(0, 0, base.width, base.height)
        baseContext.drawImage(bitmap, 0, 0)
        overlayContext.clearRect(0, 0, overlay.width, overlay.height)
        if (mask) {
          const best = mask.masks[0]
          const imageData = new ImageData(best.width, best.height)
          for (let i = 0; i < best.alpha.length; i++) {
            imageData.data[i * 4] = 120
            imageData.data[i * 4 + 1] = 220
            imageData.data[i * 4 + 2] = 255
            imageData.data[i * 4 + 3] = best.alpha[i] > 0 ? 110 : 0
          }
          const temp = document.createElement('canvas')
          temp.width = best.width
          temp.height = best.height
          temp.getContext('2d')?.putImageData(imageData, 0, 0)
          overlayContext.drawImage(temp, 0, 0)
        }
        for (const dot of dots) {
          overlayContext.beginPath()
          overlayContext.arc(dot.x, dot.y, 8, 0, Math.PI * 2)
          overlayContext.fillStyle = dot.label === 1 ? '#22c55e' : '#ef4444'
          overlayContext.fill()
          overlayContext.lineWidth = 2
          overlayContext.strokeStyle = '#ffffff'
          overlayContext.stroke()
        }
      }
    },
    [],
  )

  const ensureEngine = useCallback(async () => {
    if (!engineRef.current) engineRef.current = new StickerEngineClient()
    if (engine) return engineRef.current
    const started = performance.now()
    const ready = await engineRef.current.init()
    addTiming('模型加载', ready.loadMs || Math.round(performance.now() - started))
    setEngine(ready)
    return engineRef.current
  }, [engine, addTiming])

  const encode = useCallback(
    async (bitmap: ImageBitmap) => {
      const client = await ensureEngine()
      const imageId = `poc-${Date.now()}`
      const started = performance.now()
      const next = await client.encode(imageId, bitmap)
      addTiming('编码', next.encodeMs || Math.round(performance.now() - started))
      setEncoded(next)
      setResult(null)
      setPoints([])
      return next
    },
    [ensureEngine, addTiming],
  )

  const runSegment = useCallback(
    async (dots: StickerPoint[]) => {
      if (!encoded) return null
      const client = await ensureEngine()
      setBusy('分割中…')
      try {
        const next = await client.segment(encoded.imageId, dots)
        addTiming('单次点击', next.segmentMs)
        setResult(next)
        const coverage = source ? circleCoverage(next, source.width, source.height) : null
        setReport({
          engine,
          encode: encoded,
          segment: next,
          coverage,
          timings: [...timings, { label: '单次点击', ms: next.segmentMs }],
        })
        return next
      } finally {
        setBusy(null)
      }
    },
    [encoded, ensureEngine, source, engine, timings, addTiming],
  )

  const loadBitmap = useCallback(
    async (bitmap: ImageBitmap) => {
      const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
      const resized =
        scale < 1
          ? await createImageBitmap(bitmap, {
              resizeWidth: Math.round(bitmap.width * scale),
              resizeHeight: Math.round(bitmap.height * scale),
              resizeQuality: 'high',
            })
          : bitmap
      // encode() 会把 bitmap transfer 给 worker（源对象随即 detached），
      // 预览/点击重绘需要一直可用的位图，所以复制一份再转移。
      setSource(resized)
      paint(resized, null, [])
      const next = await encode(await createImageBitmap(resized))
      return next
    },
    [encode, paint, addTiming],
  )

  const handleFile = useCallback(
    async (file: File) => {
      setError(null)
      try {
        await loadBitmap(await createImageBitmap(file))
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    },
    [loadBitmap],
  )

  const handleCanvasClick = useCallback(
    async (event: MouseEvent<HTMLCanvasElement>) => {
      if (!encoded || !source || busy) return
      const rect = event.currentTarget.getBoundingClientRect()
      const x = Math.round(((event.clientX - rect.left) / rect.width) * source.width)
      const y = Math.round(((event.clientY - rect.top) / rect.height) * source.height)
      const dot: StickerPoint = { x, y, label: event.shiftKey ? 0 : 1 }
      const dots = [...points, dot]
      setPoints(dots)
      paint(source, result, dots)
      try {
        await runSegment(dots)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    },
    [encoded, source, busy, points, result, paint, runSegment],
  )

  // Automated probe used by the headless smoke test: ?auto=1
  useEffect(() => {
    const auto = new URLSearchParams(window.location.search).get('auto')
    if (!auto || autoProbeStarted) return
    autoProbeStarted = true
    const client = new StickerEngineClient()
    let cancelled = false
    let finished = false
    const run = async () => {
      try {
        setBusy('自动探测中…')
        const threadsParam = new URLSearchParams(window.location.search).get('threads')
        const threads = threadsParam
          ? Math.max(1, Number(threadsParam) || 1)
          : typeof window !== 'undefined' && window.crossOriginIsolated
            ? Math.min(8, navigator.hardwareConcurrency || 1)
            : 1
        const ready = await client.init({
          dtype: new URLSearchParams(window.location.search).get('dtype') === 'fp16' ? 'fp16' : 'q8',
          backend:
            new URLSearchParams(window.location.search).get('backend') === 'webgpu' ? 'webgpu' : undefined,
          modelId: new URLSearchParams(window.location.search).get('model') ?? undefined,
          threads,
        })
        const probeCanvas = drawProbeCanvas(PROBE_SIZE, PROBE_SIZE)
        const bitmap = await createImageBitmap(probeCanvas)
        const encoded = await client.encode(`poc-${Date.now()}`, await createImageBitmap(probeCanvas))
        const dots: StickerPoint[] = [{ x: PROBE_SIZE / 2, y: PROBE_SIZE / 2, label: 1 }]
        const segmented = await client.segment(encoded.imageId, dots)
        if (cancelled) return
        finished = true
        setEngine(ready)
        setSource(bitmap)
        setEncoded(encoded)
        setPoints(dots)
        setResult(segmented)
        paint(bitmap, segmented, dots)
        const summary = {
          backend: ready.backend,
          dtype: ready.dtype,
          loadMs: ready.loadMs,
          encodeMs: encoded.encodeMs,
          segmentMs: segmented.segmentMs,
          score: segmented.masks[0]?.score ?? 0,
          coverage: circleCoverage(segmented, PROBE_SIZE, PROBE_SIZE),
          totalMs: ready.loadMs + encoded.encodeMs + segmented.segmentMs,
        }
        setReport({
          engine: ready,
          encode: encoded,
          segment: segmented,
          coverage: summary.coverage,
          timings: [
            { label: '模型加载', ms: ready.loadMs },
            { label: '编码', ms: encoded.encodeMs },
            { label: '单次点击', ms: segmented.segmentMs },
          ],
        })
        document.title = `POC ${JSON.stringify(summary)}`
        const sink = document.createElement('pre')
        sink.id = 'poc-result'
        sink.textContent = JSON.stringify(summary)
        document.body.appendChild(sink)
      } catch (cause) {
        if (cancelled) return
        finished = true
        const message = cause instanceof Error ? cause.message : String(cause)
        setError(message)
        document.title = `POC_ERROR ${message}`
      } finally {
        if (!cancelled) setBusy(null)
      }
    }
    void run()
    return () => {
      cancelled = true
      client.dispose()
      if (!finished) autoProbeStarted = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(
    () => () => {
      engineRef.current?.dispose()
      engineRef.current = null
    },
    [],
  )

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <MousePointerClick className="h-5 w-5" /> 贴纸引擎 POC（点击主体生成蒙版）
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="file"
              accept="image/*"
              className="text-sm"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void handleFile(file)
              }}
            />
            <Button variant="outline" onClick={() => void ensureEngine()} disabled={Boolean(engine) || Boolean(busy)}>
              初始化引擎
            </Button>
            <Button
              disabled={!encoded || points.length === 0 || Boolean(busy)}
              onClick={() => void runSegment(points)}
            >
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
              重新分割
            </Button>
            {source && (
              <span className="text-sm text-muted-foreground">
                {source.width}×{source.height} · {points.length} 点
              </span>
            )}
          </div>

          {error && <p className="rounded bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          {engine && (
            <p className="text-sm text-muted-foreground">
              后端 {engine.backend}
              {engine.fallback ? '（已降级）' : ''} · dtype {engine.dtype} · 载入 {engine.loadMs}ms
            </p>
          )}

          <div className="relative inline-block max-w-full">
            <canvas ref={baseCanvasRef} className="block max-w-full rounded border" />
            <canvas
              ref={overlayCanvasRef}
              onClick={(event) => void handleCanvasClick(event)}
              className="absolute inset-0 block h-full w-full cursor-crosshair"
            />
          </div>

          {timings.length > 0 && (
            <ul className="text-sm">
              {timings.map((timing) => (
                <li key={timing.label}>
                  {timing.label}: <strong>{timing.ms}ms</strong>
                </li>
              ))}
            </ul>
          )}

          {result && (
            <div className="space-y-1 text-sm">
              <p>
                最佳分数 {result.masks[0]?.score.toFixed(3)} · 候选 {result.masks.length} 个 · 蒙版{' '}
                {result.masks[0]?.width}×{result.masks[0]?.height}
              </p>
              {report?.coverage != null && <p>圆心覆盖率 {(report.coverage * 100).toFixed(1)}%</p>}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
