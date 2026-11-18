import { useEffect, useRef } from 'react'
import type { Shot } from '@/sticker/workbench'

type Props = {
  shot: Shot
  disabled?: boolean
  onPoint: (x: number, y: number, label: 0 | 1) => void
}

export function SegmentCanvas({ shot, disabled, onPoint }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = shot.width
    canvas.height = shot.height
    const context = canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, shot.width, shot.height)

    const mask = shot.mask?.masks[0]
    if (mask) {
      const image = context.createImageData(shot.width, shot.height)
      for (let i = 0; i < mask.alpha.length; i++) {
        image.data[i * 4] = 120
        image.data[i * 4 + 1] = 220
        image.data[i * 4 + 2] = 255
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
  }, [shot])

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
          className={`absolute inset-0 h-full w-full ${disabled ? 'cursor-progress' : 'cursor-crosshair'}`}
          onPointerDown={(event) => {
            if (disabled) return
            const rect = event.currentTarget.getBoundingClientRect()
            const x = Math.round(((event.clientX - rect.left) / rect.width) * shot.width)
            const y = Math.round(((event.clientY - rect.top) / rect.height) * shot.height)
            if (x < 0 || y < 0 || x >= shot.width || y >= shot.height) return
            onPoint(x, y, event.shiftKey ? 0 : 1)
          }}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        点击主体添加保留点（绿），Shift 点击添加排除点（红）。每次点选都会重新分割。
      </p>
    </div>
  )
}
