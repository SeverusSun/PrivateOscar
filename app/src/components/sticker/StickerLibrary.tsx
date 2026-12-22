import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Copy, Heart, Loader2, Pencil, Search, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { communityApi, type CommunitySticker } from '@/lib/communityApi'
import { useCommunityAuth } from '@/lib/communityAuthContext'
import { searchDoubanMovies, type DoubanSearchResult } from '@/lib/douban'

const selectClass = 'h-9 min-w-0 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'
const MAX_TAGS = 8

export default function StickerLibrary() {
  const { user, openAuth } = useCommunityAuth()
  const [movieInput, setMovieInput] = useState('')
  const [tagInput, setTagInput] = useState('')
  const [filters, setFilters] = useState({ movie: '', tag: '' })
  const [sort, setSort] = useState<'likes' | 'uses' | 'new'>('likes')
  const [mine, setMine] = useState(false)
  const [page, setPage] = useState(1)
  const [items, setItems] = useState<CommunitySticker[]>([])
  const [total, setTotal] = useState(0)
  const [pageSize, setPageSize] = useState(24)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<CommunitySticker | null>(null)
  const [liking, setLiking] = useState('')
  const [deleting, setDeleting] = useState(false)

  // 编辑关联信息
  const [editing, setEditing] = useState(false)
  const [movieQuery, setMovieQuery] = useState('')
  const [suggestions, setSuggestions] = useState<DoubanSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [pendingMovie, setPendingMovie] = useState<{ id: string; title: string } | null>(null)
  const [newTag, setNewTag] = useState('')
  const [newTags, setNewTags] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await communityApi.stickers({
        movieTitle: filters.movie || undefined,
        tag: filters.tag || undefined,
        sort,
        mine: mine ? '1' : undefined,
        page,
        pageSize: 24,
      })
      setItems(result.items)
      setTotal(result.total)
      setPageSize(result.pageSize)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '贴纸库加载失败')
    } finally {
      setLoading(false)
    }
  }, [filters, sort, mine, page])

  useEffect(() => { void load() }, [load])
  useEffect(() => { if (!user) setMine(false) }, [user])
  useEffect(() => {
    if (!selected) {
      setEditing(false)
      setMovieQuery('')
      setPendingMovie(null)
      setNewTag('')
      setNewTags([])
    }
  }, [selected])

  useEffect(() => {
    if (!editing || movieQuery.trim().length < 1) { setSuggestions([]); return }
    let active = true
    setSearching(true)
    const timer = window.setTimeout(() => {
      void searchDoubanMovies(movieQuery.trim())
        .then((result) => { if (active) setSuggestions(result.slice(0, 6)) })
        .catch(() => undefined)
        .finally(() => { if (active) setSearching(false) })
    }, 400)
    return () => { active = false; window.clearTimeout(timer); setSearching(false) }
  }, [editing, movieQuery])

  async function toggleLike(sticker: CommunitySticker) {
    if (!user) { openAuth(); return }
    setLiking(sticker.pictureId)
    try {
      const result = await communityApi.likeSticker(sticker.pictureId, sticker.likedByMe)
      const update = (item: CommunitySticker) => item.pictureId === sticker.pictureId
        ? { ...item, likedByMe: result.liked, likeCount: result.likeCount }
        : item
      setItems((current) => current.map(update))
      setSelected((current) => (current ? update(current) : null))
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '点赞失败')
    } finally {
      setLiking('')
    }
  }

  async function saveEdit() {
    if (!user) { openAuth(); return }
    if (!selected) return
    if (newTags.length === 0 && !pendingMovie && !(movieQuery.trim() === '' && selected.movieId)) {
      toast.error('没有需要保存的修改')
      return
    }
    setSaving(true)
    try {
      const patch: { movieId?: string | null; movieTitle?: string | null; addTags?: string[] } = {}
      if (pendingMovie) {
        patch.movieId = pendingMovie.id
        patch.movieTitle = pendingMovie.title
      } else if (movieQuery.trim() === '' && selected.movieId) {
        patch.movieId = null
        patch.movieTitle = null
      }
      if (newTags.length > 0) patch.addTags = newTags
      const result = await communityApi.patchSticker(selected.pictureId, patch)
      toast.success('关联信息已更新，感谢贡献')
      setItems((current) => current.map((item) => (item.pictureId === result.sticker.pictureId ? result.sticker : item)))
      setSelected(result.sticker)
      setEditing(false)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  async function remove(sticker: CommunitySticker) {
    setDeleting(true)
    try {
      await communityApi.deleteSticker(sticker.pictureId)
      toast.success('贴纸已删除')
      setSelected(null)
      await load()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '删除失败')
    } finally {
      setDeleting(false)
    }
  }

  function addTag() {
    const name = newTag.normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 40)
    if (!name) return
    const existing = [...(selected?.tags ?? []), ...newTags]
    if (existing.some((tag) => tag.toLowerCase() === name.toLowerCase())) {
      toast.error('这个 tag 已经存在')
      return
    }
    if ((selected?.tags.length ?? 0) + newTags.length >= MAX_TAGS) {
      toast.error(`每个贴纸最多 ${MAX_TAGS} 个 tag`)
      return
    }
    setNewTags((current) => [...current, name])
    setNewTag('')
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div className="space-y-4">
      <form
        className="grid gap-3 rounded-md border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(event) => { event.preventDefault(); setFilters({ movie: movieInput.trim(), tag: tagInput.trim() }); setPage(1) }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="sticker-movie">关联电影</Label>
          <Input id="sticker-movie" value={movieInput} onChange={(event) => setMovieInput(event.target.value)} placeholder="按电影名筛选" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sticker-tag">Tag</Label>
          <Input id="sticker-tag" value={tagInput} onChange={(event) => setTagInput(event.target.value)} placeholder="演员 / 导演名" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sticker-sort">排序</Label>
          <select id="sticker-sort" className={`${selectClass} w-full`} value={sort} onChange={(event) => { setSort(event.target.value as 'likes' | 'uses' | 'new'); setPage(1) }}>
            <option value="likes">点赞量</option>
            <option value="uses">使用量</option>
            <option value="new">最新上传</option>
          </select>
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" className="flex-1"><Search className="mr-2 size-4" />筛选</Button>
          <div className="flex items-center gap-2 pb-2">
            <Switch id="sticker-mine" checked={mine} onCheckedChange={(checked) => { if (checked && !user) { openAuth(); return } setMine(checked); setPage(1) }} />
            <Label htmlFor="sticker-mine" className="cursor-pointer whitespace-nowrap">我的</Label>
          </div>
        </div>
      </form>

      <p className="text-xs text-muted-foreground">
        贴纸均由用户自行上传，本站不参与制作，也不对贴纸内容、版权或肖像权承担责任；如认为内容侵权，请联系上传者或站点删除。
      </p>

      {loading ? (
        <div className="flex min-h-48 items-center justify-center text-muted-foreground"><Loader2 className="mr-2 size-5 animate-spin" />正在加载贴纸</div>
      ) : error ? (
        <div className="rounded-md border border-destructive/30 p-8 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button className="mt-4" variant="outline" onClick={() => void load()}>重新加载</Button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-md border border-dashed p-12 text-center text-sm text-muted-foreground">
          还没有符合条件的贴纸。去「贴纸墙」生成一张并上传，它就会出现在这里。
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((sticker) => (
            <article key={sticker.pictureId} className="overflow-hidden rounded-md border bg-card">
              <button
                className="block w-full cursor-zoom-in bg-[repeating-conic-gradient(#e5e5dd_0%_25%,#f5f5f0_0%_50%)] bg-[length:16px_16px] p-2"
                onClick={() => setSelected(sticker)}
                aria-label={`查看${sticker.movieTitle ?? '贴纸'}原图`}
              >
                <img
                  src={sticker.thumbnailUrl}
                  alt={sticker.movieTitle ?? `${sticker.ownerName}的贴纸`}
                  width={sticker.width}
                  height={sticker.height}
                  loading="lazy"
                  decoding="async"
                  className="mx-auto max-h-48 w-auto object-contain"
                />
              </button>
              <div className="space-y-2 p-3">
                <p className="truncate text-sm font-medium">{sticker.movieTitle ?? '未关联电影'}</p>
                <div className="flex min-h-5 flex-wrap gap-1">
                  {sticker.tags.slice(0, 3).map((tag) => <Badge key={tag} variant="secondary" className="text-xs">{tag}</Badge>)}
                  {sticker.tags.length > 3 && <span className="text-xs text-muted-foreground">+{sticker.tags.length - 3}</span>}
                </div>
                <p className="text-xs text-muted-foreground">用过 {sticker.useCount} 次</p>
                <div className="flex items-center justify-between">
                  <span className="truncate text-xs text-muted-foreground">{sticker.ownerName}</span>
                  <Button variant={sticker.likedByMe ? 'default' : 'outline'} size="sm" onClick={() => void toggleLike(sticker)} disabled={liking === sticker.pictureId} aria-label={sticker.likedByMe ? '取消点赞' : '点赞'}>
                    {liking === sticker.pictureId ? <Loader2 className="size-4 animate-spin" /> : <Heart className={`size-4 ${sticker.likedByMe ? 'fill-current' : ''}`} />}
                    <span className="ml-1 text-xs">{sticker.likeCount}</span>
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {total > pageSize && (
        <nav className="flex items-center justify-center gap-4" aria-label="贴纸分页">
          <Button variant="outline" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>上一页</Button>
          <span className="text-sm text-muted-foreground">第 {page} / {totalPages} 页，共 {total} 张</span>
          <Button variant="outline" disabled={page >= totalPages || loading} onClick={() => setPage((value) => value + 1)}>下一页</Button>
        </nav>
      )}

      <Dialog open={Boolean(selected)} onOpenChange={(open) => { if (!open) setSelected(null) }}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>{selected.movieTitle ?? '未关联电影的贴纸'}</DialogTitle>
                <DialogDescription>由 {selected.ownerName} 上传于 {new Date(selected.createdAt).toLocaleString('zh-CN')}</DialogDescription>
              </DialogHeader>
              <div className="rounded-md bg-[repeating-conic-gradient(#e5e5dd_0%_25%,#f5f5f0_0%_50%)] bg-[length:20px_20px] p-4">
                <img src={selected.imageUrl} alt="贴纸原图" className="mx-auto max-h-[52vh] w-auto max-w-full object-contain" />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {selected.tags.length === 0 ? <span className="text-xs text-muted-foreground">暂无 tag</span> : selected.tags.map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}
              </div>
              <p className="break-all text-xs text-muted-foreground">图片 UUID：{selected.pictureId}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant={selected.likedByMe ? 'default' : 'outline'} onClick={() => void toggleLike(selected)} disabled={liking === selected.pictureId}>
                  <Heart className={`mr-2 size-4 ${selected.likedByMe ? 'fill-current' : ''}`} />{selected.likeCount} 个点赞
                </Button>
                <span className="text-xs text-muted-foreground">使用量 {selected.useCount} 次</span>
                <Button variant="ghost" onClick={() => { void navigator.clipboard.writeText(selected.pictureId); toast.success('图片 UUID 已复制') }}>
                  <Copy className="mr-2 size-4" />复制 UUID
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (!user) { openAuth(); return }
                    setEditing((value) => !value)
                  }}
                >
                  <Pencil className="mr-2 size-4" />{editing ? '收起编辑' : '编辑关联信息'}
                </Button>
                {mine && user && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild><Button variant="destructive"><Trash2 className="mr-2 size-4" />删除我的贴纸</Button></AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader><AlertDialogTitle>删除这张贴纸？</AlertDialogTitle><AlertDialogDescription>将删除贴纸图片、tag 关联与点赞，且无法恢复；已经贴进贴纸画的作品不受影响。</AlertDialogDescription></AlertDialogHeader>
                      <AlertDialogFooter><AlertDialogCancel>取消</AlertDialogCancel><AlertDialogAction onClick={() => void remove(selected)} disabled={deleting}>{deleting ? '正在删除' : '确认删除'}</AlertDialogAction></AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>

              {editing && (
                <div className="space-y-4 border-t pt-4">
                  <div className="space-y-2">
                    <Label htmlFor="edit-movie">关联豆瓣电影</Label>
                    <div className="flex gap-2">
                      <Input id="edit-movie" value={movieQuery} onChange={(event) => { setMovieQuery(event.target.value); setPendingMovie(null) }} placeholder="输入片名搜索豆瓣词条" />
                      {searching && <Loader2 className="mt-2 size-4 animate-spin text-muted-foreground" />}
                    </div>
                    {pendingMovie ? (
                      <p className="text-xs text-[#007722]">已选择：{pendingMovie.title}（保存后生效）</p>
                    ) : suggestions.length > 0 ? (
                      <ul className="max-h-56 divide-y overflow-y-auto rounded-md border">
                        {suggestions.map((result) => (
                          <li key={result.id}>
                            <button type="button" className="flex w-full items-center gap-3 p-2 text-left hover:bg-muted" onClick={() => setPendingMovie({ id: result.id, title: result.title })}>
                              {result.poster ? <img src={result.poster} alt="" className="h-14 w-10 shrink-0 rounded object-cover" /> : <span className="h-14 w-10 shrink-0 rounded bg-muted" />}
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-medium">{result.title}</span>
                                <span className="block truncate text-xs text-muted-foreground">{[result.subtitle, result.year].filter(Boolean).join(' · ')}</span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <p className="text-xs text-muted-foreground">请从豆瓣搜索结果中选择词条，自由文本不会被保存。清空输入后保存可解除关联。</p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-tag">新增 tag</Label>
                    <div className="flex gap-2">
                      <Input id="edit-tag" value={newTag} maxLength={40} onChange={(event) => setNewTag(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addTag() } }} placeholder="演员 / 导演名，回车添加" />
                      <Button type="button" variant="secondary" onClick={addTag}>添加</Button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {[...(selected.tags ?? []), ...newTags].map((tag) => <Badge key={tag} variant="outline">{tag}</Badge>)}
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" onClick={() => setEditing(false)}>取消</Button>
                    <Button type="button" onClick={() => void saveEdit()} disabled={saving}>{saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}保存修改</Button>
                  </div>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
