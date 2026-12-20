import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Heart, Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { communityApi, type CustomLibraryItem } from '@/lib/communityApi'
import { useCommunityAuth } from '@/lib/communityAuthContext'

const selectClass = 'h-9 min-w-0 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'
type KindFilter = 'all' | 'award' | 'topCategory'
type SortOption = 'uses' | 'likes' | 'new'

export default function CustomLibrary() {
  const { user, openAuth } = useCommunityAuth()
  const [kind, setKind] = useState<KindFilter>('all')
  const [sort, setSort] = useState<SortOption>('uses')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [items, setItems] = useState<CustomLibraryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [liking, setLiking] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await communityApi.customLibrary({
        kind: kind === 'all' ? undefined : kind,
        search: search || undefined,
        sort,
        limit: 100,
      })
      setItems(result.items)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '自定义库加载失败')
    } finally {
      setLoading(false)
    }
  }, [kind, search, sort])

  useEffect(() => { void load() }, [load])

  async function toggleLike(item: CustomLibraryItem) {
    if (!user) { openAuth(); return }
    setLiking(item.id)
    try {
      const result = await communityApi.likeCustomLibrary(item.id, item.likedByMe)
      setItems((current) => current.map((row) => row.id === item.id
        ? { ...row, likedByMe: result.liked, likeCount: result.likeCount }
        : row))
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '点赞失败')
    } finally {
      setLiking('')
    }
  }

  return (
    <section className="space-y-5">
      <div className="border-b pb-5">
        <h3 className="font-serif text-xl font-bold text-[#1b4332]">自定义库</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          收纳大家用过的奥斯卡自定义奖项与 Top 榜自定义类别。在评选页输入自定义字段时会先在这里检索，导出海报时自动记录一次使用；
          众人所评只展示使用量前 20 的自定义项。
        </p>
      </div>

      <div className="space-y-3 rounded-md border bg-card p-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="custom-library-kind">类型</Label>
            <select
              id="custom-library-kind"
              className={`${selectClass} w-full`}
              value={kind}
              onChange={(event) => setKind(event.target.value as KindFilter)}
            >
              <option value="all">全部自定义项</option>
              <option value="award">奥斯卡自定义奖项</option>
              <option value="topCategory">Top 榜自定义类别</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="custom-library-sort">排序方式</Label>
            <select
              id="custom-library-sort"
              className={`${selectClass} w-full`}
              value={sort}
              onChange={(event) => setSort(event.target.value as SortOption)}
            >
              <option value="uses">使用量</option>
              <option value="likes">点赞量</option>
              <option value="new">最新创建</option>
            </select>
          </div>
        </div>
        <form
          className="space-y-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            setSearch(searchInput.trim())
          }}
        >
          <Label htmlFor="custom-library-search">搜索自定义奖项 / 自定义 Top 类别</Label>
          <div className="flex gap-2">
            <Input
              id="custom-library-search"
              className="min-w-0 flex-1"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="输入名称关键词搜索"
              maxLength={100}
            />
            <Button type="submit" variant="secondary" className="shrink-0">
              <Search className="mr-1.5 h-4 w-4" />搜索
            </Button>
          </div>
        </form>
      </div>

      {loading ? (
        <div className="flex min-h-40 items-center justify-center text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />正在加载自定义库
        </div>
      ) : error ? (
        <div className="rounded-md border border-destructive/30 p-8 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button className="mt-4" variant="outline" onClick={() => void load()}>重新加载</Button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-md border border-dashed p-12 text-center text-sm text-muted-foreground">
          {search ? '没有匹配的自定义项。' : '自定义库还是空的。在评选页输入自定义奖项或自定义 Top 类别并导出海报后，会自动出现在这里。'}
        </div>
      ) : (
        <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <article key={item.id} className="flex min-w-0 flex-col gap-3 rounded-md border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <h4 className="min-w-0 break-words font-bold">{item.name}</h4>
                <Badge variant="secondary" className="shrink-0">
                  {item.kind === 'award' ? '自定义奖项' : '自定义 Top 类别'}
                </Badge>
              </div>
              {item.description && (
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">
                  {item.description}
                </p>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-muted-foreground">
                  使用量 <b className="font-mono text-[#1b4332]">{item.useCount}</b> 次
                </span>
                <Button
                  variant={item.likedByMe ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => void toggleLike(item)}
                  disabled={liking === item.id}
                  aria-label={item.likedByMe ? '取消点赞' : '点赞'}
                >
                  {liking === item.id
                    ? <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                    : <Heart className={`mr-1 h-4 w-4 ${item.likedByMe ? 'fill-current' : ''}`} />}
                  {item.likeCount}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
