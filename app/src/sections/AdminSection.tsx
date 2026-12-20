import { useCallback, useEffect, useState } from 'react'
import { Database, Loader2, RefreshCw, Search, ShieldCheck, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { useCommunityAuth } from '@/lib/communityAuthContext'
import {
  communityApi,
  type AdminMaintenanceResult,
  type AdminOverview as AdminOverviewData,
  type AdminPoster,
  type AdminSticker,
  type AdminUser,
  type AdminWall,
} from '@/lib/communityApi'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog'

type AdminTab = 'overview' | 'users' | 'content' | 'maintenance'
type ContentKind = 'posters' | 'stickers' | 'walls'

const ADMIN_TABS: { id: AdminTab; label: string }[] = [
  { id: 'overview', label: '概览' },
  { id: 'users', label: '用户' },
  { id: 'content', label: '内容管理' },
  { id: 'maintenance', label: '数据维护' },
]

const PAGE_SIZE = 12

function formatTime(value: string | Date) {
  const date = typeof value === 'string' ? new Date(value) : value
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN', { hour12: false })
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value.toLocaleString('zh-CN')}</p>
    </Card>
  )
}

export default function AdminSection() {
  const { user, loading: authLoading, openAuth } = useCommunityAuth()
  const isAdmin = user?.role === 'admin'

  if (authLoading) {
    return <div className="mx-auto flex max-w-3xl items-center justify-center px-4 py-20 text-muted-foreground"><Loader2 className="mr-2 size-4 animate-spin" />正在检查登录状态…</div>
  }
  if (!user) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-16 text-center">
        <ShieldCheck className="mx-auto size-10 text-muted-foreground" />
        <p className="text-lg font-semibold">需要登录社区账号</p>
        <p className="text-sm text-muted-foreground">管理后台只对管理员账号开放，请先登录。</p>
        <Button onClick={openAuth}>登录社区账号</Button>
      </div>
    )
  }
  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-3xl space-y-3 px-4 py-16 text-center">
        <ShieldCheck className="mx-auto size-10 text-muted-foreground" />
        <p className="text-lg font-semibold">无管理员权限</p>
        <p className="text-sm text-muted-foreground">当前账号「{user.displayName}」不是管理员。管理员可通过命令行 `npm run admin -- promote {user.username}` 授权。</p>
      </div>
    )
  }
  return <AdminPanel />
}

function AdminPanel() {
  const [tab, setTab] = useState<AdminTab>('overview')

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-2xl font-bold"><ShieldCheck className="size-6 text-primary" />管理后台</h2>
        <p className="text-sm text-muted-foreground">轻量站点管理：数据概览、用户与内容管理、会话与事件明细清理。</p>
      </div>
      <div className="flex flex-wrap gap-2 border-b pb-2">
        {ADMIN_TABS.map((item) => (
          <Button key={item.id} size="sm" variant={tab === item.id ? 'default' : 'ghost'} onClick={() => setTab(item.id)}>{item.label}</Button>
        ))}
      </div>
      {tab === 'overview' && <OverviewTab />}
      {tab === 'users' && <UsersTab />}
      {tab === 'content' && <ContentTab />}
      {tab === 'maintenance' && <MaintenanceTab />}
    </div>
  )
}

