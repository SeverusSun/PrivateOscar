import { useEffect, useRef } from 'react'
import type { Shot } from '@/sticker/workbench'

export const DEFAULT_MASK_COLOR = '#78dcff'

function parseHexColor(hex: string): [number, number, number] {
  const raw = hex.replace('#', '').trim()
  const full = raw.length === 3 ? raw.split('').map((char) => char + char).join('') : raw
  const value = Number.parseInt(full, 16)
  if (!Number.isFinite(value)) return [120, 220, 255]
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

type Point = { x: number; y: number }

type Props = {
  shot: Shot
  disabled?: boolean
  maskColor?: string
  brushActive?: boolean
  brushSize?: number
  onPoint: (x: number, y: number, label: 0 | 1) => void
  onBrushStart?: () => boolean
  onBrush?: (from: Point, to: Point) => void
  onBrushEnd?: () => void
}

export function SegmentCanvas({
  shot,
  disabled,
  maskColor = DEFAULT_MASK_COLOR,
  brushActive = false,
  brushSize = 24,
  onPoint,
  onBrushStart,
  onBrush,
  onBrushEnd,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const strokeRef = useRef<Point | null>(null)

  const redraw = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = shot.width
    canvas.height = shot.height
    const context = canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, shot.width, shot.height)

    const mask = shot.mask?.masks[0]
    if (mask) {
      const [red, green, blue] = parseHexColor(maskColor)
      const image = context.createImageData(shot.width, shot.height)
      for (let i = 0; i < mask.alpha.length; i++) {
        image.data[i * 4] = red
        image.data[i * 4 + 1] = green
        image.data[i * 4 + 2] = blue
        image.data[i * 4 + 3] = Math.round(mask.alpha[i] * 0.35)
      }
      context.putImageData(image, 0, 0)
    }

    const radius = Math.max(5, shot.width * 0.009)
    for (const point of shot.points) {
      context.beginPath()
      context.arc(point.x, point.y, radius, 0, Math.PI * 2)
      context.fillStyle = point.label === 1 ? '#22c55e' : '#ef4444'
      context.fill()
      context.lineWidth = Math.max(1.5, radius * 0.35)
      context.strokeStyle = '#ffffff'
      context.stroke()
    }
  }

  useEffect(() => {
    redraw()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maskColor, shot, brushActive])

  const toImage = (event: React.PointerEvent<HTMLCanvasElement>): Point | null => {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = Math.round(((event.clientX - rect.left) / rect.width) * shot.width)
    const y = Math.round(((event.clientY - rect.top) / rect.height) * shot.height)
    if (x < 0 || y < 0 || x >= shot.width || y >= shot.height) return null
    return { x, y }
  }

  // 画笔拖动时直接在叠加层画圆，避免每次移动都整张重绘。
  const paintOverlay = (from: Point, to: Point) => {
    const context = canvasRef.current?.getContext('2d')
    if (!context) return
    const [red, green, blue] = parseHexColor(maskColor)
    context.save()
    context.strokeStyle = `rgba(${red}, ${green}, ${blue}, 0.35)`
    context.fillStyle = context.strokeStyle
    context.lineWidth = brushSize * 2
    context.lineCap = 'round'
    context.beginPath()
    context.moveTo(from.x, from.y)
    context.lineTo(to.x, to.y)
    context.stroke()
    context.restore()
  }

  return (
    <div className="space-y-2">
      <div className="relative inline-block max-w-full">
        <img
          src={shot.previewUrl}
          alt={shot.name}
          className="block max-h-[52vh] w-auto max-w-full rounded-lg border border-border bg-muted/40 object-contain"
        />
        <canvas
          ref={canvasRef}
          className={`absolute inset-0 h-full w-full ${disabled ? 'cursor-progress' : brushActive ? 'cursor-cell' : 'cursor-crosshair'}`}
          onPointerDown={(event) => {
            if (disabled) return
            const point = toImage(event)
            if (!point) return
            if (!brushActive) {
              onPoint(point.x, point.y, event.shiftKey ? 0 : 1)
              return
            }
            if (!onBrushStart?.()) return
            try {
              event.currentTarget.setPointerCapture(event.pointerId)
            } catch {
              // 合成指针事件（自动化测试）没有真实指针，捕获失败不影响绘制。
            }
            strokeRef.current = point
            paintOverlay(point, point)
            onBrush?.(point, point)
          }}
          onPointerMove={(event) => {
            if (disabled || !brushActive || !strokeRef.current) return
            const point = toImage(event)
            if (!point) return
            const from = strokeRef.current
            paintOverlay(from, point)
            onBrush?.(from, point)
            strokeRef.current = point
          }}
          onPointerUp={() => {
            if (!brushActive || !strokeRef.current) return
            strokeRef.current = null
            onBrushEnd?.()
            redraw()
          }}
          onPointerCancel={() => {
            if (!brushActive || !strokeRef.current) return
            strokeRef.current = null
            onBrushEnd?.()
            redraw()
          }}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {brushActive
          ? `画笔 ${brushSize}px：在画面上涂抹可把像素并入蒙版，松手算一步，可逐步撤销。`
          : '点击主体添加保留点（绿），Shift 点击添加排除点（红）。每次点选都会重新分割。'}
      </p>
    </div>
  )
}
