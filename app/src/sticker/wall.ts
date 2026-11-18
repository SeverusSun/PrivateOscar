export type WallPreset = 'square' | 'landscape' | 'portrait'

export type WallSize = { width: number; height: number; label: string }

export const WALL_PRESETS: Record<WallPreset, { label: string; sizes: WallSize[] }> = {
  square: {
    label: '方形',
    sizes: [
      { width: 1080, height: 1080, label: '1080 × 1080' },
      { width: 1440, height: 1440, label: '1440 × 1440' },
      { width: 2048, height: 2048, label: '2048 × 2048' },
    ],
  },
  landscape: {
    label: '横版',
    sizes: [
      { width: 1280, height: 720, label: '1280 × 720' },
      { width: 1920, height: 1080, label: '1920 × 1080' },
      { width: 2048, height: 1152, label: '2048 × 1152' },
    ],
  },
  portrait: {
    label: '立版',
    sizes: [
      { width: 1080, height: 1350, label: '1080 × 1350' },
      { width: 1080, height: 1920, label: '1080 × 1920' },
      { width: 1152, height: 2048, label: '1152 × 2048' },
    ],
  },
}

export type WallOutline = { enabled: boolean; color: string; width: number }

export type WallLayer = {
  id: string
  pictureId: string
  /** 贴纸图 URL（数据库贴纸用 /api/community/media/...，本地贴纸用 blob URL）。 */
  imageUrl: string
  /** 贴纸原始宽高比。 */
  aspect: number
  /** 画布坐标：贴纸中心点与显示宽度（画布像素）。 */
  x: number
  y: number
  width: number
  rotation: number
  z: number
  outline: WallOutline
  /** 本地生成、尚未上传的贴纸刷新页面后无法恢复。 */
  local?: boolean
}

export type WallDoc = {
  version: 1
  preset: WallPreset
  width: number
  height: number
  background: string
  layers: WallLayer[]
}

const STORAGE_KEY = 'po-sticker-wall-v1'

export function defaultWall(): WallDoc {
  const size = WALL_PRESETS.square.sizes[0]
  return {
    version: 1,
    preset: 'square',
    width: size.width,
    height: size.height,
    background: '#ffffff',
    layers: [],
  }
}

export function loadWall(): WallDoc {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaultWall()
    const parsed = JSON.parse(raw) as WallDoc
    if (parsed?.version !== 1 || !Array.isArray(parsed.layers)) return defaultWall()
    return {
      ...defaultWall(),
      ...parsed,
      // 本地贴纸的 blob URL 刷新后失效，直接丢弃这些图层。
      layers: parsed.layers.filter((layer) => !layer.local),
    }
  } catch {
    return defaultWall()
  }
}

export function saveWall(doc: WallDoc) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(doc))
  } catch {
    // 画布结构很小，超限只会出现在异常场景；保留内存状态即可。
  }
}

export function newLayer(input: {
  pictureId: string
  imageUrl: string
  aspect: number
  canvasWidth: number
  canvasHeight: number
  z: number
  local?: boolean
}): WallLayer {
  const width = Math.round(input.canvasWidth * 0.3)
  return {
    id: crypto.randomUUID().replaceAll('-', ''),
    pictureId: input.pictureId,
    imageUrl: input.imageUrl,
    aspect: input.aspect,
    x: Math.round(input.canvasWidth / 2 + (Math.random() - 0.5) * input.canvasWidth * 0.2),
    y: Math.round(input.canvasHeight / 2 + (Math.random() - 0.5) * input.canvasHeight * 0.2),
    width,
    rotation: 0,
    z: input.z,
    outline: { enabled: false, color: '#000000', width: 8 },
    local: input.local,
  }
}

export const DEFAULT_WALL_OUTLINE: WallOutline = { enabled: false, color: '#000000', width: 8 }
