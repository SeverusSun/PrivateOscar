import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Download, ImagePlus, Loader2, Paintbrush, Sparkles, Trash2, Undo2, Upload, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { DEFAULT_MASK_COLOR, SegmentCanvas } from '@/components/sticker/SegmentCanvas'
import { StickerNav, StickerThumbnails } from '@/components/sticker/StickerStrip'
import { useCommunityAuth } from '@/lib/communityAuthContext'
import { communityApi } from '@/lib/communityApi'
import { enrichDetails, searchDoubanMovies, searchResultToEntry, type DoubanSearchResult } from '@/lib/douban'
import { downloadBlob } from '@/lib/sticker/export'
import { createUuid32 } from '@/shared/selection'
import type { Shot, StickerWorkbench } from '@/sticker/workbench'

const MAX_TAGS = 8

function StickerThumb({ sticker }: { sticker: Shot['sticker'] }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!sticker) {
      setUrl(null)
      return
    }
    const next = URL.createObjectURL(sticker.blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [sticker])
  return url ? <img src={url} alt="贴纸预览" className="size-full object-contain" /> : null
}

export default function StickerGenerateCard({ workbench }: { workbench: StickerWorkbench }) {
  const { user, openAuth } = useCommunityAuth()
  const fileRef = useRef<HTMLInputElement>(null)
  const [movie, setMovie] = useState<{ id: string; title: string } | null>(null)
  const [movieQuery, setMovieQuery] = useState('')
  const [suggestions, setSuggestions] = useState<DoubanSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [cast, setCast] = useState<string[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')
  const [maskColor, setMaskColor] = useState(() => localStorage.getItem('po-sticker-mask-color') ?? DEFAULT_MASK_COLOR)
  const [uploading, setUploading] = useState(false)
  const [batch, setBatch] = useState<string | null>(null)
  const [tool, setTool] = useState<'point' | 'brush'>('point')
  const [brushSize, setBrushSize] = useState(() => Number(localStorage.getItem('po-sticker-brush-size')) || 24)
  const [clearArmed, setClearArmed] = useState(false)
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => { localStorage.setItem('po-sticker-mask-color', maskColor) }, [maskColor])
  useEffect(() => { localStorage.setItem('po-sticker-brush-size', String(brushSize)) }, [brushSize])
  useEffect(() => () => { if (clearTimer.current) clearTimeout(clearTimer.current) }, [])

  const requestClear = () => {
    if (!clearArmed) {
      setClearArmed(true)
      if (clearTimer.current) clearTimeout(clearTimer.current)
      clearTimer.current = setTimeout(() => setClearArmed(false), 4000)
      toast.warning('再次点击「清空截图」将删除全部已导入截图')
      return
    }
    if (clearTimer.current) clearTimeout(clearTimer.current)
    setClearArmed(false)
    void workbench.clearShots()
  }

  const current = workbench.shots.find((shot) => shot.id === workbench.currentId) ?? workbench.shots[0] ?? null
  const uploaded = workbench.shots.filter((shot) => shot.uploaded).length

  // 豆瓣词条联想：只认点选结果，自由文本不算关联电影。
  useEffect(() => {
    const query = movieQuery.trim()
    if (!query || movie?.title === query) {
      setSuggestions([])
      return
    }
    let cancelled = false
    const timer = setTimeout(async () => {
      setSearching(true)
      try {
        const results = await searchDoubanMovies(query)
        if (!cancelled) setSuggestions(results.slice(0, 6))
      } catch {
        if (!cancelled) setSuggestions([])
      } finally {
        if (!cancelled) setSearching(false)
      }
    }, 400)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [movieQuery, movie])

  const castOptions = useMemo(
    () => cast.filter((name) => !tags.includes(name)).slice(0, 8),
    [cast, tags],
  )

  const pickMovie = async (result: DoubanSearchResult) => {
    setMovie({ id: result.id, title: result.title })
    setMovieQuery(result.title)
    setSuggestions([])
    try {
      const [entry] = await enrichDetails([searchResultToEntry(result)])
      setCast([...(entry?.directors ?? []), ...(entry?.actors ?? [])].map((person) => person.name).filter(Boolean))
    } catch {
      setCast([])
    }
  }

  const addTag = (raw: string) => {
    const name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim()
    if (!name) return
    if (name.length > 40) return toast.error('单个 tag 最多 40 个字')
    if (tags.includes(name)) return toast.error('这个 tag 已经加过了')
    if (tags.length >= MAX_TAGS) return toast.error(`最多 ${MAX_TAGS} 个 tag`)
    setTags((list) => [...list, name])
    setTagInput('')
  }

  const requireSetup = () => {
    if (!user) {
      openAuth()
      return false
    }
    if (!movie) {
      toast.error('请先从豆瓣联想结果中选择关联电影（自由文本不算）')
      return false
    }
    return true
  }

  const generate = async (shot: Shot) => {
    if (!shot.mask) return null
    return workbench.generate(shot.id)
  }

  const uploadShot = async (shot: Shot) => {
    if (!movie) throw new Error('缺少关联电影')
    const sticker = shot.sticker ?? (await generate(shot))
    if (!sticker) throw new Error('这张截图还没有蒙版，请先点选主体')
    const pictureId = shot.pictureId ?? createUuid32()
    const result = await communityApi.uploadSticker({
      blob: sticker.blob,
      pictureId,
      movieId: movie.id,
      movieTitle: movie.title,
      tags,
    })
    workbench.markUploaded(shot.id, pictureId)
    return result
  }

  const handleGenerateCurrent = async () => {
    if (!current) return
    if (!current.mask) return toast.error('请先在画面上点选主体')
    try {
      const sticker = await generate(current)
      if (sticker) toast.success(`已生成透明贴纸 ${sticker.width}×${sticker.height}`)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '生成贴纸失败')
    }
  }

  const handleDownload = async () => {
    if (!current) return
    try {
      const sticker = await generate(current)
      if (sticker) downloadBlob(sticker.blob, `sticker-${current.id.slice(0, 8)}.png`)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '导出失败')
    }
  }

  const handleBatchGenerate = async () => {
    const targets = workbench.shots.filter((shot) => shot.mask)
    if (targets.length === 0) return toast.error('还没有任何截图完成点选')
    setBatch(`生成中 0/${targets.length}`)
    let done = 0
    for (const shot of targets) {
      try {
        await generate(shot)
        done++
      } catch {
        // 单张失败不阻塞批量，最终汇总数量。
      }
      setBatch(`生成中 ${done}/${targets.length}`)
    }
    setBatch(null)
    toast.success(`已生成 ${done}/${targets.length} 张透明贴纸`)
  }

  const handleUploadCurrent = async () => {
    if (!current || !requireSetup()) return
    setUploading(true)
    try {
      await uploadShot(current)
      toast.success('贴纸已上传')
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '上传失败'
      if (message.includes('请先登录')) openAuth()
      toast.error(message)
    } finally {
      setUploading(false)
    }
  }

  const handleBatchUpload = async () => {
    if (!requireSetup()) return
    const targets = workbench.shots.filter((shot) => shot.mask)
    if (targets.length === 0) return toast.error('还没有可上传的贴纸')
    setUploading(true)
    let done = 0
    let failed = 0
    for (const shot of targets) {
      try {
        await uploadShot(shot)
        done++
      } catch {
        failed++
      }
      setBatch(`上传中 ${done + failed}/${targets.length}`)
    }
    setBatch(null)
    setUploading(false)
    toast.success(failed > 0 ? `上传 ${done} 张，失败 ${failed} 张` : `已上传 ${done} 张贴纸`)
  }

  return (
    <div className="space-y-4">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? [])
            event.target.value = ''
            if (files.length > 0) void workbench.addFiles(files)
          }}
        />
        <div className="flex min-w-0 items-center gap-2">
          <Button type="button" onClick={() => fileRef.current?.click()} className="min-h-11 shrink-0 whitespace-nowrap">
            <ImagePlus className="size-4" />
            导入电影截图
          </Button>
          {workbench.shots.length > 0 && (
            <Button
              type="button"
              variant={clearArmed ? 'destructive' : 'outline'}
              className="min-h-11 shrink-0 whitespace-nowrap"
              onClick={requestClear}
              disabled={uploading}
            >
              <Trash2 className="size-4" />
              {clearArmed ? '再次点击确认' : '清空截图'}
            </Button>
          )}
          {workbench.shots.length > 0 && (
            <div className="min-w-0 flex-1 py-1">
              <StickerThumbnails shots={workbench.shots} currentId={current?.id ?? null} onSelect={workbench.setCurrentId} />
            </div>
          )}
        </div>

        {(uploaded > 0 || workbench.busy) && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {uploaded > 0 && <Badge variant="secondary">已上传 {uploaded}</Badge>}
            {workbench.busy && (
              <span className="flex items-center gap-1.5">
                <Loader2 className="size-4 animate-spin" />
                {workbench.busy}
              </span>
            )}
          </div>
        )}

        {workbench.error && (
          <div className="flex items-start justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            <span>{workbench.error}</span>
            <button type="button" onClick={() => workbench.setError(null)} aria-label="关闭提示">
              <X className="size-4" />
            </button>
          </div>
        )}

        {workbench.shots.length === 0 ? (
          <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
            还没有导入截图。选几张电影截图，第一次编码需要下载本地模型并计算（无 GPU 时约 10–20 秒/张）。
          </p>
        ) : (
          <>
            {current && (
              <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_280px]">
                <div className="space-y-3">
                  <SegmentCanvas
                    shot={current}
                    disabled={Boolean(workbench.busy) || uploading}
                    maskColor={maskColor}
                    brushActive={tool === 'brush'}
                    brushSize={brushSize}
                    onPoint={(x, y, label) => void workbench.addPoint(current.id, x, y, label)}
                    onBrushStart={() => workbench.beginMaskStroke(current.id)}
                    onBrush={(from, to) => workbench.paintMask(current.id, from.x, from.y, to.x, to.y, brushSize)}
                    onBrushEnd={() => workbench.commitMaskStroke(current.id)}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex overflow-hidden rounded-md border">
                      {(['point', 'brush'] as const).map((option) => (
                        <button
                          key={option}
                          type="button"
                          onClick={() => setTool(option)}
                          aria-pressed={tool === option}
                          className={`px-2.5 py-1.5 text-xs ${tool === option ? 'bg-[#007722] text-white' : 'bg-background text-muted-foreground hover:text-foreground'}`}
                        >
                          {option === 'point' ? '点选' : '画笔'}
                        </button>
                      ))}
                    </div>
                    {tool === 'brush' && (
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Paintbrush className="size-3.5" />
                        画笔大小
                        <input
                          type="range"
                          min={4}
                          max={160}
                          step={2}
                          value={brushSize}
                          onChange={(event) => setBrushSize(Number(event.target.value))}
                          className="w-24 accent-[#007722]"
                          aria-label="画笔大小"
                        />
                        <span className="w-9 tabular-nums">{brushSize}px</span>
                      </label>
                    )}
                    {tool === 'brush' && !current.mask && (
                      <span className="text-xs text-orange-600">先点选主体生成蒙版，再用画笔补充</span>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => workbench.undoMaskStroke(current.id)}
                      disabled={!current.mask || !workbench.canUndoMask(current.id)}
                    >
                      <Undo2 className="size-4" />
                      撤销画笔
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => void workbench.undoPoint(current.id)} disabled={current.points.length === 0}>
                      撤销点
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => void workbench.clearPoints(current.id)} disabled={current.points.length === 0}>
                      清空点
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => void workbench.reEncode(current.id)}>
                      重新编码
                    </Button>
                    <Button type="button" size="sm" onClick={() => void handleGenerateCurrent()} disabled={!current.mask || Boolean(workbench.busy)}>
                      <Sparkles className="size-4" />
                      生成当前贴纸
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => void handleDownload()} disabled={!current.mask}>
                      <Download className="size-4" />
                      下载 PNG
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>蒙版颜色</span>
                    <input
                      type="color"
                      value={maskColor}
                      onChange={(event) => setMaskColor(event.target.value)}
                      className="h-7 w-9 rounded border"
                      aria-label="蒙版颜色"
                    />
                    {['#78dcff', '#f97316', '#a3e635', '#f472b6', '#c084fc', '#facc15'].map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setMaskColor(color)}
                        aria-label={`使用蒙版颜色 ${color}`}
                        className={`size-5 rounded-full border-2 ${maskColor === color ? 'border-[#007722]' : 'border-white shadow'}`}
                        style={{ background: color }}
                      />
                    ))}
                  </div>
                  {current.mask && current.sticker && (
                    <div className="flex items-center gap-3 rounded-lg border p-3">
                      <div
                        className="size-16 shrink-0 rounded border"
                        style={{ background: 'repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%) 50% / 12px 12px' }}
                      >
                        <StickerThumb sticker={current.sticker} />
                      </div>
                      <div className="text-xs text-muted-foreground">
                        <p>贴纸 {current.sticker.width}×{current.sticker.height}</p>
                        <p>点击下方「上传」后才会公开到贴纸库。</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-4">
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p>截图：{current.name}</p>
                    <p>状态：{current.status === 'ready' ? `已编码 ${current.encodeMs ?? '?'}ms` : current.status === 'error' ? '编码失败' : '等待编码'}</p>
                    {current.mask && (
                      <>
                        <p>分割耗时：{current.segmentMs ?? '?'}ms</p>
                        <p>最佳分数：{current.mask.masks[0]?.score.toFixed(4)}</p>
                      </>
                    )}
                    {current.error && <p className="text-destructive">{current.error}</p>}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="sticker-movie">关联电影（豆瓣词条）</Label>
                    <div className="relative">
                      <Input
                        id="sticker-movie"
                        value={movieQuery}
                        placeholder="输入片名后从建议中选择"
                        onChange={(event) => {
                          setMovieQuery(event.target.value)
                          if (movie && event.target.value.trim() !== movie.title) setMovie(null)
                        }}
                      />
                      {searching && <Loader2 className="absolute top-2.5 right-2 size-4 animate-spin text-muted-foreground" />}
                      {suggestions.length > 0 && (
                        <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-md border bg-popover p-1 shadow-md">
                          {suggestions.map((result) => (
                            <li key={result.id}>
                              <button
                                type="button"
                                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent"
                                onClick={() => void pickMovie(result)}
                              >
                                {result.poster ? <img src={result.poster} alt="" className="h-10 w-7 rounded object-cover" /> : null}
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate">{result.title}</span>
                                  <span className="block truncate text-xs text-muted-foreground">{result.year} {result.subtitle}</span>
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {movie && <p className="text-xs text-emerald-700">已关联：{movie.title}（id {movie.id}）</p>}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="sticker-tag">关联 tag（演员/导演名，可多个）</Label>
                    <div className="flex gap-1.5">
                      <Input
                        id="sticker-tag"
                        value={tagInput}
                        placeholder="输入后回车添加"
                        onChange={(event) => setTagInput(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            addTag(tagInput)
                          }
                        }}
                      />
                      <Button type="button" variant="outline" onClick={() => addTag(tagInput)}>
                        添加
                      </Button>
                    </div>
                    {tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {tags.map((tag) => (
                          <Badge key={tag} variant="secondary" className="gap-1">
                            {tag}
                            <button type="button" onClick={() => setTags((list) => list.filter((item) => item !== tag))} aria-label={`移除 ${tag}`}>
                              <X className="size-3" />
                            </button>
                          </Badge>
                        ))}
                      </div>
                    )}
                    {castOptions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {castOptions.map((name) => (
                          <button key={name} type="button" onClick={() => addTag(name)} className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground hover:bg-accent">
                            + {name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 border-t pt-3">
                    <Button type="button" className="min-h-11 w-full" onClick={() => void handleUploadCurrent()} disabled={uploading || !current.mask}>
                      {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                      上传当前贴纸
                    </Button>
                    <div className="grid grid-cols-2 gap-2">
                      <Button type="button" variant="outline" size="sm" onClick={() => void handleBatchGenerate()} disabled={Boolean(batch) || uploading}>
                        批量生成
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => void handleBatchUpload()} disabled={Boolean(batch) || uploading}>
                        批量上传
                      </Button>
                    </div>
                    <StickerNav shots={workbench.shots} currentId={current?.id ?? null} onSelect={workbench.setCurrentId} />
                    {batch && <p className="text-xs text-muted-foreground">{batch}</p>}
                    <p className="text-xs text-muted-foreground">
                      {user ? `已登录：${user.displayName}` : '上传前需要登录社区账号。'}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
    </div>
  )
}
