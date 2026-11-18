import { embedJpegPictureId } from '@/lib/posterMeta'
import type { WallDoc, WallLayer } from '@/sticker/wall'

export async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.decoding = 'async'
  image.src = url
  if (image.complete && image.naturalWidth > 0) return image
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('贴纸图片加载失败'))
  })
  return image
}

const outlineCache = new Map<string, HTMLCanvasElement>()

function silhouetteOf(image: HTMLImageElement, color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, image.naturalWidth)
  canvas.height = Math.max(1, image.naturalHeight)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建 2D 画布')
  context.drawImage(image, 0, 0)
  // 用纯色填充 alpha 形状，得到主体剪影。
  context.globalCompositeOperation = 'source-in'
  context.fillStyle = color
  context.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}

function outlineOf(image: HTMLImageElement, layer: WallLayer): HTMLCanvasElement {
  const radius = Math.max(1, Math.round(layer.outline.width * (image.naturalWidth / Math.max(1, layer.width))))
  const key = `${image.src}|${layer.outline.color}|${radius}`
  const cached = outlineCache.get(key)
  if (cached) return cached

  const silhouette = silhouetteOf(image, layer.outline.color)
  const canvas = document.createElement('canvas')
  canvas.width = silhouette.width
  canvas.height = silhouette.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建 2D 画布')
  const steps = 24
  for (let i = 0; i < steps; i++) {
    const angle = (Math.PI * 2 * i) / steps
    context.drawImage(silhouette, Math.cos(angle) * radius, Math.sin(angle) * radius)
  }
  context.globalCompositeOperation = 'destination-out'
  context.drawImage(silhouette, 0, 0)
  context.globalCompositeOperation = 'source-over'
  if (outlineCache.size > 60) outlineCache.clear()
  outlineCache.set(key, canvas)
  return canvas
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',')
  const mime = /data:([^;]+)/.exec(header)?.[1] ?? 'image/jpeg'
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

/** 按图层顺序把贴纸画渲染成 JPEG，并写入 EXIF ImageUniqueID。 */
export async function renderWallJpeg(
  doc: WallDoc,
  images: Map<string, HTMLImageElement>,
  pictureId: string,
): Promise<{ blob: Blob; width: number; height: number }> {
  const canvas = document.createElement('canvas')
  canvas.width = doc.width
  canvas.height = doc.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建画布')
  context.fillStyle = doc.background
  context.fillRect(0, 0, doc.width, doc.height)
  context.imageSmoothingQuality = 'high'

  const layers = [...doc.layers].sort((left, right) => left.z - right.z)
  for (const layer of layers) {
    const image = images.get(layer.pictureId)
    if (!image) continue
    const height = layer.width / Math.max(0.01, layer.aspect)
    context.save()
    context.translate(layer.x, layer.y)
    context.rotate((layer.rotation * Math.PI) / 180)
    if (layer.outline.enabled) {
      const outline = outlineOf(image, layer)
      context.drawImage(outline, -layer.width / 2, -height / 2, layer.width, height)
    }
    context.drawImage(image, -layer.width / 2, -height / 2, layer.width, height)
    context.restore()
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92)
  const withExif = embedJpegPictureId(dataUrl, pictureId)
  return { blob: dataUrlToBlob(withExif), width: canvas.width, height: canvas.height }
}
