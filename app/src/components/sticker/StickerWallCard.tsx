import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ChevronDown, ChevronUp, Download, Heart, Loader2, RotateCcw, Trash2, Upload } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { communityApi, type CommunitySticker } from '@/lib/communityApi'
import { useCommunityAuth } from '@/lib/communityAuthContext'
import { downloadBlob } from '@/lib/sticker/export'
import { loadImage, renderWallJpeg } from '@/lib/sticker/wallExport'
import { createUuid32 } from '@/shared/selection'
import { defaultWall, loadWall, newLayer, saveWall, WALL_PRESETS, type WallDoc, type WallLayer, type WallPreset } from '@/sticker/wall'
import type { StickerWorkbench } from '@/sticker/workbench'

const selectClass = 'h-9 min-w-0 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'

type ExportDraft = { blob: Blob; pictureId: string }

function LocalStickerImage({ blob, alt }: { blob: Blob; alt: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return url ? <img src={url} alt={alt} className="size-full object-contain" /> : null
}

export default function StickerWallCard({ workbench }: { workbench: StickerWorkbench }) {
  const { user, openAuth } = useCommunityAuth()
  const [doc, setDoc] = useState<WallDoc>(() => loadWall())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [images, setImages] = useState<Map<string, HTMLImageElement>>(new Map())
  const [library, setLibrary] = useState<CommunitySticker[]>([])
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [libraryError, setLibraryError] = useState<string | null>(null)
  const [movieQuery, setMovieQuery] = useState('')
  const [tagQuery, setTagQuery] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportDraft, setExportDraft] = useState<ExportDraft | null>(null)
  const [uploading, setUploading] = useState(false)
  const boardRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null)

  const selected = doc.layers.find((layer) => layer.id === selectedId) ?? null

  useEffect(() => { saveWall(doc) }, [doc])

  // 恢复画布时把贴纸图片重新载入内存。
  useEffect(() => {
    let cancelled = false
    void (async () => {
      for (const layer of doc.layers) {
        if (images.has(layer.pictureId)) continue
        try {
          const image = await loadImage(layer.imageUrl)
          if (cancelled) return
          setImages((map) => new Map(map).set(layer.pictureId, image))
        } catch {
          if (!cancelled) setDoc((current) => ({ ...current, layers: current.layers.filter((item) => item.id !== layer.id) }))
        }
      }
    })()
    return () => { cancelled = true }
    // 仅在首次挂载时恢复，后续新增图层由 addSticker 负责载图。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const loadLibrary = useCallback(async () => {
    setLibraryLoading(true)
    setLibraryError(null)
    try {
      const result = await communityApi.stickers({
        movieTitle: movieQuery.trim() || undefined,
        tag: tagQuery.trim() || undefined,
        sort: 'likes',
        page: 1,
        pageSize: 24,
      })
      setLibrary(result.items)
    } catch (cause) {
      setLibraryError(cause instanceof Error ? cause.message : '贴纸库加载失败')
    } finally {
      setLibraryLoading(false)
    }
  }, [movieQuery, tagQuery])

  useEffect(() => { void loadLibrary() }, [loadLibrary])

  const localStickers = useMemo(
    () => workbench.shots.flatMap((shot) => {
      if (!shot.sticker) return []
      const { blob, width, height } = shot.sticker
      return [{
        key: `local-${shot.id}`,
        pictureId: shot.pictureId ?? `local-${shot.id}`,
        blob,
        aspect: width / Math.max(1, height),
        label: shot.name,
        local: true,
      }]
    }),
    [workbench.shots],
  )

  async function addSticker(input: { pictureId: string; imageUrl?: string; aspect: number; local?: boolean; blob?: Blob }) {
    try {
      const url = input.blob ? URL.createObjectURL(input.blob) : input.imageUrl
      if (!url) throw new Error('缺少贴纸图片')
      let image = images.get(input.pictureId)
      if (!image) {
        image = await loadImage(url)
        setImages((map) => new Map(map).set(input.pictureId, image as HTMLImageElement))
      }
      const z = doc.layers.reduce((max, layer) => Math.max(max, layer.z), 0) + 1
      const layer = newLayer({
        pictureId: input.pictureId,
        imageUrl: url,
        aspect: input.aspect,
        canvasWidth: doc.width,
        canvasHeight: doc.height,
        z,
        local: input.local,
      })
      setDoc((current) => ({ ...current, layers: [...current.layers, layer] }))
      setSelectedId(layer.id)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '添加贴纸失败')
    }
  }

  function updateLayer(id: string, patch: Partial<WallLayer>) {
    setDoc((current) => ({ ...current, layers: current.layers.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)) }))
  }

  function removeLayer(id: string) {
    setDoc((current) => ({ ...current, layers: current.layers.filter((layer) => layer.id !== id) }))
    setSelectedId((current) => (current === id ? null : current))
  }

  function moveLayer(id: string, direction: 'front' | 'back' | 'top' | 'bottom') {
    setDoc((current) => {
      const layers = [...current.layers]
      const index = layers.findIndex((layer) => layer.id === id)
      if (index < 0) return current
      const layer = layers[index]
      if (direction === 'front' || direction === 'back') {
        const step = direction === 'front' ? 1 : -1
        const target = layers.find((item) => item.z === layer.z + step)
        if (target) {
          const z = layer.z
          layer.z = target.z
          target.z = z
        }
      } else {
        const max = layers.reduce((value, item) => Math.max(value, item.z), 0)
        const min = layers.reduce((value, item) => Math.min(value, item.z), 0)
        layer.z = direction === 'top' ? max + 1 : min - 1
      }
      return { ...current, layers: layers.map((item) => ({ ...item })) }
    })
  }

  function beginDrag(event: React.PointerEvent<HTMLImageElement>, layer: WallLayer) {
    event.preventDefault()
    event.stopPropagation()
    const board = boardRef.current
    if (!board) return
    const rect = board.getBoundingClientRect()
    const boardScale = rect.width / doc.width
    const pointerX = (event.clientX - rect.left) / boardScale
    const pointerY = (event.clientY - rect.top) / boardScale
    dragRef.current = { id: layer.id, offsetX: pointerX - layer.x, offsetY: pointerY - layer.y }
    setSelectedId(layer.id)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onDrag(event: React.PointerEvent<HTMLImageElement>) {
    const drag = dragRef.current
    const board = boardRef.current
    if (!drag || !board) return
    const rect = board.getBoundingClientRect()
    const boardScale = rect.width / doc.width
    const x = Math.round((event.clientX - rect.left) / boardScale - drag.offsetX)
    const y = Math.round((event.clientY - rect.top) / boardScale - drag.offsetY)
    updateLayer(drag.id, {
      x: Math.max(0, Math.min(doc.width, x)),
      y: Math.max(0, Math.min(doc.height, y)),
    })
  }

  function endDrag() {
    dragRef.current = null
  }

  function changePreset(preset: WallPreset) {
    const size = WALL_PRESETS[preset].sizes[0]
    setDoc((current) => ({ ...current, preset, width: size.width, height: size.height }))
  }

  async function handleExport() {
    if (doc.layers.length === 0) {
      toast.error('画布还是空的，先添加几张贴纸')
      return
    }
    setExporting(true)
    try {
      const pictureId = createUuid32()
      const result = await renderWallJpeg(doc, images, pictureId)
      downloadBlob(result.blob, `sticker-wall-${pictureId}.jpg`)
      setExportDraft({ blob: result.blob, pictureId })
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '导出贴纸画失败')
    } finally {
      setExporting(false)
    }
  }

  async function handleUpload() {
    if (!exportDraft) return
    if (!user) {
      openAuth()
      return
    }
    setUploading(true)
    try {
      await communityApi.uploadWall({ blob: exportDraft.blob, pictureId: exportDraft.pictureId, stickerCount: doc.layers.length })
      toast.success('贴纸画已上传到人人奥斯卡')
      setExportDraft(null)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '上传贴纸画失败'
      if (message.includes('请先登录')) openAuth()
      toast.error(message)
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor="wall-preset">画布比例</Label>
          <select
            id="wall-preset"
            className={selectClass}
            value={doc.preset}
            onChange={(event) => changePreset(event.target.value as WallPreset)}
          >
            {(Object.keys(WALL_PRESETS) as WallPreset[]).map((preset) => (
              <option key={preset} value={preset}>{WALL_PRESETS[preset].label}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="wall-size">画布大小</Label>
          <select
            id="wall-size"
            className={selectClass}
            value={`${doc.width}x${doc.height}`}
            onChange={(event) => {
              const [width, height] = event.target.value.split('x').map(Number)
              setDoc((current) => ({ ...current, width, height }))
            }}
          >
            {WALL_PRESETS[doc.preset].sizes.map((size) => (
              <option key={size.label} value={`${size.width}x${size.height}`}>{size.label}</option>
            ))}
          </select>
        </div>
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="outline" onClick={() => { setDoc(defaultWall()); setSelectedId(null) }}>
            <RotateCcw className="size-4" />
            清空画布
          </Button>
          <Button type="button" onClick={() => void handleExport()} disabled={exporting}>
            {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            导出贴纸墙
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-2">
          <div
            ref={boardRef}
            className="relative w-full overflow-hidden rounded-lg border shadow-inner"
            style={{ aspectRatio: `${doc.width} / ${doc.height}`, background: doc.background }}
            onPointerDown={() => setSelectedId(null)}
          >
            {doc.layers.map((layer) => (
              <img
                key={layer.id}
                src={layer.imageUrl}
                alt=""
                draggable={false}
                onPointerDown={(event) => beginDrag(event, layer)}
                onPointerMove={onDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                className={`absolute cursor-move touch-none select-none ${selectedId === layer.id ? 'ring-2 ring-[#007722] ring-offset-1' : ''}`}
                style={{
                  left: `${(layer.x / doc.width) * 100}%`,
                  top: `${(layer.y / doc.height) * 100}%`,
                  width: `${(layer.width / doc.width) * 100}%`,
                  transform: `translate(-50%, -50%) rotate(${layer.rotation}deg)`,
                  zIndex: layer.z,
                  filter: layer.outline.enabled
                    ? `drop-shadow(1px 0 0 ${layer.outline.color}) drop-shadow(-1px 0 0 ${layer.outline.color}) drop-shadow(0 1px 0 ${layer.outline.color}) drop-shadow(0 -1px 0 ${layer.outline.color})`
                    : undefined,
                }}
              />
            ))}
            {doc.layers.length === 0 && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
                从下方贴纸库里点一张贴纸，它会出现在画布中央，拖到想要的位置。
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            画布 {doc.width} × {doc.height} · 贴纸 {doc.layers.length} 张。拖动贴纸调整位置，右侧面板调大小、旋转与描边。
          </p>
        </div>

        <div className="space-y-3">
          {selected ? (
            <div className="space-y-3 rounded-lg border p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">选中的贴纸</span>
                <Button type="button" size="icon" variant="ghost" onClick={() => removeLayer(selected.id)} aria-label="删除贴纸">
                  <Trash2 className="size-4" />
                </Button>
              </div>
              <div className="space-y-1">
                <Label htmlFor="wall-scale">大小 {Math.round((selected.width / doc.width) * 100)}%</Label>
                <input
                  id="wall-scale"
                  type="range"
                  min={5}
                  max={100}
                  value={Math.round((selected.width / doc.width) * 100)}
                  onChange={(event) => {
                    const width = Math.round((Number(event.target.value) / 100) * doc.width)
                    updateLayer(selected.id, { width })
                  }}
                  className="w-full"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wall-rotate">旋转 {Math.round(selected.rotation)}°</Label>
                <input
                  id="wall-rotate"
                  type="range"
                  min={-180}
                  max={180}
                  value={Math.round(selected.rotation)}
                  onChange={(event) => updateLayer(selected.id, { rotation: Number(event.target.value) })}
                  className="w-full"
                />
              </div>
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selected.outline.enabled}
                    onChange={(event) => updateLayer(selected.id, { outline: { ...selected.outline, enabled: event.target.checked } })}
                  />
                  描边
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={selected.outline.color}
                    onChange={(event) => updateLayer(selected.id, { outline: { ...selected.outline, color: event.target.value } })}
                    disabled={!selected.outline.enabled}
                    className="h-7 w-9 rounded border"
                    aria-label="描边颜色"
                  />
                  <Input
                    type="number"
                    min={1}
                    max={60}
                    value={selected.outline.width}
                    onChange={(event) => updateLayer(selected.id, { outline: { ...selected.outline, width: Math.max(1, Math.min(60, Number(event.target.value) || 1)) } })}
                    disabled={!selected.outline.enabled}
                    className="h-7 w-16"
                    aria-label="描边宽度"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => moveLayer(selected.id, 'front')}>
                  <ChevronUp className="size-4" />上移一层
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => moveLayer(selected.id, 'back')}>
                  <ChevronDown className="size-4" />下移一层
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => moveLayer(selected.id, 'top')}>置于顶层</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => moveLayer(selected.id, 'bottom')}>置于底层</Button>
              </div>
            </div>
          ) : (
            <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">点选画布上的贴纸可调整大小、旋转、描边与层次。</p>
          )}

          <div className="space-y-2 border-t pt-3">
            <div className="flex gap-2">
              <Input placeholder="按电影名筛选" value={movieQuery} onChange={(event) => setMovieQuery(event.target.value)} />
              <Input placeholder="按 tag 筛选" value={tagQuery} onChange={(event) => setTagQuery(event.target.value)} />
            </div>
            {libraryLoading ? (
              <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />正在加载贴纸库</p>
            ) : libraryError ? (
              <p className="text-xs text-destructive">贴纸库暂不可用：{libraryError}</p>
            ) : null}
            {localStickers.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs font-medium">刚生成的贴纸（未上传）</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {localStickers.map((sticker) => (
                    <button
                      key={sticker.key}
                      type="button"
                      onClick={() => void addSticker({ pictureId: sticker.pictureId, aspect: sticker.aspect, local: true, blob: sticker.blob })}
                      className="size-14 shrink-0 rounded border bg-muted/30 p-0.5 hover:border-[#007722]"
                      title={sticker.label}
                    >
                      <LocalStickerImage blob={sticker.blob} alt={sticker.label} />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-1">
              <p className="text-xs font-medium">贴纸库</p>
              {library.length === 0 ? (
                <p className="text-xs text-muted-foreground">还没有可用的公开贴纸，先去上方生成并上传几张。</p>
              ) : (
                <div className="grid grid-cols-4 gap-2">
                  {library.map((sticker) => (
                    <button
                      key={sticker.pictureId}
                      type="button"
                      onClick={() => void addSticker({ pictureId: sticker.pictureId, imageUrl: sticker.imageUrl, aspect: sticker.width / Math.max(1, sticker.height) })}
                      className="aspect-square rounded border bg-muted/30 p-0.5 hover:border-[#007722]"
                      title={sticker.movieTitle ?? sticker.ownerName}
                    >
                      <img src={sticker.thumbnailUrl} alt={sticker.movieTitle ?? '贴纸'} className="size-full object-contain" loading="lazy" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <AlertDialog open={Boolean(exportDraft)} onOpenChange={(open) => { if (!open) setExportDraft(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>贴纸画已生成</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>JPEG 已下载到本地，图片标识为 {exportDraft?.pictureId}。</p>
                <p>可以把这张贴纸画上传到「人人奥斯卡 → 贴纸画」，默认公开；也可以只留在本地。</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>暂不上传</AlertDialogCancel>
            <AlertDialogAction onClick={(event) => { event.preventDefault(); void handleUpload() }} disabled={uploading}>
              {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              上传贴纸画
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="flex items-center gap-2 border-t pt-3 text-xs text-muted-foreground">
        <Heart className="size-3" />
        上传后其他影迷可以给贴纸画点赞；你也可以稍后在「人人奥斯卡」删除自己的贴纸画。
      </div>
    </div>
  )
}