function OverviewTab() {
  const [data, setData] = useState<AdminOverviewData | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setData(await communityApi.adminOverview())
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '加载概览失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  if (loading && !data) return <div className="flex items-center gap-2 py-10 text-muted-foreground"><Loader2 className="size-4 animate-spin" />正在加载…</div>
  if (!data) return <p className="py-10 text-sm text-muted-foreground">暂无数据。</p>

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">站点事件明细保留 {data.eventRetentionDays} 天；当前明细 {data.siteEvents.toLocaleString('zh-CN')} 条，已聚合 {data.aggregatesCount.toLocaleString('zh-CN')} 条。</p>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`mr-1.5 size-4 ${loading ? 'animate-spin' : ''}`} />刷新
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <StatCard label="注册用户" value={data.users} />
        <StatCard label="管理员" value={data.admins} />
        <StatCard label="登录会话（有效 / 全部）" value={data.activeSessions} />
        <StatCard label="全部会话记录" value={data.sessions} />
        <StatCard label="公开评选" value={data.selections} />
        <StatCard label="海报图片" value={data.posters} />
        <StatCard label="海报点赞" value={data.likes} />
        <StatCard label="贴纸" value={data.stickers} />
        <StatCard label="贴纸画" value={data.stickerWalls} />
        <StatCard label="自定义库条目" value={data.customLibraryItems} />
        <StatCard label="累计访客（去重）" value={data.visitors} />
        <StatCard label="奥斯卡海报导出" value={data.exportCounts.oscar} />
        <StatCard label="完整名单导出" value={data.exportCounts.nominations} />
        <StatCard label="Top 榜导出" value={data.exportCounts.top} />
      </div>
    </div>
  )
}

function UsersTab() {
  const { user: currentUser } = useCommunityAuth()
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [items, setItems] = useState<AdminUser[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await communityApi.adminUsers({ q: search || undefined, page, pageSize: PAGE_SIZE })
      setItems(data.items)
      setTotal(data.total)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '加载用户失败')
    } finally {
      setLoading(false)
    }
  }, [search, page])

  useEffect(() => { void load() }, [load])

  async function changeRole(target: AdminUser) {
    setBusyId(target.id)
    try {
      await communityApi.adminSetRole(target.id, target.role === 'admin' ? 'user' : 'admin')
      toast.success(target.role === 'admin' ? '已取消管理员' : '已设为管理员')
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '操作失败')
    } finally {
      setBusyId(null)
    }
  }

  async function deleteUser(target: AdminUser) {
    setBusyId(target.id)
    try {
      await communityApi.adminDeleteUser(target.id)
      toast.success(`已删除用户 ${target.username}`)
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '删除失败')
    } finally {
      setBusyId(null)
    }
  }

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div className="space-y-4">
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(query.trim()) }}>
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索网站账号或显示名" className="max-w-sm" />
        <Button type="submit" variant="outline"><Search className="mr-1.5 size-4" />搜索</Button>
      </form>
      {loading && items.length === 0 ? (
        <div className="flex items-center gap-2 py-10 text-muted-foreground"><Loader2 className="size-4 animate-spin" />正在加载…</div>
      ) : items.length === 0 ? (
        <p className="py-10 text-sm text-muted-foreground">没有匹配的用户。</p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <Card key={item.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Users className="size-4 text-muted-foreground" />
                  <span className="font-medium">{item.displayName}</span>
                  <span className="text-sm text-muted-foreground">@{item.username}</span>
                  {item.role === 'admin' && <Badge>管理员</Badge>}
                  {item.id === currentUser?.id && <Badge variant="secondary">当前账号</Badge>}
                </div>
                <p className="text-xs text-muted-foreground">
                  豆瓣 UID：{item.doubanUid ?? '未绑定'} · 注册于 {formatTime(item.createdAt)} · 评选 {item.counts.selections} · 贴纸 {item.counts.stickers} · 贴纸画 {item.counts.stickerWalls} · 会话 {item.counts.sessions}
                </p>
              </div>
              {item.id !== currentUser?.id && (
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" disabled={busyId === item.id} onClick={() => void changeRole(item)}>
                    {item.role === 'admin' ? '取消管理员' : '设为管理员'}
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="destructive" size="sm" disabled={busyId === item.id}><Trash2 className="mr-1 size-4" />删除</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>删除用户 {item.username}？</AlertDialogTitle>
                        <AlertDialogDescription>将同时删除该用户的评选、海报、贴纸、贴纸画、点赞与上传文件，且无法恢复。</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>取消</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void deleteUser(item)}>确认删除</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>上一页</Button>
          <span className="text-muted-foreground">{page} / {pages}（共 {total} 位）</span>
          <Button variant="outline" size="sm" disabled={page >= pages || loading} onClick={() => setPage((value) => Math.min(pages, value + 1))}>下一页</Button>
        </div>
      )}
    </div>
  )
}

