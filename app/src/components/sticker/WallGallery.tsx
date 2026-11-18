import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Copy, Download, Heart, Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { communityApi, type CommunityWall } from '@/lib/communityApi'
import { useCommunityAuth } from '@/lib/communityAuthContext'

interface Props {
  owner: string
  mine: boolean
  sort: string
}

export default function WallGallery({ owner, mine, sort }: Props) {
  const { user, openAuth } = useCommunityAuth()
  const [walls, setWalls] = useState<CommunityWall[]>([])
  const [total, setTotal] = useState(0)
  const [pageSize, setPageSize] = useState(12)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<CommunityWall | null>(null)
  const [liking, setLiking] = useState('')
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await communityApi.walls({
        owner: owner || undefined,
        mine: mine ? '1' : undefined,
        sort: sort === 'likes' ? 'likes' : 'new',
        page,
        pageSize: 12,
      })
      setWalls(result.items)
      setTotal(result.total)
      setPageSize(result.pageSize)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [owner, mine, sort, page])

  useEffect(() => { setPage(1) }, [owner, mine, sort])
  useEffect(() => { void load() }, [load])

  async function toggleLike(wall: CommunityWall) {
    if (!user) { openAuth(); return }
    setLiking(wall.pictureId)
    try {
      const result = await communityApi.likeWall(wall.pictureId, wall.likedByMe)
      const update = (item: CommunityWall) => item.pictureId === wall.pictureId
        ? { ...item, likedByMe: result.liked, likeCount: result.likeCount }
        : item
      setWalls((current) => current.map(update))
      setSelected((current) => (current ? update(current) : null))
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '点赞失败')
    } finally {
      setLiking('')
    }
  }

  async function remove(wall: CommunityWall) {
    setDeleting(true)
    try {
      await communityApi.deleteWall(wall.pictureId)
      toast.success('贴纸画已删除')
      setSelected(null)
      await load()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '删除失败')
    } finally {
      setDeleting(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div className="space-y-4">
      {loading ? (
        <div className="flex min-h-48 items-center justify-center text-muted-foreground"><Loader2 className="mr-2 size-5 animate-spin" />正在加载贴纸画</div>
      ) : error ? (
        <div className="rounded-md border border-destructive/30 p-8 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button className="mt-4" variant="outline" onClick={() => void load()}>重新加载</Button>
        </div>
      ) : walls.length === 0 ? (
        <div className="rounded-md border border-dashed p-12 text-center text-sm text-muted-foreground">
          暂时没有符合条件的贴纸画。在「贴纸墙」里导出贴纸画时可以选择上传。
        </div>
      ) : (
        <div className="columns-1 gap-4 sm:columns-2 lg:columns-3">
          {walls.map((wall) => (
            <article key={wall.pictureId} className="mb-4 break-inside-avoid overflow-hidden rounded-md border bg-card">
              <button className="block w-full cursor-zoom-in bg-[#e5e5dd]" onClick={() => setSelected(wall)} aria-label="查看贴纸画原图">
                <img
                  src={wall.thumbnailUrl}
                  alt={`${wall.ownerName}的贴纸画`}
                  width={wall.width}
                  height={wall.height}
                  loading="lazy"
                  decoding="async"
                  className="h-auto w-full object-cover"
                />
              </button>
              <div className="space-y-3 p-3">
                <div>
                  <p className="truncate font-medium">{wall.ownerName}</p>
                  <p className="mt-1 text-xs text-muted-foreground">贴纸画 · {wall.stickerCount} 张贴纸 · 上传于 {new Date(wall.createdAt).toLocaleDateString('zh-CN')}</p>
                </div>
                <div className="flex items-center justify-between">
                  <Button variant={wall.likedByMe ? 'default' : 'outline'} size="sm" onClick={() => void toggleLike(wall)} disabled={liking === wall.pictureId} aria-label={wall.likedByMe ? '取消点赞' : '点赞'}>
                    {liking === wall.pictureId ? <Loader2 className="mr-1 size-4 animate-spin" /> : <Heart className={`mr-1 size-4 ${wall.likedByMe ? 'fill-current' : ''}`} />}{wall.likeCount}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => { void navigator.clipboard.writeText(wall.pictureId); toast.success('图片 UUID 已复制') }} title={`图片 UUID：${wall.pictureId}`}><Copy className="mr-1 size-3.5" />UUID</Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {total > pageSize && (
        <nav className="flex items-center justify-center gap-4" aria-label="贴纸画分页">
          <Button variant="outline" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>上一页</Button>
          <span className="text-sm text-muted-foreground">第 {page} / {totalPages} 页，共 {total} 张</span>
          <Button variant="outline" disabled={page >= totalPages || loading} onClick={() => setPage((value) => value + 1)}>下一页</Button>
        </nav>
      )}

      <Dialog open={Boolean(selected)} onOpenChange={(open) => { if (!open) setSelected(null) }}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>{selected.ownerName} · 贴纸画</DialogTitle>
                <DialogDescription>{selected.stickerCount} 张贴纸 · 上传于 {new Date(selected.createdAt).toLocaleString('zh-CN')}</DialogDescription>
              </DialogHeader>
              <img src={selected.imageUrl} alt="完整贴纸画" className="mx-auto max-h-[68vh] w-auto max-w-full object-contain" />
              <p className="break-all text-xs text-muted-foreground">图片 UUID：{selected.pictureId}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant={selected.likedByMe ? 'default' : 'outline'} onClick={() => void toggleLike(selected)} disabled={liking === selected.pictureId}>
                  <Heart className={`mr-2 size-4 ${selected.likedByMe ? 'fill-current' : ''}`} />{selected.likeCount} 个点赞
                </Button>
                <Button variant="outline" asChild><a href={selected.imageUrl} download={`sticker-wall-${selected.pictureId}.jpg`}><Download className="mr-2 size-4" />下载原图</a></Button>
                <Button variant="ghost" onClick={() => { void navigator.clipboard.writeText(selected.pictureId); toast.success('图片 UUID 已复制') }}><Copy className="mr-2 size-4" />复制 UUID</Button>
                {mine && user && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild><Button variant="destructive"><Trash2 className="mr-2 size-4" />删除我的贴纸画</Button></AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader><AlertDialogTitle>删除这张贴纸画？</AlertDialogTitle><AlertDialogDescription>将删除贴纸画图片与其点赞，且无法恢复。</AlertDialogDescription></AlertDialogHeader>
                      <AlertDialogFooter><AlertDialogCancel>取消</AlertDialogCancel><AlertDialogAction onClick={() => void remove(selected)} disabled={deleting}>{deleting ? '正在删除' : '确认删除'}</AlertDialogAction></AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
