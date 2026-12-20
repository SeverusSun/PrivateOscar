import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Download,
  Heart,
  Loader2,
  Maximize2,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import WallExportDialog from '@/components/sticker/WallExportDialog'
import { useCommunityAuth } from '@/lib/communityAuthContext'
import { communityApi, type CommunitySticker } from '@/lib/communityApi'
import { downloadBlob } from '@/lib/sticker/export'
import { loadImage, renderWallJpeg } from '@/lib/sticker/wallExport'
import { createUuid32 } from '@/shared/selection'
import {
  WALL_PRESETS,
  defaultWall,
  loadWall,
  newLayer,
  saveWall,
  type WallDoc,
  type WallLayer,
  type WallPreset,
} from '@/sticker/wall'
import type { StickerWorkbench } from '@/sticker/workbench'

const BACKGROUNDS = ['#ffffff', '#000000', '#f3f4f6', '#f5efe6', '#e8f0e9', '#1b4332']
const DEFAULT_LAYER_RATIO = 0.3
const MAX_OUTLINE_WIDTH = 999
const CONFIRM_TIMEOUT = 4000
const DUPLICATE_TIMEOUT = 2500

type ExportDraft = { blob: Blob; pictureId: string }
type TransformState = {
  id: string
  mode: 'rotate' | 'scale'
  angle: number
  rotation: number
  distance: number
  width: number
  cx: number
  cy: number
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function LocalStickerImage({ blob, alt }: { blob: Blob; alt: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  if (!url) return <div className="h-full w-full" />
  return <img src={url} alt={alt} className="h-full w-full object-contain" />
}

export default function StickerWallCard({ workbench }: { workbench: StickerWorkbench }) {
  const { user, openAuth } = useCommunityAuth()
  const [doc, setDoc] = useState<WallDoc>(() => loadWall())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [images, setImages] = useState<Map<string, HTMLImageElement>>(new Map())
  const [library, setLibrary] = useState<CommunitySticker[]>([])
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [libraryError, setLibraryError] = useState<string | null>(null)
  const [librarySort, setLibrarySort] = useState<'likes' | 'uses'>('likes')
  const [movieQuery, setMovieQuery] = useState('')
  const [tagQuery, setTagQuery] = useState('')
  const [panel, setPanel] = useState<'library' | 'placed'>('library')
  const [exportDraft, setExportDraft] = useState<ExportDraft | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [confirmCanvas, setConfirmCanvas] = useState<string | null>(null)
  const [pendingDuplicate, setPendingDuplicate] = useState<string | null>(null)
  const [boardWidth, setBoardWidth] = useState(0)

  const boardRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null)
  const transformRef = useRef<TransformState | null>(null)
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const duplicateTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 本地贴纸用 blob URL 放进图层；记录这些 URL，移除图层或卸载时释放。
  const localUrls = useRef<Set<string>>(new Set())

  const selected = doc.layers.find((layer) => layer.id === selectedId) ?? null

  const revokeLocalUrl = (url: string) => {
    if (!localUrls.current.has(url)) return
    URL.revokeObjectURL(url)
    localUrls.current.delete(url)
  }
  const revokeAllLocalUrls = () => {
    for (const url of localUrls.current) URL.revokeObjectURL(url)
    localUrls.current.clear()
  }

  useEffect(() => {
    const urls = localUrls.current
    return () => {
      for (const url of urls) URL.revokeObjectURL(url)
      urls.clear()
    }
  }, [])

  useEffect(() => {
    saveWall(doc)
  }, [doc])

  useEffect(() => {
    const board = boardRef.current
    if (!board) return
    const observer = new ResizeObserver(([entry]) => setBoardWidth(entry.contentRect.width))
    observer.observe(board)
    setBoardWidth(board.getBoundingClientRect().width)
    return () => observer.disconnect()
  }, [])

  // 画布里的贴纸图片（服务端 URL）刷新后重新载入
  useEffect(() => {
    let cancelled = false
    for (const layer of doc.layers) {
      if (layer.local || images.has(layer.pictureId)) continue
      void loadImage(layer.imageUrl)
        .then((image) => {
          if (cancelled) return
          setImages((previous) => new Map(previous).set(layer.pictureId, image))
        })
        .catch(() => {
          if (cancelled) return
          setDoc((previous) => ({ ...previous, layers: previous.layers.filter((item) => item.id !== layer.id) }))
        })
    }
    return () => {
      cancelled = true
    }
  }, [doc.layers, images])

  const loadLibrary = async (sort: 'likes' | 'uses' = librarySort) => {
    setLibraryLoading(true)
    setLibraryError(null)
    try {
      const response = await communityApi.stickers({
        movieTitle: movieQuery.trim() || undefined,
        tag: tagQuery.trim() || undefined,
        sort,
        page: 1,
        pageSize: 24,
      })
      setLibrary(response.items)
    } catch (cause) {
      setLibraryError(cause instanceof Error ? cause.message : '贴纸库加载失败')
    } finally {
      setLibraryLoading(false)
    }
  }

  useEffect(() => {
    void loadLibrary('likes')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const flashDuplicate = (pictureId: string) => {
    if (duplicateTimer.current) clearTimeout(duplicateTimer.current)
    setPendingDuplicate(pictureId)
    duplicateTimer.current = setTimeout(() => setPendingDuplicate(null), DUPLICATE_TIMEOUT)
  }

  const addSticker = async (options: { pictureId: string; imageUrl?: string; blob?: Blob; aspect: number; local?: boolean }) => {
    if (doc.layers.some((layer) => layer.pictureId === options.pictureId) && pendingDuplicate !== options.pictureId) {
      flashDuplicate(options.pictureId)
      toast.warning('该贴纸已经在画布上了，再次点击会再贴一张')
      return
    }
    setPendingDuplicate(null)
    // 本地刚生成的贴纸是透明 PNG：用贴纸自身的 blob 生成 URL，而不是原截图的 previewUrl。
    const blobUrl = !options.imageUrl && options.blob ? URL.createObjectURL(options.blob) : null
    const imageUrl = options.imageUrl ?? blobUrl
    if (!imageUrl) {
      toast.error('贴纸载入失败，请重试')
      return
    }
    if (blobUrl) localUrls.current.add(blobUrl)
    const layer = newLayer({
      pictureId: options.pictureId,
      imageUrl,
      aspect: options.aspect,
      canvasWidth: doc.width,
      canvasHeight: doc.height,
      z: doc.layers.reduce((max, item) => Math.max(max, item.z), 0) + 1,
      local: options.local,
    })
    try {
      if (!images.has(options.pictureId)) {
        const image = await loadImage(imageUrl)
        setImages((previous) => new Map(previous).set(options.pictureId, image))
      }
      setDoc((previous) => ({ ...previous, layers: [...previous.layers, layer] }))
      setSelectedId(layer.id)
      setPanel('placed')
    } catch {
      if (blobUrl) revokeLocalUrl(blobUrl)
      toast.error('贴纸载入失败，请重试')
    }
  }

  const updateLayer = (id: string, patch: Partial<WallLayer>) => {
    setDoc((previous) => ({
      ...previous,
      layers: previous.layers.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)),
    }))
  }

  const removeLayer = (id: string) => {
    const target = doc.layers.find((layer) => layer.id === id)
    if (target?.local) revokeLocalUrl(target.imageUrl)
    setDoc((previous) => ({ ...previous, layers: previous.layers.filter((layer) => layer.id !== id) }))
    setSelectedId((current) => (current === id ? null : current))
  }

  const resetLayerWidth = (id: string) => {
    updateLayer(id, { width: Math.round(doc.width * DEFAULT_LAYER_RATIO) })
    toast.success('已恢复默认大小')
  }

  const resetLayerRotation = (id: string) => {
    updateLayer(id, { rotation: 0 })
    toast.success('已恢复默认旋转')
  }

  const moveZ = (id: string, direction: 'up' | 'down' | 'top' | 'bottom') => {
    setDoc((previous) => {
      const layers = [...previous.layers].sort((a, b) => a.z - b.z)
      const index = layers.findIndex((layer) => layer.id === id)
      if (index < 0) return previous
      if (direction === 'up' && index < layers.length - 1) {
        ;[layers[index].z, layers[index + 1].z] = [layers[index + 1].z, layers[index].z]
      } else if (direction === 'down' && index > 0) {
        ;[layers[index].z, layers[index - 1].z] = [layers[index - 1].z, layers[index].z]
      } else if (direction === 'top') {
        layers[index].z = layers.reduce((max, layer) => Math.max(max, layer.z), 0) + 1
      } else if (direction === 'bottom') {
        const min = layers.reduce((value, layer) => Math.min(value, layer.z), Infinity)
        layers[index].z = min - 1
      }
      return { ...previous, layers }
    })
  }

  const beginDrag = (event: ReactPointerEvent<HTMLImageElement>, layer: WallLayer) => {
    event.stopPropagation()
    const board = boardRef.current
    if (!board) return
    setSelectedId(layer.id)
    const rect = board.getBoundingClientRect()
    const scale = rect.width / doc.width
    const centerX = rect.left + layer.x * scale
    const centerY = rect.top + layer.y * scale
    dragRef.current = {
      id: layer.id,
      offsetX: (event.clientX - centerX) / scale,
      offsetY: (event.clientY - centerY) / scale,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onDrag = (event: React.PointerEvent<HTMLImageElement>) => {
    const drag = dragRef.current
    const board = boardRef.current
    if (!drag || !board) return
    const rect = board.getBoundingClientRect()
    const scale = rect.width / doc.width
    const x = clamp((event.clientX - rect.left) / scale - drag.offsetX, 0, doc.width)
    const y = clamp((event.clientY - rect.top) / scale - drag.offsetY, 0, doc.height)
    updateLayer(drag.id, { x, y })
  }

  const endDrag = () => {
    dragRef.current = null
  }

  const beginTransform = (event: ReactPointerEvent<HTMLButtonElement>, layer: WallLayer, mode: 'rotate' | 'scale') => {
    event.stopPropagation()
    event.preventDefault()
    const board = boardRef.current
    if (!board) return
    setSelectedId(layer.id)
    const rect = board.getBoundingClientRect()
    const scale = rect.width / doc.width
    const cx = rect.left + layer.x * scale
    const cy = rect.top + layer.y * scale
    transformRef.current = {
      id: layer.id,
      mode,
      angle: (Math.atan2(event.clientY - cy, event.clientX - cx) * 180) / Math.PI,
      rotation: layer.rotation,
      distance: Math.hypot(event.clientX - cx, event.clientY - cy),
      width: layer.width,
      cx,
      cy,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onTransform = (event: React.PointerEvent<HTMLButtonElement>) => {
    const transform = transformRef.current
    if (!transform) return
    if (transform.mode === 'rotate') {
      const angle = (Math.atan2(event.clientY - transform.cy, event.clientX - transform.cx) * 180) / Math.PI
      let rotation = transform.rotation + angle - transform.angle
      rotation = ((rotation + 180) % 360 + 360) % 360 - 180
      updateLayer(transform.id, { rotation: Math.round(rotation) })
    } else {
      const distance = Math.hypot(event.clientX - transform.cx, event.clientY - transform.cy)
      const width = clamp(
        Math.round(transform.width * (distance / Math.max(1, transform.distance))),
        Math.round(doc.width * 0.05),
        Math.round(doc.width * 1.5),
      )
      updateLayer(transform.id, { width })
    }
  }

  const endTransform = () => {
    transformRef.current = null
  }

  const requestCanvasChange = (key: string, apply: () => void, warning: string) => {
    if (doc.layers.length === 0) {
      setConfirmCanvas(null)
      apply()
      return
    }
    if (confirmCanvas === key) {
      if (confirmTimer.current) clearTimeout(confirmTimer.current)
      setConfirmCanvas(null)
      apply()
      return
    }
    if (confirmTimer.current) clearTimeout(confirmTimer.current)
    setConfirmCanvas(key)
    confirmTimer.current = setTimeout(() => setConfirmCanvas(null), CONFIRM_TIMEOUT)
    toast.warning(warning)
  }

  const changePreset = (preset: WallPreset) => {
    const options = WALL_PRESETS[preset].sizes
    requestCanvasChange(
      `preset:${preset}`,
      () => {
        revokeAllLocalUrls()
        setDoc((previous) => ({ ...previous, preset, width: options[0].width, height: options[0].height, layers: [] }))
        setSelectedId(null)
        toast.success('已更改画布比例，画布上的贴纸已清空')
      },
      '更改画布比例会清空画布上的贴纸，请再次点击确认',
    )
  }

  const changeSize = (value: string) => {
    const [width, height] = value.split('x').map(Number)
    if (!width || !height) return
    requestCanvasChange(
      `size:${value}`,
      () => {
        revokeAllLocalUrls()
        setDoc((previous) => ({ ...previous, width, height, layers: [] }))
        setSelectedId(null)
        toast.success('已更改画布大小，画布上的贴纸已清空')
      },
      '更改画布大小会清空画布上的贴纸，请再次点击确认',
    )
  }

  const handleExport = async () => {
    const pictureId = createUuid32()
    try {
      const { blob } = await renderWallJpeg(doc, images, pictureId)
      downloadBlob(blob, `sticker-wall-${pictureId}.jpg`)
      // 导出成功后累计使用量：只统计来自贴纸库的贴纸，本地未上传的跳过。
      const usedIds = [...new Set(doc.layers.filter((layer) => !layer.local).map((layer) => layer.pictureId))]
      if (usedIds.length > 0) void communityApi.recordStickerUsage(usedIds).catch(() => undefined)
      setExportDraft({ blob, pictureId })
      setExportOpen(true)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '贴纸画导出失败')
    }
  }

  const handleUpload = async () => {
    if (!exportDraft) return
    if (!user) {
      openAuth()
      return
    }
    setUploading(true)
    try {
      await communityApi.uploadWall({
        blob: exportDraft.blob,
        pictureId: exportDraft.pictureId,
        stickerCount: doc.layers.length,
      })
      toast.success('贴纸画已上传，可在「人人奥斯卡 → 海报展示 → 贴纸画」查看')
      setExportOpen(false)
      setExportDraft(null)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '贴纸画上传失败')
    } finally {
      setUploading(false)
    }
  }

  const presetOptions = WALL_PRESETS[doc.preset].sizes
  const placedLayers = [...doc.layers].sort((a, b) => b.z - a.z)
  const screenScale = boardWidth > 0 ? boardWidth / doc.width : 0

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <span className="whitespace-nowrap text-xs text-muted-foreground">画布比例</span>
          {(Object.keys(WALL_PRESETS) as WallPreset[]).map((preset) => (
            <Button
              key={preset}
              type="button"
              size="sm"
              variant={doc.preset === preset ? 'default' : 'outline'}
              className="h-8 px-2 text-xs"
              data-preset={preset}
              onClick={() => changePreset(preset)}
            >
              {WALL_PRESETS[preset].label}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <span className="whitespace-nowrap text-xs text-muted-foreground">画布大小</span>
          {presetOptions.map((option) => {
            const value = `${option.width}x${option.height}`
            const active = doc.width === option.width && doc.height === option.height
            return (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={active ? 'default' : 'outline'}
                className="h-8 px-2 text-xs"
                data-size={value}
                onClick={() => changeSize(value)}
              >
                {option.label}
              </Button>
            )
          })}
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="wall-background" className="text-xs text-muted-foreground">
            <span className="whitespace-nowrap">底色</span>
          </Label>
          <input
            id="wall-background"
            type="color"
            value={doc.background}
            onChange={(event) => setDoc((previous) => ({ ...previous, background: event.target.value }))}
            className="h-8 w-10 rounded border"
            aria-label="画布底色"
          />
          <div className="flex items-center gap-1">
            {BACKGROUNDS.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => setDoc((previous) => ({ ...previous, background: color }))}
                aria-label={`使用底色 ${color}`}
                className={`size-5 rounded-full border ${doc.background === color ? 'border-[#007722] ring-1 ring-[#007722]' : 'border-black/10'}`}
                style={{ background: color }}
              />
            ))}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => {
            revokeAllLocalUrls()
            setDoc(defaultWall())
            setSelectedId(null)
            toast.success('已清空画布上的贴纸')
          }} disabled={doc.layers.length === 0}>
            清空画布
          </Button>
          <Button type="button" size="sm" onClick={() => void handleExport()} disabled={doc.layers.length === 0}>
            <Download className="mr-1 size-4" />
            导出贴纸墙
          </Button>
        </div>
      </div>

      {confirmCanvas && (
        <p className="text-xs font-medium text-orange-600">
          ⚠ 更改画布比例或大小会清空画布上的贴纸，请再次点击同一选项确认
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-2">
          <div
            ref={boardRef}
            className="relative mx-auto w-full overflow-hidden rounded-lg border bg-white shadow-sm"
            style={{ aspectRatio: `${doc.width} / ${doc.height}`, background: doc.background }}
            onPointerDown={() => setSelectedId(null)}
          >
            {doc.layers.length === 0 && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-muted-foreground">
                从右侧贴纸库选择贴纸放入画布，也可以先把刚生成的贴纸加进来。
              </div>
            )}
            {[...doc.layers].sort((a, b) => a.z - b.z).map((layer) => {
              const outlinePx = layer.outline.enabled ? Math.max(0.5, layer.outline.width * screenScale) : 0
              return (
                <img
                  key={layer.id}
                  src={layer.imageUrl}
                  alt=""
                  draggable={false}
                  className={`absolute cursor-move select-none touch-none ${selectedId === layer.id ? 'outline outline-2 outline-offset-2 outline-[#007722]' : ''}`}
                  style={{
                    left: `${(layer.x / doc.width) * 100}%`,
                    top: `${(layer.y / doc.height) * 100}%`,
                    width: `${(layer.width / doc.width) * 100}%`,
                    transform: `translate(-50%, -50%) rotate(${layer.rotation}deg)`,
                    zIndex: layer.z,
                    filter: outlinePx > 0 ? outlineFilter(layer.outline.color, outlinePx) : undefined,
                  }}
                  onPointerDown={(event) => beginDrag(event, layer)}
                  onPointerMove={onDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                />
              )
            })}
            {selected && (
              <div
                className="pointer-events-none absolute"
                style={{
                  left: `${(selected.x / doc.width) * 100}%`,
                  top: `${(selected.y / doc.height) * 100}%`,
                  width: `${(selected.width / doc.width) * 100}%`,
                  aspectRatio: `${selected.aspect}`,
                  transform: `translate(-50%, -50%) rotate(${selected.rotation}deg)`,
                  zIndex: 9999,
                }}
              >
                <div className="absolute inset-0 border border-[#007722]/60" />
                <button
                  type="button"
                  className="pointer-events-auto absolute -left-3 -top-3 flex size-7 touch-none items-center justify-center rounded-full border bg-white text-[#007722] shadow"
                  aria-label="旋转贴纸"
                  onPointerDown={(event) => beginTransform(event, selected, 'rotate')}
                  onPointerMove={onTransform}
                  onPointerUp={endTransform}
                  onPointerCancel={endTransform}
                  onClick={(event) => event.stopPropagation()}
                >
                  <RotateCw className="size-3.5" />
                </button>
                <button
                  type="button"
                  className="pointer-events-auto absolute -bottom-3 -right-3 flex size-7 touch-none items-center justify-center rounded-full border bg-white text-[#007722] shadow"
                  aria-label="缩放贴纸"
                  onPointerDown={(event) => beginTransform(event, selected, 'scale')}
                  onPointerMove={onTransform}
                  onPointerUp={endTransform}
                  onPointerCancel={endTransform}
                  onClick={(event) => event.stopPropagation()}
                >
                  <Maximize2 className="size-3.5" />
                </button>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            画布 {doc.width} × {doc.height} · 贴纸 {doc.layers.length} 张。拖动贴纸调整位置，选中后用左上角按钮旋转、右下角按钮缩放。
          </p>
        </div>

        <div className="space-y-3">
          <div className="rounded-lg border p-3">
            {selected ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">选中的贴纸</p>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8"
                      onClick={() => resetLayerWidth(selected.id)}
                      aria-label="恢复默认大小"
                      title="恢复默认大小"
                    >
                      <Maximize2 className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8"
                      onClick={() => resetLayerRotation(selected.id)}
                      aria-label="恢复默认旋转"
                      title="恢复默认旋转"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8 text-destructive"
                      onClick={() => removeLayer(selected.id)}
                      aria-label="从画布移除"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <Label>大小</Label>
                    <span className="tabular-nums text-muted-foreground">{Math.round((selected.width / doc.width) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    value={Math.round((selected.width / doc.width) * 100)}
                    onChange={(event) => updateLayer(selected.id, { width: Math.round((Number(event.target.value) / 100) * doc.width) })}
                    className="w-full accent-[#007722]"
                    aria-label="贴纸大小"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <Label>旋转</Label>
                    <span className="tabular-nums text-muted-foreground">{selected.rotation}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={selected.rotation}
                    onChange={(event) => updateLayer(selected.id, { rotation: Number(event.target.value) })}
                    className="w-full accent-[#007722]"
                    aria-label="贴纸旋转"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      checked={selected.outline.enabled}
                      onChange={(event) =>
                        updateLayer(selected.id, { outline: { ...selected.outline, enabled: event.target.checked } })
                      }
                    />
                    描边
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={selected.outline.color}
                      onChange={(event) =>
                        updateLayer(selected.id, { outline: { ...selected.outline, color: event.target.value } })
                      }
                      className="h-7 w-9 rounded border"
                      aria-label="描边颜色"
                    />
                    <Input
                      type="number"
                      min={1}
                      max={MAX_OUTLINE_WIDTH}
                      value={selected.outline.width}
                      onChange={(event) =>
                        updateLayer(selected.id, {
                          outline: {
                            ...selected.outline,
                            width: clamp(Math.round(Number(event.target.value) || 1), 1, MAX_OUTLINE_WIDTH),
                          },
                        })
                      }
                      className="h-7 w-20"
                      aria-label="描边宽度"
                    />
                    <span className="text-xs text-muted-foreground">px（画布）</span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <Button type="button" size="sm" variant="outline" onClick={() => moveZ(selected.id, 'up')}>
                    <ChevronUp className="size-3.5" /> 上移一层
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => moveZ(selected.id, 'down')}>
                    <ChevronDown className="size-3.5" /> 下移一层
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => moveZ(selected.id, 'top')}>
                    置于顶层
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => moveZ(selected.id, 'bottom')}>
                    置于底层
                  </Button>
                </div>
              </div>
            ) : (
              <p className="py-6 text-center text-xs text-muted-foreground">点击画布上的贴纸，可调整大小、旋转、描边与层级。</p>
            )}
          </div>

          <div className="rounded-lg border">
            <div className="flex border-b">
              <button
                type="button"
                onClick={() => setPanel('library')}
                className={`flex-1 px-3 py-2 text-sm ${panel === 'library' ? 'border-b-2 border-[#007722] font-medium text-[#007722]' : 'text-muted-foreground'}`}
              >
                贴纸库
              </button>
              <button
                type="button"
                onClick={() => setPanel('placed')}
                className={`flex-1 px-3 py-2 text-sm ${panel === 'placed' ? 'border-b-2 border-[#007722] font-medium text-[#007722]' : 'text-muted-foreground'}`}
              >
                已贴贴纸 {doc.layers.length}
              </button>
            </div>

            {panel === 'placed' ? (
              <div className="max-h-80 space-y-1.5 overflow-y-auto p-2">
                {placedLayers.length === 0 && <p className="p-2 text-xs text-muted-foreground">画布上还没有贴纸。</p>}
                {placedLayers.map((layer) => (
                  <div
                    key={layer.id}
                    className={`flex items-center gap-2 rounded border p-1.5 ${selectedId === layer.id ? 'border-[#007722] bg-[#007722]/5' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(layer.id)}
                      className="size-10 shrink-0 overflow-hidden rounded bg-muted/40 p-0.5"
                      aria-label="选中画布上的贴纸"
                    >
                      <img src={layer.imageUrl} alt="" className="h-full w-full object-contain" />
                    </button>
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="truncate">贴纸 {layer.pictureId.slice(0, 8)}…</p>
                      <p className="text-muted-foreground">
                        {Math.round((layer.width / doc.width) * 100)}% · {layer.rotation}° · 第 {layer.z} 层
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7 text-destructive"
                      onClick={() => removeLayer(layer.id)}
                      aria-label="从已贴贴纸中移除"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2 p-2">
                <div className="space-y-2">
                  <Input
                    value={movieQuery}
                    onChange={(event) => setMovieQuery(event.target.value)}
                    placeholder="按电影名筛选"
                    className="h-8"
                    aria-label="按电影名筛选贴纸"
                  />
                  <div className="flex gap-2">
                    <Input
                      value={tagQuery}
                      onChange={(event) => setTagQuery(event.target.value)}
                      placeholder="按 tag 筛选"
                      className="h-8"
                      aria-label="按 tag 筛选贴纸"
                    />
                    <Button type="button" size="sm" onClick={() => void loadLibrary()}>
                      筛选
                    </Button>
                  </div>
                </div>

                {workbench.shots.some((shot) => shot.sticker) && (
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">刚生成的贴纸（未上传）</p>
                    <div className="flex flex-wrap gap-1.5">
                      {workbench.shots
                        .filter((shot) => shot.sticker)
                        .map((shot) => (
                          <button
                            key={shot.id}
                            type="button"
                            title={shot.name}
                            onClick={() =>
                              void addSticker({
                                pictureId: `local-${shot.id}`,
                                blob: shot.sticker!.blob,
                                aspect: shot.sticker!.width / shot.sticker!.height,
                                local: true,
                              })
                            }
                            className={`size-12 rounded border bg-muted/40 p-0.5 ${pendingDuplicate === `local-${shot.id}` ? 'border-orange-500 ring-1 ring-orange-500' : ''}`}
                          >
                            <LocalStickerImage blob={shot.sticker!.blob} alt={shot.name} />
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-muted-foreground">贴纸库</p>
                    <div className="flex items-center gap-1">
                      {(['likes', 'uses'] as const).map((option) => (
                        <button
                          key={option}
                          type="button"
                          onClick={() => { setLibrarySort(option); void loadLibrary(option) }}
                          className={`rounded px-2 py-0.5 text-xs ${librarySort === option ? 'bg-[#007722] text-white' : 'text-muted-foreground hover:text-foreground'}`}
                          aria-pressed={librarySort === option}
                        >
                          {option === 'likes' ? '按点赞量' : '按使用量'}
                        </button>
                      ))}
                    </div>
                  </div>
                  {libraryLoading && (
                    <p className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Loader2 className="size-3 animate-spin" /> 加载中…
                    </p>
                  )}
                  {libraryError && <p className="text-xs text-destructive">{libraryError}</p>}
                  {!libraryLoading && !libraryError && library.length === 0 && (
                    <p className="text-xs text-muted-foreground">还没有贴纸，试试先上传一张。</p>
                  )}
                  <div className="grid max-h-64 grid-cols-4 gap-1.5 overflow-y-auto">
                    {library.map((sticker) => (
                      <button
                        key={sticker.pictureId}
                        type="button"
                        onClick={() =>
                          void addSticker({
                            pictureId: sticker.pictureId,
                            imageUrl: sticker.imageUrl,
                            aspect: sticker.width / sticker.height,
                          })
                        }
                        className={`aspect-square overflow-hidden rounded border bg-[repeating-conic-gradient(#e5e7eb_0_25%,#ffffff_0_50%)] bg-[length:10px_10px] p-0.5 ${pendingDuplicate === sticker.pictureId ? 'border-orange-500 ring-1 ring-orange-500' : ''}`}
                        title={`${sticker.movieTitle ?? '未关联电影'} · 用过 ${sticker.useCount} 次`}
                      >
                        <img src={sticker.thumbnailUrl} alt={sticker.movieTitle ?? '贴纸'} className="h-full w-full object-contain" loading="lazy" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
        <p className="flex items-center gap-1">
          <Heart className="size-3.5" /> 上传后其他影迷可以给贴纸画点赞；你也可以稍后在「人人奥斯卡」删除自己的贴纸画。
        </p>
        <p className="mt-1">贴纸画与关联信息默认公开；不上传时只保留在本机浏览器里。</p>
      </div>

      <WallExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        pictureId={exportDraft?.pictureId ?? null}
        uploading={uploading}
        onUpload={() => void handleUpload()}
      />
    </div>
  )
}

function outlineFilter(color: string, radius: number): string {
  const offsets: Array<[number, number]> = [
    [radius, 0],
    [-radius, 0],
    [0, radius],
    [0, -radius],
    [radius * 0.7, radius * 0.7],
    [-radius * 0.7, radius * 0.7],
    [radius * 0.7, -radius * 0.7],
    [-radius * 0.7, -radius * 0.7],
  ]
  return offsets.map(([x, y]) => `drop-shadow(${x.toFixed(3)}px ${y.toFixed(3)}px 0 ${color})`).join(' ')
}