function MaintenanceTab() {
  const [days, setDays] = useState('90')
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<AdminMaintenanceResult | null>(null)

  async function run() {
    const retentionDays = Number(days)
    if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
      toast.error('保留天数需为 1–3650 的整数')
      return
    }
    setRunning(true)
    try {
      const data = await communityApi.adminRunMaintenance({ retentionDays })
      setResult(data)
      toast.success('维护完成')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '执行维护失败')
    } finally {
      setRunning(false)
    }
  }

  return (
    <Card className="space-y-4 p-4">
      <div className="flex items-center gap-2 text-sm font-semibold"><Database className="size-4" />数据维护</div>
      <ul className="list-inside list-disc space-y-1 text-sm text-muted-foreground">
        <li>清理已过期的登录会话（服务每 6 小时也会自动检查一次，启动时执行一次）。</li>
        <li>站点事件明细（访问 / 导出）只保留最近若干天，更早的明细按天聚合进汇总表后删除；累计访客按去重访客表统计，不会因明细清理而减少。</li>
        <li>此操作不可恢复，建议执行前备份 SQLite 数据库与上传目录。</li>
      </ul>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm">
          <span className="block text-muted-foreground">明细保留天数</span>
          <Input value={days} onChange={(event) => setDays(event.target.value)} className="w-32" inputMode="numeric" />
        </label>
        <Button onClick={() => void run()} disabled={running}>
          {running && <Loader2 className="mr-1.5 size-4 animate-spin" />}立即执行维护
        </Button>
      </div>
      {result && (
        <div className="rounded-md border bg-muted/40 p-3 text-sm">
          <p>已清理过期会话 <b>{result.sessionsPruned}</b> 条；聚合旧站点事件 <b>{result.aggregated}</b> 条并删除明细 <b>{result.pruned}</b> 条。</p>
          <p className="mt-1 text-xs text-muted-foreground">截止时间：{formatTime(result.cutoff)}（保留 {result.retentionDays} 天）</p>
        </div>
      )}
    </Card>
  )
}

