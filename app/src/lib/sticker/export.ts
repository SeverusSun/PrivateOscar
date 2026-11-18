import type { SegmentResult } from '@/sticker/engine/protocol'

export type StickerOutline = {
  enabled: boolean
  color: string
  /** 描边宽度（原图像素）。 */
  width: number
}

export const DEFAULT_OUTLINE: StickerOutline = { enabled: false, color: '#000000', width: 10 }

export type StickerPng = { blob: Blob; width: number; height: number }

const MAX_EXPORT_EDGE = 2048

function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function maskAlphaCanvas(mask: SegmentResult, color?: string): HTMLCanvasElement {
  const alpha = mask.masks[0]
  const canvas = canvasOf(alpha.width, alpha.height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建 2D 画布')
  const image = context.createImageData(alpha.width, alpha.height)
  for (let i = 0; i < alpha.alpha.length; i++) {
    let r = 255
    let g = 255
    let b = 255
    if (color) {
      const parsed = color.replace('#', '')
      r = Number.parseInt(parsed.slice(0, 2), 16)
      g = Number.parseInt(parsed.slice(2, 4), 16)
      b = Number.parseInt(parsed.slice(4, 6), 16)
    }
    image.data[i * 4] = r
    image.data[i * 4 + 1] = g
    image.data[i * 4 + 2] = b
    image.data[i * 4 + 3] = alpha.alpha[i]
  }
  context.putImageData(image, 0, 0)
  return canvas
}

/** 把主体抠到透明底上（蒙版 alpha 即最终 alpha，不做整图模糊）。 */
export function cutoutCanvas(bitmap: ImageBitmap, mask: SegmentResult): HTMLCanvasElement {
  const canvas = canvasOf(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建 2D 画布')
  context.drawImage(bitmap, 0, 0)
  context.globalCompositeOperation = 'destination-in'
  context.drawImage(maskAlphaCanvas(mask), 0, 0)
  context.globalCompositeOperation = 'source-over'
  return canvas
}

function outlineCanvas(bitmap: ImageBitmap, mask: SegmentResult, outline: StickerOutline): HTMLCanvasElement {
  const silhouette = maskAlphaCanvas(mask, outline.color)
  const canvas = canvasOf(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建 2D 画布')
  // 用圆形偏移近似 alpha 膨胀，得到连续描边而不是 CSS 硬阴影。
  const steps = 24
  for (let i = 0; i < steps; i++) {
    const angle = (Math.PI * 2 * i) / steps
    context.drawImage(silhouette, Math.cos(angle) * outline.width, Math.sin(angle) * outline.width)
  }
  // 挖掉主体内部，只留外圈。
  context.globalCompositeOperation = 'destination-out'
  context.drawImage(silhouette, 0, 0)
  context.globalCompositeOperation = 'source-over'
  context.drawImage(cutoutCanvas(bitmap, mask), 0, 0)
  return canvas
}

function alphaBounds(mask: SegmentResult): { x: number; y: number; width: number; height: number } {
  const alpha = mask.masks[0]
  let minX = alpha.width
  let minY = alpha.height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < alpha.height; y++) {
    for (let x = 0; x < alpha.width; x++) {
      if (alpha.alpha[y * alpha.width + x] === 0) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < 0) return { x: 0, y: 0, width: alpha.width, height: alpha.height }
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

export async function buildStickerPng(
  bitmap: ImageBitmap,
  mask: SegmentResult,
  outline: StickerOutline = DEFAULT_OUTLINE,
): Promise<StickerPng> {
  const composed = outline.enabled && outline.width > 0
    ? outlineCanvas(bitmap, mask, outline)
    : cutoutCanvas(bitmap, mask)

  const bounds = alphaBounds(mask)
  const grow = outline.enabled ? Math.ceil(outline.width) : 0
  const pad = Math.round(Math.max(bounds.width, bounds.height) * 0.03)
  const left = Math.max(0, bounds.x - grow - pad)
  const top = Math.max(0, bounds.y - grow - pad)
  const right = Math.min(bitmap.width, bounds.x + bounds.width + grow + pad)
  const bottom = Math.min(bitmap.height, bounds.y + bounds.height + grow + pad)
  const cropWidth = Math.max(1, right - left)
  const cropHeight = Math.max(1, bottom - top)

  const scale = Math.min(1, MAX_EXPORT_EDGE / Math.max(cropWidth, cropHeight))
  const output = canvasOf(Math.max(1, Math.round(cropWidth * scale)), Math.max(1, Math.round(cropHeight * scale)))
  const context = output.getContext('2d')
  if (!context) throw new Error('无法创建 2D 画布')
  context.imageSmoothingQuality = 'high'
  context.drawImage(composed, left, top, cropWidth, cropHeight, 0, 0, output.width, output.height)

  const blob = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('导出 PNG 失败')
  return { blob, width: output.width, height: output.height }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
