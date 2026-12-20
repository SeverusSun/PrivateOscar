import type { MovieEntry, MovieStatus, Profile } from '@/types'
import { largePoster } from './storage'

const BASE = '/api/douban'

async function fetchJson(path: string): Promise<any> {
  const r = await fetch(BASE + path)
  if (!r.ok) {
    if (r.status === 404 && path.startsWith('/user/')) throw new Error('未找到该用户，请检查 ID 是否正确')
    throw new Error(`豆瓣接口返回 ${r.status}`)
  }
  return r.json()
}

/** 从用户输入中解析豆瓣用户 id：支持纯 uid、people 链接、域名空间链接 */
export function parseUid(input: string): string {
  const s = input.trim()
  if (!s) throw new Error('请输入豆瓣用户 ID 或主页链接')
  const m = s.match(/(?:people|\/user)\/([A-Za-z0-9_-]+)/)
  if (m) return m[1]
  if (/^[A-Za-z0-9_-]+$/.test(s)) return s
  throw new Error('无法识别的账号格式，请输入用户 ID 或 https://www.douban.com/people/xxx 链接')
}

export async function fetchUser(uid: string): Promise<Profile> {
  const data = await fetchJson(`/user/${uid}`)
  if (!data || !data.id) throw new Error('未找到该用户，请检查 ID 是否公开可访问')
  return {
    uid: data.id,
    name: data.name || data.uid || uid,
    avatar: data.avatar || '',
    syncedAt: new Date().toISOString(),
  }
}

function mapStatus(s: string): MovieStatus {
  if (s === 'collect' || s === 'P' || s === 'done') return 'done'
  if (s === 'do' || s === 'F' || s === 'doing') return 'doing'
  return 'wish'
}

function mapInterest(it: any, includeTv: boolean): MovieEntry | null {
  const sub = it.subject
  if (!sub) return null
  // 默认只收电影词条；勾选「包含动画/剧集」后同时收录剧集（动画电影本就属于 movie 类型）
  if (sub.type !== 'movie' && !(includeTv && sub.type === 'tv')) return null
  const pic = sub.pic?.large || sub.pic?.normal || sub.cover_url || sub.cover?.large || ''
  return {
    id: String(sub.id),
    title: sub.title || '',
    originalTitle: sub.original_title || '',
    year: sub.year ? String(sub.year) : '',
    poster: largePoster(pic),
    intro: sub.intro || sub.card_subtitle || '',
    doubanRating: typeof sub.rating?.value === 'number' ? sub.rating.value : null,
    ratingCount: sub.rating?.count || 0,
    genres: sub.genres || [],
    countries: Array.isArray(sub.countries) ? sub.countries : [],
    directors: (sub.directors || sub.director || []).map((d: any) => {
      const name = typeof d === 'string' ? d : (d?.name ?? '')
      return { id: String(d?.id ?? ''), name }
    }),
    actors: (sub.actors || []).slice(0, 8).map((a: any) => {
      const name = typeof a === 'string' ? a : (a?.name ?? '')
      return { id: String(a?.id ?? ''), name }
    }),
    status: mapStatus(it.status),
    markedAt: it.create_time || '',
    userRating: typeof it.rating?.value === 'number' ? it.rating.value : null,
    shortComment: it.comment || '',
    longReview: '',
  }
}

