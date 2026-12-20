import { useEffect, useRef, useState } from 'react'
import { toPng } from 'html-to-image'
import { ListOrdered, Download, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import TextStyleControls, { LocalFontLoaderButton, loadTextGroups, saveTextGroups, DEFAULT_TEXT_GROUPS, groupStyleRules, type PosterTextGroups, type PosterTextStyle } from '@/components/TextStyleControls'
import { useStore } from '@/store'
import { proxiedImage } from '@/lib/storage'
import { getCachedCredits, getCachedDirectorAvatar, resolvePerson, saveCachedDirectorAvatar, useCreditsLoader } from '@/lib/persons'
import { fetchDirectorAvatar } from '@/lib/douban'
import { embedJpegPictureId } from '@/lib/posterMeta'
import { createSelectionSnapshot } from '@/lib/selection'
import { communityApi, dataUrlToBlob, type ExportDraft } from '@/lib/communityApi'
import { trackPosterExport } from '@/lib/communityEvents'
import UploadPosterDialog from '@/components/UploadPosterDialog'
import ExportSuccessDialog from '@/components/ExportSuccessDialog'
import SiteQrFooter, { useSiteQrCode } from '@/components/SiteQrFooter'
import oscarUrl from '@/assets/oscar.png'
import type { AwardDef } from '@/types'
import { normalizeName, topCategoryKind } from '@/data/topCategories'

/**
 * Top 榜（Top N）海报与导出页。
 *
 * 数据流
 * - 「评选」页把名次、影片/人物与颁奖词写进 store.topPicks（键为名次的字符串，如 '1'），本文件只负责渲染与导出。
 * - 海报固定 1080px 宽，高度随名次数量与网格行数变化；页面预览用 CSS transform 缩放，导出时用 html-to-image 按 pixelRatio 重新渲染（不受预览缩放影响）。
 * - 导出产物是 JPEG：白底合成后写入 EXIF ImageUniqueID（= 本次导出的图片 UUID），并生成 UploadPosterDialog 所需的上传草稿；
 *   同一份评选重复导出时由后端按「绑定 UID + 模式 + 范围 + Top 类别 + 图片类型」检测冲突，可选择覆盖（清零旧点赞）或另建。
 *
 * 两种版式
 * - layout.cols = 1：列表版式——海报列 + 信息列（名次/电影名/人物名/评分四行）+ 可选颁奖词列，三列作为整块水平居中，海报列上下对齐。
 * - layout.cols > 1：网格版式——x 列 × y 行，每格 = 名次 + 海报/人物照 + 电影名 + 人物名 + 评分（+ 可选颁奖词）。
 * - cols 与 rows 互斥：选择列数时行数自动、选择行数时列数自动（见下方两组 select 的 onChange 与 TopPoster 中的 cols 推导）。
 */

/** 烫金主色：标题、名次、分隔线、头像描边 */
const GOLD = '#c9a227'
/** 豆瓣评分与我的星级（橙色） */
const RATING_ORANGE = '#e09015'
/** 榜单标题：书法体（与奥斯卡海报一致） */
const TITLE_FONT = '"KaiTi", "STKaiti", "KaiTi SC", "楷体", "Noto Serif SC", serif'

/** Top 榜「导演」类别的合成奖项定义：复用 resolvePerson 的导演照片自动匹配 */
const TOP_DIRECTOR_AWARD: AwardDef = { id: 'top-director', name: '导演 Top', description: '', required: false, kind: 'manual' }

/**
 * 海报内使用的五星显示。
 * @param value 0–5 的评分（四舍五入取整）；null / undefined 表示未评分，五颗星全部只描边不填充。
 * @param size 单颗星边长（px），默认 14；海报里会按文字样式缩放后的字号传入。
 */
function StarRow({ value, size = 14 }: { value: number | null; size?: number }) {
  const filled = value == null ? 0 : Math.round(value)
  return (
    <span className="inline-flex items-center gap-0.5">
      {Array.from({ length: 5 }, (_, i) => (
        <svg key={i} width={size} height={size} viewBox="0 0 24 24" fill={i < filled ? RATING_ORANGE : 'none'} stroke={RATING_ORANGE} strokeWidth="1.5">
          <path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2z" />
        </svg>
      ))}
    </span>
  )
}

/**
 * 榜单海报本体（纯展示，不参与交互；宽 1080，供 html-to-image 截图）。
 *
 * 结构：报头（小金人 / 标题+副标题 / 用户头像或导演头像）→ 金色分隔线 → 名次内容（列表或网格）→ 页脚日期。
 * 所有「pt-*」类名是文字样式覆盖的锚点：pt-title（标题/副标题）、pt-info（名次/电影信息）、pt-citation（颁奖词），
 * 由 TextStyleControls 生成 <style> 规则按组覆盖字体、字号、颜色。
 *
 * @param showAvatar 报头是否显示用户头像（导演类别下与导演头像互斥，由父组件传入生效值）；关闭时用等宽占位，避免标题左右偏移
 * @param showDirectorAvatar 导演类别下报头是否显示导演头像（与用户头像互斥）
 * @param showOscar 报头是否显示小金人；关闭时同样用占位保持居中
 * @param medal 前三名是否使用金银铜色调（名次文字 + 行/格淡色底）
 * @param showCitation 是否显示颁奖词（列表版式即右侧栏，网格版式即格子底部）
 * @param layout 词条排列：cols 为每行个数（null 表示按 rows 推导），rows 为固定行数（null 自动）
 * @param customTitle 自定义榜单标题；留空回退到「用户名 + 年份/光影生涯 + 类别 + Top N」
 * @param customSubtitle 自定义副标题；留空回退到「PERSONAL TOP N」
 * @param textGroups 三组文字样式（标题/副标题、奖项名/电影信息、颁奖词）
 * @param nameOnly 仅显示名称：普通类别为「仅显示电影名」（只留名次 + 电影名），人物类别（导演/男演/女演）为「仅显示人物名」（只留名次 + 人物名）；关闭时人物类别依次显示 人物 / 电影名 / 豆瓣评分-用户评分
 */
function TopPoster({ showAvatar, showDirectorAvatar, showOscar, medal, showCitation, layout, nameOnly, showQr, qrUrl, customTitle, customSubtitle, textGroups = DEFAULT_TEXT_GROUPS, directorAvatar }: { showAvatar: boolean; showDirectorAvatar: boolean; showOscar: boolean; medal: boolean; showCitation: boolean; layout: { cols: number | null; rows: number | null }; nameOnly?: boolean; showQr: boolean; qrUrl: string; customTitle?: string; customSubtitle?: string; textGroups?: PosterTextGroups; directorAvatar?: string }) {
  const { profile, year, yearMode, career, topN, topCategory, topPicks, movieById, movies } = useStore()
  // 三组文字样式：标题/副标题、奖项名/电影信息、颁奖词
  const gt = textGroups.title
  const gi = textGroups.info
  const gc = textGroups.citation
  const fst = (px: number) => Math.round(px * gt.scale)
  const fsi = (px: number) => Math.round(px * gi.scale)
  const fsc = (px: number) => Math.round(px * gc.scale)
  // 人物类类别：海报优先用人物照（导演/男演/女演），电影类类别用电影海报
  const isPersonCategory = topCategory === '导演' || topCategory === '男演' || topCategory === '女演'
  // 导演类别（Top 类别选择某个导演）：报头可切换为「导演头像」，与用户头像互斥
  const isDirectorCategory = topCategoryKind(topCategory) === 'director'
  // 导演姓名归一化后用于在入选影片人物资料 / 演职员缓存中匹配该导演的照片
  const directorNorm = isDirectorCategory ? normalizeName(topCategory) : ''
  // 标题/副标题：用户自定义优先，否则按范围（光影生涯 / 标记年份 / 上映年份）与类别自动拼接
  const heading =
    customTitle?.trim() ||
    `${profile?.name ? profile.name + ' ' : ''}${career ? '光影生涯' : `${year}${yearMode === 'release' ? '上映' : ''}`} ${topCategory} Top ${topN}`
  const subtitle = customSubtitle?.trim() || `PERSONAL TOP ${topN}`
  // 生效列数：显式选了列数就用它；只选了行数时按「总名次 / 行数」向上取整推导；都没有则回退列表版式（1 列）。
  // 上限 4 列，避免网格过窄导致片名不可读。
  const cols = Math.max(1, Math.min(4, layout.cols ?? (layout.rows ? Math.ceil(topN / layout.rows) : 1)))
  const isGrid = cols > 1
  // 网格要铺的格子数：显式指定行数时按 cols×rows 取整（不足则补「待定」格）；否则只铺到实际名次数。
  // 列表版式始终只铺 topN 个名次。
  const cellCount = isGrid && layout.rows ? Math.max(cols * layout.rows, topN) : topN
  const ranks = Array.from({ length: cellCount }, (_, i) => i + 1)
  // 列表版式的颁奖词列宽：取全榜最长一条颁奖词估算所需宽度（200–320px）。
  // 关键点：所有行用同一个宽度，整行居中时各行总宽一致，海报列才会上下对齐；
  // 若按每行各自的内容算宽度，行宽不同会让整行居中位置左右漂移，海报就对不齐了。
  const listCitationLengths = ranks.map((rank) => {
    const pick = topPicks[String(rank)]
    if (!pick) return 0
    return (pick.citation?.trim() || movieById(pick.movieId)?.shortComment.trim() || '').length
  })
  // 全榜都没有颁奖词时不保留空列（否则整块会被一个空列挤偏）
  const listHasCitation = Math.max(0, ...listCitationLengths) > 0
  // 0.98 是给斜体/引号留的余量；字号取颁奖词组缩放后的 16px，保证最长一条尽量单行显示
  const listCitationWidth = showCitation && listHasCitation ? Math.min(320, Math.max(120, Math.round(Math.max(0, ...listCitationLengths) * fsc(16) * 0.98))) : 0
  // 列表版式信息列宽：按全榜最“占宽”的一行估宽（名次行约 150px，片名/人物名按基础字号估宽），
  // 再夹在 200–440 之间。短榜单的信息列会收紧，三列更紧凑；各行共用同一宽度，海报仍然对齐。
  const listInfoWidth = Math.min(
    440,
    Math.max(
      200,
      ...ranks.map((rank) => {
        const pick = topPicks[String(rank)]
        const movie = pick ? movieById(pick.movieId) : undefined
        if (!movie || !pick) return 200
        const movieTitleText = `《${movie.title}》`
        const personText = isPersonCategory
          ? (resolvePerson(TOP_DIRECTOR_AWARD, { movieId: movie.id, person: pick.person }, movie)?.name ?? '')
          : movie.directors.map((d) => d.name).join(' / ')
        // 人物类别：主行是人物名、副行是电影名；其他类别：主行是电影名、副行是导演名。
        // 仅显示名称时只保留主行，副行的宽度不计入信息列。
        const primaryText = isPersonCategory ? personText : movieTitleText
        const secondaryText = isPersonCategory ? movieTitleText : personText
        return Math.max(150, primaryText.length * fsi(15), nameOnly ? 0 : secondaryText.length * fsi(12))
      }),
    ),
  )
  // 演职员数据用于人物照片匹配：人物类类别（导演/男演/女演）与具体导演类别都需要加载 credits；
  // 具体导演类别额外加载影库中该导演的前几部影片，没选片时也能在缓存里找到导演头像
  const needsCredits = isPersonCategory || isDirectorCategory
  const creditMovieIds = needsCredits
    ? [
        ...new Set([
          ...ranks.map((r) => topPicks[String(r)]?.movieId).filter((id): id is string => !!id),
          ...(isDirectorCategory
            ? movies
                .filter((m) => m.directors?.some((d) => normalizeName(d.name) === directorNorm))
                .slice(0, 4)
                .map((m) => m.id)
            : []),
        ]),
      ]
    : []
  useCreditsLoader(creditMovieIds)
  // 报头导演头像：
  // - 导演组里的某个导演类别：取该导演的照片（优先入选影片的手动/豆瓣照片，其次该导演影片的演职员缓存）
  // - 类型组的「导演」类别（最佳导演榜单）：取榜首名次对应导演的照片
  const headerDirector = (() => {
    const resolvedPick = (rank: number) => {
      const pick = topPicks[String(rank)]
      if (!pick) return null
      const movie = movieById(pick.movieId)
      if (!movie) return null
      const resolved = resolvePerson(TOP_DIRECTOR_AWARD, { movieId: movie.id, person: pick.person }, movie)
      return resolved.image ? { resolved, movie } : null
    }
    if (isDirectorCategory) {
      for (const rank of ranks) {
        const item = resolvedPick(rank)
        if (!item) continue
        const { resolved, movie } = item
        const nameMatched = Boolean(resolved.name) && normalizeName(resolved.name) === directorNorm
        const movieMatched = movie.directors?.some((d) => normalizeName(d.name) === directorNorm)
        if (nameMatched || (!resolved.name && movieMatched)) return { image: resolved.image, manual: resolved.manual }
      }
      for (const movie of movies) {
        if (!movie.directors?.some((d) => normalizeName(d.name) === directorNorm)) continue
        const matched = getCachedCredits(movie.id)?.find((c) => c.avatar && normalizeName(c.name) === directorNorm)
        if (matched?.avatar) return { image: matched.avatar, manual: false }
      }
      // 兜底：按导演姓名从豆瓣网页搜索取影人头像（不依赖影库 directors 元数据或演职员缓存）
      if (directorAvatar) return { image: directorAvatar, manual: false }
      return null
    }
    if (topCategory === '导演') {
      for (const rank of ranks) {
        const item = resolvedPick(rank)
        if (item) return { image: item.resolved.image, manual: item.resolved.manual }
      }
    }
    return null
  })()
  return (
    <div
      id="top-poster"
      className="bg-[#f6f6f0] px-12 py-8"
      style={{ width: 1080, fontFamily: '"Noto Serif SC", "Songti SC", serif' }}
    >
      {/* 自定义文字颜色/字体（按组覆盖，留空则用默认配色与字体） */}
      {gt.color || gt.font || gi.color || gi.font || gc.color || gc.font ? (
        <style>{[
          groupStyleRules('#top-poster', 'pt-title', gt),
          groupStyleRules('#top-poster', 'pt-info', gi),
          groupStyleRules('#top-poster', 'pt-citation', gc),
        ].filter(Boolean).join('\n')}</style>
      ) : null}
      {/* 报头：小金人（可关） + 标题/副标题 + 用户头像或导演头像（导演类别）；关闭时用等宽占位保持标题居中 */}
      <div className="flex items-center justify-between">
        {showOscar ? (
          <img src={oscarUrl} alt="奥斯卡小金人" style={{ width: 36 }} crossOrigin="anonymous" />
        ) : (
          <div style={{ width: 22 }} />
        )}
        <div className="pt-title flex-1 text-center">
          <div className="tracking-[0.35em] text-[#6b7280]" style={{ fontSize: fst(16) }}>{subtitle}</div>
          <div className="mt-1 font-bold tracking-wide text-[#111827]" style={{ fontFamily: TITLE_FONT, fontSize: fst(46) }}>
            {heading}
          </div>
        </div>
        {showDirectorAvatar ? (
          headerDirector?.image ? (
            <img
              src={headerDirector.manual ? headerDirector.image : proxiedImage(headerDirector.image)}
              alt={`${topCategory} 导演头像`}
              referrerPolicy="no-referrer"
              crossOrigin="anonymous"
              style={{ width: 104, height: 104, borderRadius: '50%', border: '3px solid #c9a227', objectFit: 'cover' }}
            />
          ) : (
            <div style={{ width: 104 }} />
          )
        ) : showAvatar && profile?.avatar ? (
          <img
            src={proxiedImage(profile.avatar)}
            alt={profile.name}
            referrerPolicy="no-referrer"
            crossOrigin="anonymous"
            style={{ width: 104, height: 104, borderRadius: '50%', border: '3px solid #c9a227', objectFit: 'cover' }}
          />
        ) : (
          <div style={{ width: 104 }} />
        )}
      </div>
      <div className="mx-auto mt-3 h-px w-4/5 bg-gradient-to-r from-transparent via-[#c9a227] to-transparent" />

      {isGrid ? (
        /* 网格版式：每格 = TOP n + 海报 + 片名/人物名两行 + 豆瓣星级（+可选颁奖词） */
        <div className="mt-8 grid gap-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {ranks.map((rank) => {
            const pick = topPicks[String(rank)]
            const movie = pick ? movieById(pick.movieId) : undefined
            const resolved = isPersonCategory && movie && pick ? resolvePerson(TOP_DIRECTOR_AWARD, { movieId: movie.id, person: pick.person }, movie) : null
            const citation = pick ? (pick.citation?.trim() || movie?.shortComment.trim() || '') : ''
            const cellWidth = Math.floor((984 - (cols - 1) * 16) / cols) - 16
            const movieTitleText = movie ? `《${movie.title}》` : ''
            const personText = movie ? (isPersonCategory ? (resolved?.name ?? '') : movie.directors.map((d) => d.name).join(' / ')) : ''
            // 人物类别主行为人物名、副行为电影名；其他类别主行为电影名、副行为导演名
            const primaryText = isPersonCategory ? personText : movieTitleText
            const secondaryText = isPersonCategory ? movieTitleText : personText
            const titleSize = Math.max(fsi(10), Math.min(fsi(cols >= 4 ? 15 : 18), Math.floor((cellWidth * 0.98) / Math.max(1, primaryText.length))))
            const personSize = Math.max(fsi(9), Math.min(fsi(13), Math.floor((cellWidth * 0.98) / Math.max(1, secondaryText.length))))
            const rankColor = medal ? (rank === 1 ? GOLD : rank === 2 ? '#9aa3ad' : rank === 3 ? '#b0793a' : GOLD) : GOLD
            const medalBg = medal ? (rank === 1 ? 'rgba(201,162,39,0.10)' : rank === 2 ? 'rgba(154,163,173,0.12)' : rank === 3 ? 'rgba(176,121,58,0.10)' : undefined) : undefined
            return (
              <div
                key={rank}
                className="flex flex-col items-center rounded-sm border border-[#d8d8cc] p-2"
                style={medalBg ? { background: medalBg } : undefined}
              >
                <div className="pt-info font-bold leading-none" style={{ color: rankColor, fontFamily: TITLE_FONT, fontSize: fsi(cols >= 4 ? 24 : 30) }}>
                  TOP {rank}
                </div>
                {movie ? (
                  <>
                    {/* 海报：人物类类别优先人物照（有则用），否则电影海报；两者都没有时留空 */}
                    <div className="mt-1.5 w-full overflow-hidden rounded-sm bg-[#ecece2] shadow-sm" style={{ aspectRatio: '2 / 3' }}>
                      {resolved?.image ? (
                        <img src={resolved.manual ? resolved.image : proxiedImage(resolved.image)} alt={resolved.name || movie.title} referrerPolicy="no-referrer" crossOrigin="anonymous" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : movie.poster ? (
                        <img src={proxiedImage(movie.poster)} alt={movie.title} referrerPolicy="no-referrer" crossOrigin="anonymous" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : null}
                    </div>
                    {/* 主行（电影名或人物名）与副行各占一行；字号按格子宽度 / 字数自适应，过长才截断 */}
                    <div className="pt-info mt-1.5 w-full truncate text-center font-bold leading-tight text-[#111827]" style={{ fontSize: titleSize }}>
                      {primaryText || '—'}
                    </div>
                    {/* 「仅显示电影名/人物名」开启时不渲染副行与评分行，只留名次 + 主行名称 */}
                    {!nameOnly && (
                      <div className="pt-info w-full truncate text-center leading-snug text-[#4b5563]" style={{ fontSize: personSize }}>
                        {secondaryText || '—'}
                      </div>
                    )}
                    {!nameOnly && (
                      <div className="pt-info mt-1 flex items-center justify-center gap-1 text-[#4b5563]" style={{ fontSize: fsi(12) }}>
                        豆瓣 <b style={{ color: RATING_ORANGE }}>{movie.doubanRating?.toFixed(1) ?? '—'}</b>
                        <StarRow value={movie.userRating ?? null} size={fsi(12)} />
                      </div>
                    )}
                    {/* 可选颁奖词：格子内完整换行显示（不截断），并随格子高度居中 */}
                    {showCitation && citation ? (
                      <div className="mt-1 flex w-full flex-1 items-center justify-center">
                        <div className="pt-citation w-full text-center italic leading-snug text-[#6b7280]" style={{ fontSize: fsc(11) }}>
                          “{citation}”
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="flex w-full flex-1 items-center justify-center" style={{ aspectRatio: '2 / 3' }}>
                    <span className="pt-info text-[#9ca3af]" style={{ fontSize: fsi(16) }}>待定</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        /* 列表版式：海报列固定在信息左侧、上下对齐 + 名次/片名/人物/评分 + 右侧颁奖词（可关） */
        <div className="mt-8 space-y-5">
          {ranks.map((rank) => {
            const pick = topPicks[String(rank)]
            const movie = pick ? movieById(pick.movieId) : undefined
            const resolved = isPersonCategory && movie && pick ? resolvePerson(TOP_DIRECTOR_AWARD, { movieId: movie.id, person: pick.person }, movie) : null
            const citation = pick ? (pick.citation?.trim() || movie?.shortComment.trim() || '') : ''
            // 颁奖词列宽全榜统一（按最长一条自适应），信息列同宽；片名/人物名字号按信息列宽度收缩，保证各行海报位置一致
            const citationWidth = showCitation ? listCitationWidth : 0
            const infoWidth = listInfoWidth
            const movieTitleText = movie ? `《${movie.title}》` : ''
            const personText = movie ? (isPersonCategory ? (resolved?.name ?? '') : movie.directors.map((d) => d.name).join(' / ')) : ''
            // 人物类别：主行=人物名（粗体）、副行=电影名；其他类别：主行=电影名（粗体）、副行=导演名
            const primaryText = isPersonCategory ? personText : movieTitleText
            const secondaryText = isPersonCategory ? movieTitleText : personText
            const titleSize = Math.max(fsi(11), Math.min(fsi(22), Math.floor((infoWidth * 0.98) / Math.max(1, primaryText.length))))
            const personSize = Math.max(fsi(10), Math.min(fsi(15), Math.floor((infoWidth * 0.98) / Math.max(1, secondaryText.length))))
            // 前三名金银铜色调（可开关），关闭后所有名次统一烫金色
            const rankColor = medal ? (rank === 1 ? GOLD : rank === 2 ? '#9aa3ad' : rank === 3 ? '#b0793a' : GOLD) : GOLD
            const medalBg = medal ? (rank === 1 ? 'rgba(201,162,39,0.10)' : rank === 2 ? 'rgba(154,163,173,0.12)' : rank === 3 ? 'rgba(176,121,58,0.10)' : undefined) : undefined
            return (
              <div
                key={rank}
                className="flex items-center justify-center gap-3 rounded-sm border-b border-dashed border-[#d8d8cc] px-2 py-3"
                style={medalBg ? { background: medalBg } : undefined}
              >
                {/* 海报列：固定 132×198，不随文字长短变化——这是各行海报能上下对齐的关键 */}
                {movie ? (
                  <div className="flex shrink-0 items-center justify-center overflow-hidden rounded-sm bg-[#ecece2] shadow-sm" style={{ width: 132, height: 198 }}>
                    {resolved?.image ? (
                      <img
                        src={resolved.manual ? resolved.image : proxiedImage(resolved.image)}
                        alt={resolved.name || movie.title}
                        referrerPolicy="no-referrer"
                        crossOrigin="anonymous"
                        style={{ width: 132, height: 198, objectFit: 'cover' }}
                      />
                    ) : movie.poster ? (
                      <img
                        src={proxiedImage(movie.poster)}
                        alt={movie.title}
                        referrerPolicy="no-referrer"
                        crossOrigin="anonymous"
                        style={{ width: 132, height: 198, objectFit: 'cover' }}
                      />
                    ) : null}
                  </div>
                ) : (
                  <div className="pt-info flex shrink-0 items-center justify-center rounded-sm border border-dashed border-[#c9c9bc] text-[#9ca3af]" style={{ width: 132, height: 198, fontSize: fsi(14) }}>
                    待定
                  </div>
                )}
                {/* 电影信息：紧贴海报右侧；名次、电影名、人物名、评分依次排列，名称字号按可用宽度自适应 */}
                {/* 信息列：名次 → 电影名 → 人物名 → 豆瓣评分+星级，四行都水平居中；字号按列宽自适应 */}
                <div className="min-w-0 flex-1 space-y-1 text-center" style={{ maxWidth: infoWidth }}>
                  {movie ? (
                    <>
                      <div className="pt-info font-bold leading-none" style={{ color: rankColor, fontFamily: TITLE_FONT, fontSize: fsi(45) }}>
                        TOP {rank}
                      </div>
                      <div className="pt-info truncate font-bold leading-tight text-[#111827]" style={{ fontSize: titleSize }}>
                        {primaryText || '—'}
                      </div>
                      {!nameOnly && (
                        <div className="pt-info truncate leading-snug text-[#4b5563]" style={{ fontSize: personSize }}>
                          {secondaryText || '—'}
                        </div>
                      )}
                      {!nameOnly && (
                        <div className="pt-info flex items-center justify-center gap-2 text-[#4b5563]" style={{ fontSize: fsi(15) }}>
                          豆瓣 <b style={{ color: RATING_ORANGE }}>{movie.doubanRating?.toFixed(1) ?? '—'}</b>
                          <StarRow value={movie.userRating ?? null} size={fsi(16)} />
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="pt-info text-[#9ca3af]" style={{ fontSize: fsi(18) }}>—</div>
                  )}
                </div>
                {/* 右侧：颁奖词（按本行内容自适应列宽，整块在行内上下左右居中）；关闭显示时不占位 */}
                {/* 颁奖词列：宽度全榜统一（按最长一条自适应），内容居中；全榜无颁奖词时整列不渲染 */}
                {showCitation && listHasCitation ? (
                  <div
                    className="pt-citation flex shrink-0 items-center justify-center self-stretch text-center italic leading-relaxed text-[#6b7280]"
                    style={{ width: citationWidth, fontSize: fsc(16) }}
                  >
                    <span className="block w-full text-center">{citation ? `“${citation}”` : ''}</span>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}

      {showQr && <SiteQrFooter qrUrl={qrUrl} width={1080} titleFont={gt.font} />}
      <div className="pt-title mt-8 text-center tracking-widest text-[#9ca3af]" style={{ fontSize: fst(12) }}>
        — {new Date().toISOString().slice(0, 10)} · 由「私人奥斯卡」生成 —
      </div>
    </div>
  )
}

/** Top 榜页面：导出设置面板 + 自适应缩放预览。真正参与导出截图的只有 <TopPoster /> 这个 1080px 宽的节点。 */
export default function TopSection() {
  const store = useStore()
  const { profile, year, yearMode, career, topN, topCategory, activeAwards, topPicks } = store
  // 人物类类别（类型组里的导演/男演/女演）：Top 榜开关文案与海报主行随之切换成「人物名」。
  const isPersonCategory = topCategory === '导演' || topCategory === '男演' || topCategory === '女演'
  // 导演类别：导演组里的某个导演，或类型组的「导演」榜单（最佳导演）——报头可改为显示导演头像
  const isDirectorCategory = topCategoryKind(topCategory) === 'director'
  const showDirectorOption = isDirectorCategory || topCategory === '导演'
  // 导演头像兜底：按导演姓名从豆瓣网页搜索取影人头像（缓存到 localStorage），
  // 不依赖影库里该导演影片的 directors 元数据或演职员缓存是否已加载。
  const [directorAvatar, setDirectorAvatar] = useState(() =>
    isDirectorCategory ? getCachedDirectorAvatar(topCategory) : '',
  )
  const [avatarAttempt, setAvatarAttempt] = useState(0)
  useEffect(() => {
    if (!isDirectorCategory) {
      setDirectorAvatar('')
      return
    }
    const cached = getCachedDirectorAvatar(topCategory)
    if (cached) {
      setDirectorAvatar(cached)
      return
    }
    let cancelled = false
    void fetchDirectorAvatar(topCategory)
      .then((url) => {
        if (cancelled || !url) return
        saveCachedDirectorAvatar(topCategory, url)
        setDirectorAvatar(url)
      })
      .catch(() => {
        /* 搜索失败时静默忽略，重新打开导演头像开关会再次尝试 */
      })
    return () => {
      cancelled = true
    }
  }, [isDirectorCategory, topCategory, avatarAttempt])
  // 导出与上传：exporting 控制按钮 loading；uploadDraft 是导出成功后带 EXIF UUID 的 JPEG 草稿；
  // 两个弹窗分别对应「上传到人人奥斯卡」与「导出成功（支持作者/分享本站）」，关闭上传会回到导出成功弹窗。
  const [exporting, setExporting] = useState(false)
  const [pendingTopExport, setPendingTopExport] = useState(false)
  const [uploadDraft, setUploadDraft] = useState<ExportDraft | null>(null)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [exportSuccessOpen, setExportSuccessOpen] = useState(false)
  // 导出清晰度 1x/2x/3x：导出时作为 html-to-image 的 pixelRatio，榜单宽度变为 1080×ratio。
  const [ratio, setRatio] = useState<1 | 2 | 3>(2)
  // 自定义标题/副标题：为空时回退到 defaultTitle / defaultSubtitle（见下方拼接）；改动即写 localStorage。
  const [customTitle, setCustomTitle] = useState(() => localStorage.getItem('top-custom-title') ?? '')
  const [customSubtitle, setCustomSubtitle] = useState(() => localStorage.getItem('top-custom-subtitle') ?? '')
  // 外观开关，默认开启（localStorage 里存 '0' 表示关闭）；与预览、导出共用同一份状态。
  const [showAvatar, setShowAvatar] = useState(() => localStorage.getItem('top-show-avatar') !== '0')
  // 报头显示导演头像（仅导演类别可用，默认关）；与用户头像互斥，同一时间只生效一个。
  // 导演类别下开启导演头像时用户头像开关自动视为关闭，切回其他类别后恢复用户头像原偏好。
  const [showDirectorAvatar, setShowDirectorAvatar] = useState(() => localStorage.getItem('top-show-director-avatar') === '1')
  const directorAvatarOn = showDirectorOption && showDirectorAvatar
  const userAvatarOn = showAvatar && !directorAvatarOn
  const [showOscar, setShowOscar] = useState(() => localStorage.getItem('poster-show-oscar') !== '0')
  const [medal, setMedal] = useState(() => localStorage.getItem('top-show-medal') !== '0')
  const [showCitation, setShowCitation] = useState(() => localStorage.getItem('top-show-citation') !== '0')
  // 仅显示电影名/人物名：开启后信息列只留「TOP n + 主行名称」，副行与评分不渲染（列表/网格都生效）；人物类别的开关文案为「仅显示人物名」
  const [nameOnly, setNameOnly] = useState(() => localStorage.getItem('top-name-only') === '1')
  // 显示网站二维码（榜单底部站点信息段落），默认开启，奥斯卡与 Top 榜共用同一开关
  const [showQr, setShowQr] = useState(() => localStorage.getItem('site-show-qr') !== '0')
  const qrUrl = useSiteQrCode()
  // 词条排列：cols=每行个数（null 表示由 rows 推导），rows=固定行数（null 自动）。
  // 默认规则：Top 9 用 3×3，其余用列表版式（1 列）。
  const [layout, setLayout] = useState<{ cols: number | null; rows: number | null }>(() => (topN === 9 ? { cols: 3, rows: 3 } : { cols: 1, rows: null }))
  // 用户是否手动改过排列：改过之后切换 Top N 不再覆盖他的选择，只在不曾改过时套用默认。
  const layoutTouched = useRef(false)
  useEffect(() => {
    if (!layoutTouched.current) setLayout(topN === 9 ? { cols: 3, rows: 3 } : { cols: 1, rows: null })
  }, [topN])
  // 三组文字样式（标题/副标题、奖项名/电影信息、颁奖词）：字号倍率、字体、颜色，存 localStorage('top-text')。
  const [textGroups, setTextGroups] = useState<PosterTextGroups>(() => loadTextGroups('top-text'))
  function updateGroups(key: keyof PosterTextGroups, v: PosterTextStyle) {
    const next = { ...textGroups, [key]: v }
    setTextGroups(next)
    saveTextGroups('top-text', next)
  }
  // 预览容器宽度：用 ResizeObserver 跟随窗口/侧栏变化，算出「1080 宽海报在容器里的缩放比例」。
  const previewRef = useRef<HTMLDivElement>(null)
  const [containerW, setContainerW] = useState(1000)

  useEffect(() => {
    const el = previewRef.current
    if (!el) return
    const update = () => setContainerW(el.clientWidth)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // 只缩小不放大（上限 1），最小 20%；减 48 是给预览容器的内边距留空间。
  const scale = Math.max(0.2, Math.min(1, (containerW - 48) / 1080))

  // 未填自定义标题/副标题时的默认文案（与海报内 heading 的拼法保持一致）
  const defaultTitle = `${profile?.name ? profile.name + ' ' : ''}${career ? '光影生涯' : `${year}${yearMode === 'release' ? '上映' : ''}`} ${topCategory} Top ${topN}`
  const defaultSubtitle = `PERSONAL TOP ${topN}`

  /**
   * 导出榜单：DOM → PNG（按 ratio 放大）→ 白底 JPEG（质量 0.92）→ 写入 EXIF 图片 UUID → 触发下载 → 生成上传草稿。
   * 说明：预览层有 CSS 缩放，但 html-to-image 直接按节点原始 1080 宽度渲染，所以导出尺寸只由 ratio 决定。
   */
  const filledTopCount = Array.from({ length: topN }, (_, index) => topPicks[String(index + 1)]).filter((pick) => !!pick?.movieId).length
  const missingTopCount = Math.max(0, topN - filledTopCount)

  function requestExportTop() {
    if (exporting) return
    // 还有名次待定时先确认，避免把半成品榜单当成成品导出。
    if (missingTopCount > 0) {
      setPendingTopExport(true)
      return
    }
    void exportTop()
  }

  async function exportTop() {
    const node = document.getElementById('top-poster')
    if (!node) return
    try {
      setExporting(true)
      // 1) 渲染成 PNG（pixelRatio 决定清晰度）
      const pngUrl = await toPng(node, { pixelRatio: ratio, cacheBust: true })
      // 统一输出 JPEG：白底合成后转码
      const img = new Image()
      img.src = pngUrl
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('无法创建画布')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0)
      // 2) 图片 UUID：32 位小写十六进制，写入 EXIF ImageUniqueID，同时作为上传时的 pictureId（重复导出即可被幂等识别）
      const pictureId = globalThis.crypto.randomUUID().replaceAll('-', '')
      const dataUrl = embedJpegPictureId(canvas.toDataURL('image/jpeg', 0.92), pictureId)
      const filename = `${defaultTitle}.jpg`
      const a = document.createElement('a')
      a.download = filename
      a.href = dataUrl
      a.click()
      // 3) 生成上传草稿：selection 为 null 表示还没同步豆瓣档案，上传弹窗会提示先同步；posterType 固定为 top
      setUploadDraft({
        blob: dataUrlToBlob(dataUrl),
        selection: profile ? createSelectionSnapshot(store, activeAwards, new Date(), 'top') : null,
        pictureId,
        posterType: 'top',
        filename,
      })
      // 4) 打开「导出成功」浮窗（支持作者/上传/分享），并记录一次 Top 导出（站点统计，失败不影响导出）
      setExportSuccessOpen(true)
      trackPosterExport('top')
      // 导出成功后把自定义 Top 类别上报到自定义库（不存在则新建，存在则使用量 +1；失败不影响导出）
      if (topCategoryKind(topCategory) === 'custom') {
        void communityApi.recordCustomLibraryUsage({ topCategory }).catch(() => undefined)
      }
      toast.success('榜单已导出')
    } catch (e) {
      console.error(e)
      toast.error('导出失败，请重试')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4">
      <section className="flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 font-serif text-2xl font-bold text-[#1b4332]">
            <ListOrdered className="h-6 w-6" />
            Top榜
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            把 Top 榜评选排成榜单图片，可调名次、报头与文字样式，导出 JPEG 后上传到人人奥斯卡。
          </p>
        </div>
      </section>

      {/* 导出设置 */}
      <div className="space-y-3 rounded-md border bg-card p-4">
        <div>
          <h3 className="font-bold">生成 Top 榜</h3>
          <p className="text-sm text-muted-foreground">
            {profile ? `${profile.name} · ` : ''}共 {topN} 个名次{missingTopCount > 0 ? `，还有 ${missingTopCount} 个待定` : '，已全部评出'}。请先在「评选」页完成 Top 榜的评选，再导出榜单图片。
          </p>
        </div>
        {/* 词条排列：快捷按钮只设 cols、把 rows 置空；两个下拉互斥（选列→rows=null，选行→cols=null），
            这样「选行时列自动 / 选列时行自动」由 TopPoster 里的 cols 推导统一处理 */}
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="text-sm font-bold">词条排列</span>
          <div className="flex items-center gap-1 rounded-md border p-0.5 text-sm">
            {([
              { label: '一行一个', cols: 1 },
              { label: '一行两个', cols: 2 },
              { label: '一行四个', cols: 4 },
            ] as const).map((option) => (
              <button
                key={option.label}
                className={`rounded px-2.5 py-1 transition ${layout.cols === option.cols && layout.rows === null ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
                onClick={() => {
                  layoutTouched.current = true
                  setLayout({ cols: option.cols, rows: null })
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-muted-foreground">排列方式</span>
            <select
              aria-label="每行个数"
              className="h-8 rounded-md border bg-background px-2"
              value={layout.cols ?? 'auto'}
              onChange={(event) => {
                layoutTouched.current = true
                const value = event.target.value
                setLayout({ cols: value === 'auto' ? null : Number(value), rows: null })
              }}
            >
              <option value="auto">自动</option>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>{n} 列</option>
              ))}
            </select>
            <span className="text-muted-foreground">×</span>
            <select
              aria-label="行数"
              className="h-8 rounded-md border bg-background px-2"
              value={layout.rows ?? 'auto'}
              onChange={(event) => {
                layoutTouched.current = true
                const value = event.target.value
                setLayout({ cols: null, rows: value === 'auto' ? null : Number(value) })
              }}
            >
              <option value="auto">自动</option>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>{n} 行</option>
              ))}
            </select>
            <span className="text-xs text-muted-foreground">
              {(layout.cols ?? (layout.rows ? Math.ceil(topN / layout.rows) : 1)) === 1 ? '列表版式' : `每行 ${Math.min(4, layout.cols ?? (layout.rows ? Math.ceil(topN / layout.rows) : 1))} 个${layout.rows ? `，共 ${layout.rows} 行` : ''}`}
            </span>
          </div>
        </div>
        {/* 报头与内容开关：改动立即写入 localStorage，下次打开保持 */}
        <div className="flex flex-wrap items-center gap-3 border-t pt-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Switch
              checked={showOscar}
              onCheckedChange={(on) => {
                setShowOscar(on)
                localStorage.setItem('poster-show-oscar', on ? '1' : '0')
              }}
            />
            报头显示小金人
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Switch
              checked={userAvatarOn}
              onCheckedChange={(on) => {
                if (on) {
                  setShowDirectorAvatar(false)
                  localStorage.setItem('top-show-director-avatar', '0')
                }
                setShowAvatar(on)
                localStorage.setItem('top-show-avatar', on ? '1' : '0')
              }}
            />
            报头显示用户头像
          </label>
          {showDirectorOption && (
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <Switch
                checked={directorAvatarOn}
                onCheckedChange={(on) => {
                  setShowDirectorAvatar(on)
                  localStorage.setItem('top-show-director-avatar', on ? '1' : '0')
                  // 打开开关时重试一次头像获取（例如上次搜索因网络/限流失败）
                  if (on) setAvatarAttempt((n) => n + 1)
                }}
              />
              报头显示导演头像
            </label>
          )}
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Switch
              checked={medal}
              onCheckedChange={(on) => {
                setMedal(on)
                localStorage.setItem('top-show-medal', on ? '1' : '0')
              }}
            />
            前三名金银铜色调
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Switch
              checked={showCitation}
              onCheckedChange={(on) => {
                setShowCitation(on)
                localStorage.setItem('top-show-citation', on ? '1' : '0')
              }}
            />
            显示颁奖词
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Switch
              checked={nameOnly}
              onCheckedChange={(on) => {
                setNameOnly(on)
                localStorage.setItem('top-name-only', on ? '1' : '0')
              }}
            />
            {isPersonCategory ? '仅显示人物名' : '仅显示电影名'}
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Switch
              checked={showQr}
              onCheckedChange={(on) => {
                setShowQr(on)
                localStorage.setItem('site-show-qr', on ? '1' : '0')
              }}
            />
            显示网站二维码
          </label>
        </div>
        {/* 导出清晰度：只影响导出图（1080×ratio），不影响预览 */}
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="text-sm font-bold">导出清晰度</span>
          <div className="flex items-center gap-1 rounded-md border p-0.5 text-sm">
            {([1, 2, 3] as const).map((r) => (
              <button
                key={r}
                title={`榜单宽约 ${1080 * r} px（高度随名次数量变化）`}
                className={`rounded px-2.5 py-1 transition ${ratio === r ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
                onClick={() => setRatio(r)}
              >
                {r}x
              </button>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">榜单宽度 {1080 * ratio} px（高度随名次数量变化）</span>
        </div>
        {/* 三组文字样式：行间无分隔线；与导出清晰度/榜单标题行用分隔线分开。本机字体按钮统一一个、置于最前 */}
        <div className="space-y-2 border-t pt-3">
          <LocalFontLoaderButton />
          <TextStyleControls label="标题/副标题" value={textGroups.title} onChange={(v) => updateGroups('title', v)} />
          <TextStyleControls label="奖项名/电影信息" value={textGroups.info} onChange={(v) => updateGroups('info', v)} />
          <TextStyleControls label="颁奖词" value={textGroups.citation} onChange={(v) => updateGroups('citation', v)} />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="w-16 shrink-0 text-sm font-bold">榜单标题</span>
          <Input
            className="max-w-md"
            placeholder={defaultTitle}
            value={customTitle}
            onChange={(e) => {
              setCustomTitle(e.target.value)
              localStorage.setItem('top-custom-title', e.target.value)
            }}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setCustomTitle('')
              localStorage.removeItem('top-custom-title')
            }}
          >
            恢复默认标题
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="w-16 shrink-0 text-sm font-bold">榜单副标题</span>
          <Input
            className="max-w-md"
            placeholder={defaultSubtitle}
            value={customSubtitle}
            onChange={(e) => {
              setCustomSubtitle(e.target.value)
              localStorage.setItem('top-custom-subtitle', e.target.value)
            }}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setCustomSubtitle('')
              localStorage.removeItem('top-custom-subtitle')
            }}
          >
            恢复默认标题
          </Button>
        </div>
        {/* 导出入口：生成 JPEG 并弹出导出成功浮窗（支持作者 / 上传到人人奥斯卡 / 分享本站） */}
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <Button onClick={requestExportTop} disabled={exporting}>
            {exporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            导出榜单
          </Button>
        </div>
      </div>

      {/* 预览：自适应缩放展示 1080 宽的榜单；缩放只影响这里，导出仍按 1080 原始宽度渲染 */}
      <div ref={previewRef} className="space-y-8 overflow-x-auto rounded-md border bg-[#e5e5dd] p-6">
        <div className="origin-top-left" style={{ transform: `scale(${scale})` }}>
          <TopPoster showAvatar={userAvatarOn} showDirectorAvatar={directorAvatarOn} showOscar={showOscar} medal={medal} showCitation={showCitation} layout={layout} nameOnly={nameOnly} showQr={showQr} qrUrl={qrUrl} customTitle={customTitle} customSubtitle={customSubtitle} textGroups={textGroups} directorAvatar={directorAvatarOn ? directorAvatar : ''} />
        </div>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">预览按 {Math.round(scale * 100)}% 自适应缩放显示。当前导出 {ratio}x 清晰度：榜单宽约 {1080 * ratio} px，高度随名次数量变化。</p>
      {/* 底部导出入口：与顶部导出按钮等价，滚动到预览底部时无需回到设置区 */}
      <div className="flex justify-center pt-2">
        <Button size="lg" className="px-10" onClick={requestExportTop} disabled={exporting}>
          {exporting ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Download className="mr-2 h-5 w-5" />}
          导出榜单
        </Button>
      </div>
      <AlertDialog open={pendingTopExport} onOpenChange={setPendingTopExport}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>还有 {missingTopCount} 个名次待定</AlertDialogTitle>
            <AlertDialogDescription>
              当前榜单共 {topN} 个名次，已评选 {filledTopCount} 个；导出的榜单里未评选的名次会显示为「待定」占位。建议先到「评选」页完成 Top 榜评选，再导出正式榜单。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>返回修改</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setPendingTopExport(false)
                void exportTop()
              }}
            >
              仍然导出
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ExportSuccessDialog open={exportSuccessOpen} onOpenChange={setExportSuccessOpen} onUpload={() => setUploadOpen(true)} />
      <UploadPosterDialog
        draft={uploadDraft}
        open={uploadOpen}
        onOpenChange={(open) => {
          setUploadOpen(open)
          if (!open) setExportSuccessOpen(true)
        }}
      />
    </div>
  )
}
