import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, Medal, Trophy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { communityApi, type CustomLibraryItem, type SelectionStatsGroup } from '@/lib/communityApi'
import { customNameKey } from '@/shared/customLibrary'
import { useStore } from '@/store'
import { AWARDS } from '@/data/awards'
import { ALL_TOP_CATEGORIES, TOP_CATEGORY_GROUPS } from '@/data/topCategories'

type StatsSection = {
  key: string
  label: string
  groups: { id: string; name: string; description: string; required: boolean; entries: SelectionStatsGroup['entries'] }[]
}

export default function CommunityRankings() {
  const { movies } = useStore()
  const [mode, setMode] = useState<'oscars' | 'top'>('oscars')
  const [groups, setGroups] = useState<SelectionStatsGroup[]>([])
  const [libraryItems, setLibraryItems] = useState<CustomLibraryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  /** 大类折叠状态：奥斯卡「传统奖项」与 Top「类型」默认展开，其余默认折叠，key = `oscars:classic` / `top:genre` */
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({ 'oscars:classic': true, 'top:genre': true })

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [statsResult, libraryResult] = await Promise.all([
        communityApi.selectionStats(mode),
        communityApi.customLibrary({ kind: mode === 'oscars' ? 'award' : 'topCategory', sort: 'uses', limit: 20 })
          .catch(() => ({ items: [] as CustomLibraryItem[] })),
      ])
      setGroups(statsResult.groups)
      setLibraryItems(libraryResult.items)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '统计加载失败')
    } finally {
      setLoading(false)
    }
  }, [mode])
  useEffect(() => { void load() }, [load])

  /** 当前模式下的大类分组（奥斯卡：传统/可选；Top：类型/主题/导演/自定义） */
  const sections = useMemo(() => {
    const localById = new Map(movies.map((movie) => [movie.id, movie]))
    const enrichedGroups = groups.map((group) => ({
      ...group,
      entries: group.entries.map((entry) => {
        const local = localById.get(entry.movieId)
        return {
          ...entry,
          directors: entry.directors || local?.directors.map((director) => director.name).join(' / ') || '',
          doubanRating: entry.doubanRating ?? local?.doubanRating ?? null,
        }
      }),
    }))
    const byId = new Map(enrichedGroups.map((group) => [group.id, group]))
    // 自定义奖项 / 自定义 Top 类别按归一化名称合并（id 形如 custom-name:<nameKey>），只按自定义库使用量前 20 展示。
    const customEntries = (name: string) => byId.get(`custom-name:${customNameKey(name)}`)?.entries ?? []
    const customGroups = libraryItems
      .filter((item) => item.kind === (mode === 'oscars' ? 'award' : 'topCategory'))
      .map((item) => ({
        id: `custom-name:${customNameKey(item.name)}`,
        name: item.name,
        description: `使用量 ${item.useCount} 次 · 点赞 ${item.likeCount}`,
        required: false,
        entries: customEntries(item.name),
      }))
    if (mode === 'oscars') {
      const builtIn = AWARDS.map((award) => ({
        id: award.id, name: award.name, description: award.description, required: award.required,
        entries: byId.get(award.id)?.entries ?? [],
      }))
      const sections: StatsSection[] = [
        { key: 'oscars:classic', label: '传统奖项', groups: builtIn.filter((award) => award.required) },
        { key: 'oscars:optional', label: '可选奖项', groups: builtIn.filter((award) => !award.required) },
      ]
      if (customGroups.length > 0) sections.push({ key: 'oscars:custom', label: '自定义奖项', groups: customGroups })
      return sections.filter((section) => section.groups.length > 0)
    }
    const builtIn = ALL_TOP_CATEGORIES.map(([id, name]) => ({ id, name, description: '', required: false, entries: byId.get(id)?.entries ?? [] }))
    const result: StatsSection[] = TOP_CATEGORY_GROUPS.map((definition) => {
      const ids = new Set<string>(definition.items.map(([id]) => id))
      return {
        key: `top:${definition.key}`,
        label: definition.label,
        groups: builtIn.filter((category) => ids.has(category.id)),
      }
    }).filter((section) => section.groups.length > 0)
    if (customGroups.length > 0) result.push({ key: 'top:custom', label: '自定义类别', groups: customGroups })
    return result
  }, [groups, libraryItems, mode, movies])

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 border-b pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-serif text-xl font-bold text-[#1b4332]">众人所评</h3>
          <p className="mt-1 text-sm text-muted-foreground">按最终获奖与 Top 入榜统计，每个奖项或类别固定展示前十名。</p>
        </div>
        <div className="flex rounded-md border p-1" aria-label="统计模式">
          <Button variant={mode === 'oscars' ? 'default' : 'ghost'} size="sm" onClick={() => setMode('oscars')}><Trophy className="mr-1.5 h-4 w-4" />奥斯卡</Button>
          <Button variant={mode === 'top' ? 'default' : 'ghost'} size="sm" onClick={() => setMode('top')}><Medal className="mr-1.5 h-4 w-4" />Top 榜</Button>
        </div>
      </div>
      {loading ? (
        <div className="flex min-h-48 items-center justify-center text-muted-foreground"><Loader2 className="mr-2 h-5 w-5 animate-spin" />正在汇总评选</div>
      ) : error ? (
        <div className="rounded-md border border-destructive/30 p-8 text-center"><p className="text-sm text-destructive">{error}</p><Button className="mt-4" variant="outline" onClick={() => void load()}>重新加载</Button></div>
      ) : (
        <div className="space-y-4">
          {sections.map((section) => {
            const open = !!openSections[section.key]
            return (
              <div key={section.key} className="rounded-md border bg-card">
                <button
                  type="button"
                  aria-expanded={open}
                  className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
                  onClick={() => setOpenSections((prev) => ({ ...prev, [section.key]: !prev[section.key] }))}
                >
                  <span className="flex items-center gap-2">
                    {open ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                    <span className="font-bold">{section.label}</span>
                    <span className="text-xs text-muted-foreground">{section.groups.length} 个{mode === 'oscars' ? '奖项' : '类别'}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{open ? '收起' : '展开'}</span>
                </button>
                {open && (
                  <div className="grid items-start gap-4 border-t p-4 lg:grid-cols-2">
                    {section.groups.map((group) => (
                      <article key={group.id} className="min-w-0 rounded-md border bg-card">
                        <header className="flex items-center gap-2 border-b px-4 py-3">
                          <h4 className="shrink-0 font-bold">{group.name}</h4>
                          {group.description && (
                            <span className="hidden min-w-0 truncate text-xs text-muted-foreground md:inline" title={group.description}>· {group.description}</span>
                          )}
                        </header>
                        {group.entries.length ? (
                          <ol className="divide-y">
                            {group.entries.map((entry, index) => (
                              <li key={`${entry.movieId}-${entry.personName ?? ''}`} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                                <span className={`w-6 shrink-0 text-center font-serif font-bold ${index < 3 ? 'text-[#9b7b12]' : 'text-muted-foreground'}`}>{index + 1}</span>
                                <div className="flex min-w-0 flex-1 items-baseline gap-2">
                                  <p className="min-w-0 flex-1 truncate" title={entry.personName ? `${entry.personName} · ${entry.title}` : entry.title}>
                                    {entry.personName && <span className="font-medium">{entry.personName} · </span>}{entry.title}
                                  </p>
                                  <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground" title={`导演 ${entry.directors || '—'}`}>
                                    导演 {entry.directors || '—'}
                                  </span>
                                  <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                                    豆瓣 <b className="font-semibold text-[#e09015]">{entry.doubanRating?.toFixed(1) ?? '—'}</b>
                                  </span>
                                </div>
                                <span className="shrink-0 font-mono text-xs text-[#1b4332]">{entry.count} 次</span>
                              </li>
                            ))}
                          </ol>
                        ) : <p className="px-4 py-6 text-center text-sm text-muted-foreground">暂无评选记录</p>}
                      </article>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