/** 并发限制地补全词条详情（简介 / 演职员） */
async function enrichDetails(movies: MovieEntry[], concurrency = 4): Promise<MovieEntry[]> {
  // 缺简介、缺演员或缺导演时都去补一次：手动同步/旧数据可能只有片名，导演筛选依赖 directors
  const queue = movies.filter((m) => !m.intro || !m.actors?.length || !m.directors?.length)
  let idx = 0
  async function worker() {
    while (idx < queue.length) {
      const m = queue[idx++]
      try {
        const d = await fetchJson(`/movie/${m.id}`)
        m.intro = m.intro || d.intro || d.link2 || ''
        if ((!m.directors?.length || !m.actors?.length) && Array.isArray(d.directors)) {
          m.directors = d.directors.slice(0, 4).map((x: any) => ({ id: String(x.id ?? ''), name: x.name }))
          m.actors = (d.actors || []).slice(0, 8).map((x: any) => ({ id: String(x.id ?? ''), name: x.name }))
        }
        if (!m.genres?.length && d.genres) m.genres = d.genres
        if (!m.countries?.length && Array.isArray(d.countries)) m.countries = d.countries
      } catch {
        /* 单条失败可忽略 */
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
  return movies
}

/**
 * 补全缺少导演信息的影片（导演类 Top 榜选片使用）。
 * 豆瓣「看过/想看」列表接口自带 directors，但手动同步失败、早期数据可能为空；
 * 这里按影片 id 请求详情并补齐导演（顺带补全缺失的演员/简介/题材/地区）。
 */
export async function fetchMovieDirectors(movies: MovieEntry[], concurrency = 4): Promise<MovieEntry[]> {
  const queue = movies.filter((m) => !(m.directors?.length))
  let idx = 0
  const filled: MovieEntry[] = []
  async function worker() {
    while (idx < queue.length) {
      const m = queue[idx++]
      try {
        const d = await fetchJson(`/movie/${m.id}`)
        if (Array.isArray(d.directors) && d.directors.length) {
          m.directors = d.directors.slice(0, 4).map((x: any) => ({ id: String(x.id ?? ''), name: x.name }))
        }
        if (!m.actors?.length && Array.isArray(d.actors)) {
          m.actors = d.actors.slice(0, 8).map((x: any) => ({ id: String(x.id ?? ''), name: x.name }))
        }
        if (!m.intro && (d.intro || d.link2)) m.intro = d.intro || d.link2 || ''
        if (!m.genres?.length && Array.isArray(d.genres)) m.genres = d.genres
        if (!m.countries?.length && Array.isArray(d.countries)) m.countries = d.countries
        if (m.directors?.length) filled.push(m)
      } catch {
        /* 单条失败可忽略，下次再补 */
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
  return filled
}

/** 尽力同步用户的长篇影评，按 subject id 合并；失败则跳过（可手动补录） */
async function fetchLongReviews(uid: string): Promise<Record<string, string>> {
  const map: Record<string, string> = {}
  try {
    let start = 0
    for (let page = 0; page < 10; page++) {
      const data = await fetchJson(`/user/${uid}/reviews?start=${start}&count=20`)
      const items: any[] = data.reviews || data.items || []
      if (!items.length) break
      for (const r of items) {
        const sid = String(r.subject?.id || r.subject_id || '')
        if (sid && !map[sid]) map[sid] = r.title ? `${r.title}\n\n${r.abstract || ''}` : r.abstract || ''
      }
      start += items.length
      if (items.length < 20) break
    }
  } catch {
    /* 接口不可用时静默跳过 */
  }
  return map
}

export interface SyncProgress {
  phase: string
  done: number
  total: number
}

/** 同步某豆瓣账户的全部电影词条（想看 / 在看 / 看过）；options.includeTv 时一并同步剧集 */
export async function syncMovies(
  uid: string,
  onProgress?: (p: SyncProgress) => void,
  options?: { includeTv?: boolean }
): Promise<MovieEntry[]> {
  const includeTv = options?.includeTv ?? false
  onProgress?.({ phase: '正在获取书影音档案…', done: 0, total: 0 })
  const all: MovieEntry[] = []
  const seen = new Set<string>()
  const types = includeTv ? ['movie', 'tv'] : ['movie']
  for (const type of types) {
    let start = 0
    let total = Infinity
    let pages = 0
    // 豆瓣单页偶尔会少返回几条（49/47），不能以“短页”作为结束条件，
    // 必须以接口返回的 total 为准，否则会在第 2~3 页提前停止（曾导致 491 条只同步到 143 条）。
    while (start < total && pages < 300) {
      pages++
      const data = await fetchJson(`/user/${uid}/interests?type=${type}&start=${start}&count=50&order_by=time`)
      const items: any[] = data.interests || []
      if (typeof data.total === 'number') total = data.total
      if (!items.length) break
      for (const it of items) {
        const m = mapInterest(it, includeTv)
        if (m && !seen.has(m.id)) {
          seen.add(m.id)
          all.push(m)
        }
      }
      start += items.length
      onProgress?.({ phase: type === 'tv' ? '正在获取剧集档案…' : '正在获取书影音档案…', done: all.length, total })
      await new Promise((r) => setTimeout(r, 350)) // 放缓请求节奏，避免触发豆瓣限流
    }
  }

  onProgress?.({ phase: '正在补全影片详情…', done: 0, total: all.length })
  let done = 0
  const queue = all.filter((m) => !m.intro || !m.actors?.length || !m.directors?.length)
  let idx = 0
  async function worker() {
    while (idx < queue.length) {
      const m = queue[idx++]
      try {
        const d = await fetchJson(`/movie/${m.id}`)
        m.intro = m.intro || d.intro || ''
        if (Array.isArray(d.directors)) {
          m.directors = d.directors.slice(0, 4).map((x: any) => ({ id: String(x.id ?? ''), name: x.name }))
          m.actors = (d.actors || []).slice(0, 8).map((x: any) => ({ id: String(x.id ?? ''), name: x.name }))
        }
        if (!m.genres.length && d.genres) m.genres = d.genres
      } catch { /* 忽略单条失败 */ }
      done++
      onProgress?.({ phase: '正在补全影片详情…', done, total: queue.length })
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))

  onProgress?.({ phase: '正在获取长篇影评…', done: 0, total: all.length })
  const reviews = await fetchLongReviews(uid)
  for (const m of all) if (reviews[m.id]) m.longReview = reviews[m.id]

  return all
}

export { enrichDetails }

/** 演职员条目（豆瓣 credits 接口） */
export interface CreditEntry {
  id: string
  name: string
  avatar: string
  category: string
}

/** 抓取某影片的演职员列表（含照片），用于人物奖项自动匹配 */
export async function fetchCredits(movieId: string): Promise<CreditEntry[]> {
  const data = await fetchJson(`/movie/${movieId}/credits?start=0&count=50`)
  return (data.items || []).map((x: any) => ({
    id: String(x.id),
    name: x.name || '',
    avatar: x.avatar?.large || x.avatar?.normal || '',
    category: x.category || x.simple_character || '',
  }))
}

/** 去掉人名里的间隔号、空白与大小写差异，便于比较 */
function normalizePersonName(value: string): string {
  return value.replace(/[·・\s\-‐–—]/g, '').toLowerCase()
}

/**
 * 按导演姓名在豆瓣网页搜索中匹配影人条目，返回其头像 URL（找不到返回空字符串）。
 * 用于报头导演头像兜底：当影库里该导演的影片缺少 director 信息、或演职员缓存尚未加载时，
 * 仍能直接拿到导演照片。网页搜索会对影人条目返回带 /celebrity/ 的 cover_url。
 */
export async function fetchDirectorAvatar(name: string): Promise<string> {
  const q = name.trim()
  if (!q) return ''
  const html = await fetchMovieText(`/subject_search?search_text=${encodeURIComponent(q)}&cat=1002`)
  const data = extractWindowData(html)
  const target = normalizePersonName(q)
  for (const it of (data.items || []) as any[]) {
    const cover = String(it?.cover_url || '')
    if (!cover.includes('/celebrity/')) continue
    const title = String(it?.title || '').replace(/\u200e/g, '').trim()
    const head = title.split(/\s+/)[0] || ''
    const normTitle = normalizePersonName(title)
    // 影人条目标题形如「英格玛·伯格曼 Ingmar Bergman」：优先比较中文名前缀，再做一次完整比较兜底
    if (normalizePersonName(head) === target || normTitle === target || normTitle.startsWith(target)) return cover
  }
  return ''
}

/* ---------- 网页版影片搜索（手动同步用） ---------- */

/** 经 movie.douban.com 代理抓取网页文本（/api/douban-movie） */
async function fetchMovieText(path: string): Promise<string> {
  const r = await fetch(`/api/douban-movie${path}`)
  if (!r.ok) throw new Error(`豆瓣接口返回 ${r.status}`)
  return r.text()
}

/** 从 HTML 中提取 window.__DATA__ = {...} 内嵌 JSON（括号配平，兼容字符串转义） */
function extractWindowData(html: string): any {
  const marker = 'window.__DATA__ = '
  const i = html.indexOf(marker)
  if (i < 0) throw new Error('解析豆瓣搜索页失败')
  const start = html.indexOf('{', i)
  let depth = 0
  let inStr = false
  let esc = false
  for (let j = start; j < html.length; j++) {
    const c = html[j]
    if (inStr) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === '"') inStr = false
    } else if (c === '"') inStr = true
    else if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return JSON.parse(html.slice(start, j + 1))
    }
  }
  throw new Error('解析豆瓣搜索页失败')
}

/** 豆瓣搜索页的一条影片结果 */
export interface DoubanSearchResult {
  id: string
  title: string
  year: string
  poster: string
  doubanRating: number | null
  ratingCount: number
  /** 导演/演员行，用于列表里辅助辨识 */
  subtitle: string
}

const SEARCH_PAGE_SIZE = 20

/**
 * 豆瓣网页版影片搜索（subject_search）：片名、导演名、演员名均可命中。
 * 返回前 20 条电影词条，滤掉影人条目与占位行。
 */
export async function searchDoubanMovies(query: string): Promise<DoubanSearchResult[]> {
  const q = query.trim()
  if (!q) return []
  const html = await fetchMovieText(`/subject_search?search_text=${encodeURIComponent(q)}&cat=1002`)
  const data = extractWindowData(html)
  const out: DoubanSearchResult[] = []
  for (const it of (data.items || []) as any[]) {
    if (!it || typeof it.id !== 'number' || !it.title || !it.cover_url) continue
    if (String(it.cover_url).includes('/celebrity/')) continue // 影人条目
    const rawTitle = String(it.title).replace(/\u200e/g, '').trim()
    const ym = rawTitle.match(/[(（](\d{4})[)）]\s*$/)
    out.push({
      id: String(it.id),
      title: (ym ? rawTitle.slice(0, ym.index) : rawTitle).trim(),
      year: ym ? ym[1] : '',
      poster: String(it.cover_url),
      doubanRating: typeof it.rating?.value === 'number' ? it.rating.value : null,
      ratingCount: typeof it.rating?.count === 'number' ? it.rating.count : 0,
      subtitle: typeof it.abstract_2 === 'string' ? it.abstract_2 : '',
    })
    if (out.length >= SEARCH_PAGE_SIZE) break
  }
  return out
}

/** 手动同步：把搜索结果转成影库词条（默认状态为「看过」，由调用方按用户所选状态覆盖；记录时间为当前） */
export function searchResultToEntry(s: DoubanSearchResult): MovieEntry {
  return {
    id: s.id,
    title: s.title,
    originalTitle: '',
    year: s.year,
    poster: s.poster,
    intro: '',
    doubanRating: s.doubanRating,
    ratingCount: s.ratingCount,
    genres: [],
    directors: [],
    actors: [],
    status: 'done',
    markedAt: new Date().toISOString(),
    userRating: null,
    shortComment: '',
    longReview: '',
  }
}
