import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Search } from 'lucide-react'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { useStore } from '@/store'
import { enrichDetails, searchDoubanMovies, searchResultToEntry, type DoubanSearchResult } from '@/lib/douban'
import { proxiedImage } from '@/lib/storage'
import type { MovieStatus } from '@/types'

/** 手动同步后可选的四态：看过 / 在看 / 想看 / 手动同步（默认） */
const STATUS_OPTIONS: { value: MovieStatus; label: string }[] = [
  { value: 'done', label: '看过' },
  { value: 'doing', label: '在看' },
  { value: 'wish', label: '想看' },
  { value: 'manual', label: '手动同步' },
]

/**
 * 手动同步电影词条浮窗：从豆瓣网页搜索补录未同步的影片。
 * 四行布局：① 搜索框 + 预览/同步按钮（无结果时为「预览」，有结果时为「同步」）
 *           ② 同步后的词条状态（看过 / 在看 / 想看 / 手动同步，默认手动同步）
 *           ③ 全选；④ 词条展示区（已在影库的条目置灰不可选）
 * 影库界面与评选/Top 榜的选择影片浮窗共用，后者可传入 initialQuery 预填搜索词并自动预览。
 */
export default function ManualSyncDialog({
  open,
  onClose,
  initialQuery = '',
}: {
  open: boolean
  onClose: () => void
  initialQuery?: string
}) {
  const { movies, addMovies } = useStore()
  const [query, setQuery] = useState(initialQuery)
  const [results, setResults] = useState<DoubanSearchResult[]>([])
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  /** 同步后写入影库的词条状态，默认「手动同步」 */
  const [status, setStatus] = useState<MovieStatus>('manual')
  // 当前展示区结果对应的搜索词：搜索词被修改后结果视为过期，按钮回到「预览」
  const [resultsFor, setResultsFor] = useState('')

  const runPreview = async (q: string) => {
    if (!q) return
    setLoading(true)
    try {
      const list = await searchDoubanMovies(q)
      setResults(list)
      setResultsFor(q)
      setChecked(new Set())
      if (list.length === 0) toast.info('豆瓣没有找到相关词条')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '搜索失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }

  // 打开时预填搜索词、重置状态、清空上一次的展示；有预填搜索词时自动预览一次
  useEffect(() => {
    if (!open) return
    setQuery(initialQuery)
    setResults([])
    setChecked(new Set())
    setResultsFor('')
    setStatus('manual')
    const q = initialQuery.trim()
    if (q) void runPreview(q)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialQuery])

  const libraryIds = useMemo(() => new Set(movies.map((m) => m.id)), [movies])
  const selectable = useMemo(() => results.filter((r) => !libraryIds.has(r.id)), [results, libraryIds])
  const allChecked = selectable.length > 0 && selectable.every((r) => checked.has(r.id))
  // 搜索词与结果来源一致时才视为「有结果」（可同步）；改过搜索词则回到预览态
  const hasResults = results.length > 0 && query.trim() === resultsFor

  const preview = () => runPreview(query.trim())

  const sync = async () => {
    const picked = results.filter((r) => checked.has(r.id) && !libraryIds.has(r.id))
    if (!picked.length) return
    setSyncing(true)
    try {
      // 按用户选择的状态写入影库（默认手动同步）
      const entries = picked.map((r) => ({ ...searchResultToEntry(r), status }))
      // 补全导演/演员/简介：人物奖项自动匹配与导演筛选依赖这些数据
      await enrichDetails(entries, 4)
      addMovies(entries)
      const label = STATUS_OPTIONS.find((option) => option.value === status)?.label ?? '手动同步'
      toast.success(`已同步 ${entries.length} 部到影库（${label}）`)
      setChecked(new Set())
    } catch {
      toast.error('同步失败，请稍后重试')
    } finally {
      setSyncing(false)
    }
  }

  const toggleAll = (on: boolean) => setChecked(on ? new Set(selectable.map((r) => r.id)) : new Set())
  const toggle = (id: string) =>
    setChecked((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose()
      }}
    >
      <DialogContent className="max-h-[85vh] max-w-xl">
        <DialogHeader>
          <DialogTitle>手动同步电影词条</DialogTitle>
        </DialogHeader>
        {/* 第一行：搜索 + 预览/同步 */}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="搜索片名/导演"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !hasResults) preview()
              }}
            />
          </div>
          <Button
            disabled={loading || syncing || (!hasResults && !query.trim()) || (hasResults && checked.size === 0)}
            onClick={hasResults ? sync : preview}
          >
            {(loading || syncing) && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {hasResults ? '同步' : '预览'}
          </Button>
        </div>
        {/* 第二行：同步后的词条状态（默认手动同步） */}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="shrink-0 text-muted-foreground">同步后标记为</span>
          <div className="flex flex-wrap items-center gap-1 rounded-md border p-0.5 text-xs">
            {STATUS_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={status === option.value}
                disabled={syncing}
                className={`rounded px-2.5 py-1 transition ${
                  status === option.value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
                }`}
                onClick={() => setStatus(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          {status === 'manual' && (
            <span className="text-xs text-muted-foreground">「手动同步」词条只保存在影库，不计入评选的「看过」影片</span>
          )}
        </div>
        {/* 第三行：全选 */}
        <div className="flex items-center gap-2 text-sm">
          <Checkbox checked={allChecked} onCheckedChange={(v) => toggleAll(!!v)} disabled={!selectable.length} />
          <span className="text-muted-foreground">全选{selectable.length > 0 && `（可同步 ${selectable.length} 部）`}</span>
        </div>
        {/* 第四行：词条展示区 */}
        <div className="max-h-[45vh] space-y-0.5 overflow-y-auto rounded-md border p-2">
          {!hasResults && !loading && (
            <div className="py-10 text-center text-sm text-muted-foreground">输入片名或导演名，点「预览」从豆瓣检索</div>
          )}
          {results.map((r) => {
            const inLib = libraryIds.has(r.id)
            return (
              <label
                key={r.id}
                className={`flex items-center gap-2.5 rounded px-2 py-1.5 text-sm ${inLib ? 'opacity-50' : 'cursor-pointer hover:bg-muted'}`}
              >
                <Checkbox disabled={inLib} checked={checked.has(r.id)} onCheckedChange={() => toggle(r.id)} />
                {r.poster ? (
                  <img
                    src={proxiedImage(r.poster)}
                    alt={r.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-11 w-8 shrink-0 rounded-sm object-cover"
                  />
                ) : (
                  <span className="flex h-11 w-8 shrink-0 items-center justify-center rounded-sm bg-muted text-[10px] text-muted-foreground">
                    无图
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {r.title}
                    {r.year ? ` (${r.year})` : ''}
                    {inLib && <span className="ml-1 text-[11px] text-muted-foreground">（已在影库）</span>}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{r.subtitle || '　'}</span>
                </span>
                <span className="shrink-0 text-xs font-bold text-[#e09015]">{r.doubanRating?.toFixed(1) ?? '—'}</span>
              </label>
            )
          })}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