function ContentTab() {
  const [kind, setKind] = useState<ContentKind>('posters')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [total, setTotal] = useState(0)
  const [posters, setPosters] = useState<AdminPoster[]>([])
  const [stickers, setStickers] = useState<AdminSticker[]>([])
  const [walls, setWalls] = useState<AdminWall[]>([])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      if (kind === 'posters') {
        const data = await communityApi.adminPosters({ page, pageSize: PAGE_SIZE })
        setPosters(data.items); setTotal(data.total)
      } else if (kind === 'stickers') {
        const data = await communityApi.adminStickers({ page, pageSize: PAGE_SIZE })
        setStickers(data.items); setTotal(data.total)
      } else {
        const data = await communityApi.adminWalls({ page, pageSize: PAGE_SIZE })
        setWalls(data.items); setTotal(data.total)
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '加载内容失败')
    } finally {
      setLoading(false)
    }
  }, [kind, page])

  useEffect(() => { void load() }, [load])

  async function remove(kindToRemove: ContentKind, pictureId: string) {
    setBusy(pictureId)
    try {
      if (kindToRemove === 'posters') await communityApi.adminDeletePoster(pictureId)
      else if (kindToRemove === 'stickers') await communityApi.adminDeleteSticker(pictureId)
      else await communityApi.adminDeleteWall(pictureId)
      toast.success('已删除')
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '删除失败')
    } finally {
      setBusy(null)
    }
  }

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {([
          ['posters', '海报 / 名单'],
          ['stickers', '贴纸'],
          ['walls', '贴纸画'],
        ] as const).map(([id, label]) => (
          <Button key={id} size="sm" variant={kind === id ? 'default' : 'outline'} onClick={() => { setKind(id); setPage(1) }}>{label}</Button>
        ))}
      </div>
      {loading && posters.length + stickers.length + walls.length === 0 ? (
        <div className="flex items-center gap-2 py-10 text-muted-foreground"><Loader2 className="size-4 animate-spin" />正在加载…</div>
      ) : total === 0 ? (
        <p className="py-10 text-sm text-muted-foreground">暂无内容。</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {kind === 'posters' && posters.map((item) => (
              <Card key={item.pictureId} className="overflow-hidden">
                <img src={item.thumbnailUrl} alt={`${item.ownerName} 的${item.posterType}海报`} className="h-40 w-full bg-muted object-contain" loading="lazy" />
                <div className="space-y-1 p-3 text-xs">
                  <p className="font-medium">{item.ownerName} <span className="text-muted-foreground">@{item.ownerUsername}</span></p>
                  <p className="text-muted-foreground">{item.posterType} · {item.mode === 'top' ? (item.topCategoryName ?? 'Top 榜') : '奥斯卡'} · 赞 {item.likeCount}</p>
                  <p className="text-muted-foreground">{formatTime(item.uploadedAt)}</p>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="destructive" size="sm" className="mt-1 w-full" disabled={busy === item.pictureId}><Trash2 className="mr-1 size-3.5" />删除</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>删除这张海报？</AlertDialogTitle>
                        <AlertDialogDescription>若该评选只剩这一张图片，会连同评选一起删除；关联点赞与图片文件将被移除，且不可恢复。</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>取消</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void remove('posters', item.pictureId)}>确认删除</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </Card>
            ))}
            {kind === 'stickers' && stickers.map((item) => (
              <Card key={item.pictureId} className="overflow-hidden">
                <img src={item.thumbnailUrl} alt={item.movieTitle ?? '贴纸'} className="h-40 w-full bg-[repeating-conic-gradient(#eee_0_25%,#fff_0_50%)] bg-[length:16px_16px] object-contain" loading="lazy" />
                <div className="space-y-1 p-3 text-xs">
                  <p className="font-medium">{item.ownerName} <span className="text-muted-foreground">@{item.ownerUsername}</span></p>
                  <p className="text-muted-foreground">{item.movieTitle ?? '未关联电影'} · 赞 {item.likeCount} · 用 {item.useCount}</p>
                  <p className="text-muted-foreground">{item.tags.join(' / ') || '无 tag'} · {formatTime(item.createdAt)}</p>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="destructive" size="sm" className="mt-1 w-full" disabled={busy === item.pictureId}><Trash2 className="mr-1 size-3.5" />删除</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>删除这张贴纸？</AlertDialogTitle>
                        <AlertDialogDescription>将删除贴纸图片、tag 关联与点赞，且无法恢复。</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>取消</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void remove('stickers', item.pictureId)}>确认删除</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </Card>
            ))}
            {kind === 'walls' && walls.map((item) => (
              <Card key={item.pictureId} className="overflow-hidden">
                <img src={item.thumbnailUrl} alt={`${item.ownerName} 的贴纸画`} className="h-40 w-full bg-muted object-contain" loading="lazy" />
                <div className="space-y-1 p-3 text-xs">
                  <p className="font-medium">{item.ownerName} <span className="text-muted-foreground">@{item.ownerUsername}</span></p>
                  <p className="text-muted-foreground">贴纸 {item.stickerCount} · 赞 {item.likeCount}</p>
                  <p className="text-muted-foreground">{formatTime(item.createdAt)}</p>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="destructive" size="sm" className="mt-1 w-full" disabled={busy === item.pictureId}><Trash2 className="mr-1 size-3.5" />删除</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>删除这张贴纸画？</AlertDialogTitle>
                        <AlertDialogDescription>将删除贴纸画图片及点赞，且无法恢复。</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>取消</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void remove('walls', item.pictureId)}>确认删除</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </Card>
            ))}
          </div>
          {pages > 1 && (
            <div className="flex items-center justify-center gap-3 text-sm">
              <Button variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>上一页</Button>
              <span className="text-muted-foreground">{page} / {pages}（共 {total} 项）</span>
              <Button variant="outline" size="sm" disabled={page >= pages || loading} onClick={() => setPage((value) => Math.min(pages, value + 1))}>下一页</Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
