import { useEffect, useRef, useState } from 'react'
import { toPng } from 'html-to-image'
import { Download, Loader2, Trophy } from 'lucide-react'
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
import { resolvePerson, useCreditsLoader } from '@/lib/persons'
import { embedJpegPictureId } from '@/lib/posterMeta'
import { createSelectionSnapshot } from '@/lib/selection'
import { communityApi, dataUrlToBlob, type ExportDraft } from '@/lib/communityApi'
import { trackPosterExport } from '@/lib/communityEvents'
import UploadPosterDialog from '@/components/UploadPosterDialog'
import ExportSuccessDialog from '@/components/ExportSuccessDialog'
import SiteQrFooter, { useSiteQrCode } from '@/components/SiteQrFooter'
import oscarUrl from '@/assets/oscar.png'
import oscarSilhouetteUrl from '@/assets/oscar-silhouette.png'
import { TBD_ID } from '@/types'
import type { AwardDef, MovieEntry } from '@/types'

const GOLD = '#c9a227'
const INK_GREEN = '#1b4332'
const RATING_ORANGE = '#e09015'
/** 海报标题：书法体；奖项名：中式优雅体 */
const TITLE_FONT = '"KaiTi", "STKaiti", "KaiTi SC", "楷体", "Noto Serif SC", serif'
const AWARD_FONT = '"KaiTi", "STKaiti", "KaiTi SC", "楷体", "Noto Serif SC", serif'

function MoviePosterThumb({ movie, w = 96 }: { movie: MovieEntry; w?: number }) {
  const h = Math.round((w * 3) / 2)
  return (
    <div style={{ width: w, height: h }} className="overflow-hidden rounded-sm bg-[#e8e8e0] shadow-sm">
      {movie.poster ? (
        <img
          src={proxiedImage(movie.poster)}
          alt={movie.title}
          referrerPolicy="no-referrer"
          crossOrigin="anonymous"
          style={{ width: w, height: h, objectFit: 'cover' }}
        />
      ) : null}
    </div>
  )
}

/** 海报内使用的星级显示（实心/描边 SVG 星星）；emptyOutline 时未评分显示五颗描边星 */
function StarRow({ value, size = 14, emptyOutline = false }: { value: number | null; size?: number; emptyOutline?: boolean }) {
  if (value == null && !emptyOutline) return <span style={{ color: '#9ca3af', fontSize: size }}>未评</span>
  const filled = value == null ? 0 : Math.round(value)
  return (
    <span className="inline-flex items-center gap-0.5">
      {Array.from({ length: 5 }, (_, i) => (
        <svg key={i} width={size} height={size} viewBox="0 0 24 24" fill={i < filled ? '#e09015' : 'none'} stroke="#e09015" strokeWidth="1.5">
          <path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2z" />
        </svg>
      ))}
    </span>
  )
}

/** 名单行：👑/空 独立成列，片名 / 导演 / 豆瓣评分 / 用户星级；directorAward 时不重复显示影片导演 */
function ListLine({ movie, person, color, winner, directorAward, scale = 1 }: { movie: MovieEntry; person?: string; color: string; winner?: boolean; directorAward?: boolean; scale?: number }) {
  // 110% 及以下：豆瓣评分与星级独立成右列右对齐；更大字号空间过窄，保持行内连排
  const rightAlign = scale <= 1.1
  const ratingPart = (
    <>
      豆瓣 {movie.doubanRating?.toFixed(1) ?? '—'}　<StarRow value={movie.userRating ?? null} size={Math.round(13 * scale)} emptyOutline />
    </>
  )
  return (
    <div className="pt-info flex items-baseline" style={{ color, fontSize: Math.round(14 * scale) }}>
      <span className="mr-1.5 inline-block w-4 shrink-0 text-center">{winner ? '👑' : ''}</span>
      <span className="min-w-0 truncate">
        <span className={winner ? 'font-bold' : ''}>
          {person ? `${person} ` : ''}
          {movie.title}
        </span>
        {!directorAward && movie.directors.length ? `　${movie.directors.map((d) => d.name).join(' / ')}` : ''}
        {rightAlign ? null : <>　{ratingPart}</>}
      </span>
      {rightAlign && (
        <span className="ml-auto flex shrink-0 items-baseline gap-1 whitespace-nowrap pl-2">{ratingPart}</span>
      )}
    </div>
  )
}

/** 海报一：私人奥斯卡海报（奖项名在上、图片居中、片名/导演/评分在下；支持 2 / 4 / 6 列切换；无颁奖词） */
function GrandPoster({ awards, cols, showAvatar, showOscar, nameOnly, showQr, qrUrl, customTitle, customSubtitle, textGroups = DEFAULT_TEXT_GROUPS }: { awards: AwardDef[]; cols: 2 | 4 | 6; showAvatar: boolean; showOscar: boolean; nameOnly?: boolean; showQr: boolean; qrUrl: string; customTitle?: string; customSubtitle?: string; textGroups?: PosterTextGroups }) {
  const { profile, movieById, year, yearMode, career, getResult } = useStore()
  // 单元格宽度不变：2 列 470、4/6 列 235；6 列时整幅宽度约为 4 列的 1.5 倍
  const imgW = cols === 2 ? 470 : 235
  const posterW = cols === 6 ? 1620 : 1080
  // 6 列时同步放大报头元素，保持整幅比例协调
  const head = cols === 6 ? { oscar: 150, title: 52, avatar: 112, eng: 18 } : { oscar: 130, title: 46, avatar: 104, eng: 16 }
  // 三组文字样式：标题/副标题、奖项名/电影信息
  const gt = textGroups.title
  const gi = textGroups.info
  const fst = (px: number) => Math.round(px * gt.scale)
  const fsi = (px: number) => Math.round(px * gi.scale)
  const heading =
    customTitle?.trim() ||
    (career ? `${profile?.name ? profile.name + ' ' : ''}光影生涯奥斯卡` : `${profile?.name ? profile.name + ' ' : ''}${year}${yearMode === 'release' ? '上映' : ''} 私人奥斯卡`)
  const subtitle = customSubtitle?.trim() || 'PERSONAL ACADEMY AWARDS'
  return (
    <div
      id="grand-poster"
      className="bg-[#f6f6f0] px-10 py-8"
      style={{ width: posterW, fontFamily: '"Noto Serif SC", "Songti SC", serif' }}
    >
      {/* 自定义文字颜色/字体（按组覆盖，留空则用默认配色与字体） */}
      {gt.color || gt.font || gi.color || gi.font ? (
        <style>{[
          groupStyleRules('#grand-poster', 'pt-title', gt),
          groupStyleRules('#grand-poster', 'pt-info', gi),
        ].filter(Boolean).join('\n')}</style>
      ) : null}
      {/* 报头：小金人（可关） + 标题 + 可选用户头像；关闭时用等宽占位保持标题居中 */}
      <div className="flex items-center justify-between">
        {showOscar ? (
          <img src={oscarUrl} alt="奥斯卡小金人" crossOrigin="anonymous" style={{ height: head.oscar }} />
        ) : (
          <div style={{ width: head.oscar * 0.6 }} />
        )}
        <div className="pt-title text-center">
          <div className="tracking-[0.5em] text-[#6b7280]" style={{ fontSize: fst(head.eng) }}>{subtitle}</div>
          <div className="mt-2 font-bold tracking-wider text-[#0f3d21]" style={{ fontSize: fst(head.title), fontFamily: TITLE_FONT }}>
            {heading}
          </div>
        </div>
        {showAvatar && profile?.avatar ? (
          <img
            src={proxiedImage(profile.avatar)}
            alt={profile.name}
            referrerPolicy="no-referrer"
            crossOrigin="anonymous"
            style={{ width: head.avatar, height: head.avatar, borderRadius: '50%', border: '3px solid #c9a227', objectFit: 'cover' }}
          />
        ) : (
          <div style={{ width: head.avatar }} />
        )}
      </div>
      <div className="mx-auto mt-3 h-px w-4/5 bg-gradient-to-r from-transparent via-[#c9a227] to-transparent" />

      <div
        className={`mt-6 grid ${
          cols === 2 ? 'grid-cols-2 gap-x-6 gap-y-5' : cols === 6 ? 'grid-cols-6 gap-x-4 gap-y-4' : 'grid-cols-4 gap-x-4 gap-y-4'
        }`}
      >
        {awards.map((a) => {
          const r = getResult(a.id)
          const big = cols === 2
          // 未定：获奖位显示未定（奖项名正常展示）
          const pending =
            r.winnerTbd || r.winner?.movieId === TBD_ID || (!r.winner && r.nominations.some((n) => n.movieId === TBD_ID))
          if (pending) {
            return (
              <div key={a.id} className="flex flex-col items-center rounded-md border border-dashed border-[#c9a227] bg-white/70 p-3 text-center">
                <div className="pt-info font-bold tracking-widest" style={{ color: GOLD, fontFamily: AWARD_FONT, fontSize: fsi(26) }}>
                  {a.name}
                </div>
                <div
                  className={`${big ? 'my-3' : 'my-2'} flex items-center justify-center rounded-sm border border-dashed border-[#d8d8cc] bg-[#f1f1e8]`}
                  style={{ width: imgW, height: Math.round((imgW * 3) / 2) }}
                >
                  <img src={oscarSilhouetteUrl} alt="未定奖杯剪影" crossOrigin="anonymous" style={{ height: big ? '86%' : '80%', opacity: 0.75 }} />
                </div>
                <div className="pt-info w-full truncate font-bold text-[#9ca3af]" style={{ fontFamily: TITLE_FONT, fontSize: fsi(big ? 32 : 24) }}>
                  未定
                </div>
                <div className="pt-info mt-0.5 text-[#9ca3af]" style={{ fontSize: fsi(big ? 20 : 16) }}>感觉选不出合适的呢</div>
              </div>
            )
          }
          // 统一解析获奖位展示：手动上传的照片最优先，人物奖项自动匹配豆瓣演职员照片，兜底电影海报
          const winNom = r.winner ? r.nominations.find((n) => n.movieId === r.winner!.movieId) : null
          const movie = winNom ? movieById(winNom.movieId) : undefined
          const person = winNom ? resolvePerson(a, winNom, movie) : { name: '', image: '', manual: false }
          return (
            <div key={a.id} className="flex flex-col items-center rounded-md border border-[#d8d8cc] bg-white/70 p-3 text-center">
              <div className="pt-info font-bold tracking-widest" style={{ color: GOLD, fontFamily: AWARD_FONT, fontSize: fsi(26) }}>
                {a.name}
              </div>
              <div className={`${big ? 'my-3' : 'my-2'} flex items-center justify-center overflow-hidden rounded-sm bg-[#ecece2] shadow-sm`} style={{ width: imgW, height: Math.round((imgW * 3) / 2) }}>
                {person.image ? (
                  <img
                    src={person.manual ? person.image : proxiedImage(person.image)}
                    alt={person.name || movie?.title}
                    referrerPolicy="no-referrer"
                    crossOrigin="anonymous"
                    style={{ width: imgW, height: Math.round((imgW * 3) / 2), objectFit: 'cover' }}
                  />
                ) : movie ? (
                  <MoviePosterThumb movie={movie} w={imgW} />
                ) : (
                  <span className="pt-info text-[#9ca3af]" style={{ fontSize: fsi(11) }}>未评出</span>
                )}
              </div>
              <div className="pt-info w-full truncate font-bold text-[#111827]" style={{ fontSize: fsi(big ? 32 : 24) }}>{person.name || movie?.title || '—'}</div>
              {!nameOnly && person.name && movie ? (
                <div className="pt-info mt-0.5 w-full truncate text-[#4b5563]" style={{ fontSize: fsi(big ? 20 : 16) }}>《{movie.title}》</div>
              ) : !nameOnly && movie && (movie.directors.length > 0 || movie.year) ? (
                <div className="pt-info mt-0.5 w-full truncate text-[#4b5563]" style={{ fontSize: fsi(big ? 20 : 16) }}>
                  {movie.directors.length > 0 ? movie.directors.map((d) => d.name).join(' / ') : movie.year}
                </div>
              ) : null}
              {!nameOnly && movie && (
                <div className="pt-info mt-auto flex w-full items-center justify-center gap-2 pt-2 text-[#4b5563]" style={{ fontSize: fsi(big ? 21 : 17) }}>
                  豆瓣 <b style={{ color: RATING_ORANGE }}>{movie.doubanRating?.toFixed(1) ?? '—'}</b>
                  <StarRow value={movie.userRating} size={big ? fsi(22) : fsi(18)} emptyOutline />
                </div>
              )}
            </div>
          )
        })}
      </div>

      {showQr && <SiteQrFooter qrUrl={qrUrl} width={posterW} titleFont={gt.font} />}
      <div className="pt-title mt-6 text-center tracking-widest text-[#9ca3af]" style={{ fontSize: fst(12) }}>
        — {new Date().toISOString().slice(0, 10)} · 由「私人奥斯卡」生成 —
      </div>
    </div>
  )
}

/** 海报二：详细提名列表海报（仅文字；获奖烫金，提名墨绿） */
function ListPoster({ awards, showAvatar, showOscar, showCitation, showQr, qrUrl, customTitle, customSubtitle, textGroups = DEFAULT_TEXT_GROUPS }: { awards: AwardDef[]; showAvatar: boolean; showOscar: boolean; showCitation: boolean; showQr: boolean; qrUrl: string; customTitle?: string; customSubtitle?: string; textGroups?: PosterTextGroups }) {
  const { profile, movieById, year, yearMode, career, getResult } = useStore()
  // 三组文字样式：标题/副标题、奖项名/电影信息、颁奖词
  const gt = textGroups.title
  const gi = textGroups.info
  const gc = textGroups.citation
  const fst = (px: number) => Math.round(px * gt.scale)
  const fsi = (px: number) => Math.round(px * gi.scale)
  const fsc = (px: number) => Math.round(px * gc.scale)
  const heading =
    customTitle?.trim() ||
    `${career ? `${profile?.name ? profile.name + ' ' : ''}光影生涯奥斯卡` : `${profile?.name ? profile.name + ' ' : ''}${year}${yearMode === 'release' ? '上映' : ''} 私人奥斯卡`}完整名单`
  const subtitle = customSubtitle?.trim() || (career ? 'NOMINATIONS · CAREER' : `NOMINATIONS · ${year}${yearMode === 'release' ? '上映' : ''}`)
  return (
    <div
      id="list-poster"
      className="bg-[#f6f6f0] px-12 py-8"
      style={{ width: 1000, fontFamily: '"Noto Serif SC", "Songti SC", serif' }}
    >
      {/* 自定义文字颜色/字体（按组覆盖，留空则用默认配色与字体） */}
      {gt.color || gt.font || gi.color || gi.font || gc.color || gc.font ? (
        <style>{[
          groupStyleRules('#list-poster', 'pt-title', gt),
          groupStyleRules('#list-poster', 'pt-info', gi),
          groupStyleRules('#list-poster', 'pt-citation', gc),
        ].filter(Boolean).join('\n')}</style>
      ) : null}
      <div className="flex items-center justify-between">
        {showOscar ? (
          <img src={oscarUrl} alt="奥斯卡小金人" crossOrigin="anonymous" style={{ height: 92 }} />
        ) : (
          <div style={{ width: 55 }} />
        )}
        <div className="pt-title text-center">
          <div className="tracking-[0.5em] text-[#6b7280]" style={{ fontSize: fst(14) }}>{subtitle}</div>
          <div className="mt-2 font-bold tracking-wider text-[#0f3d21]" style={{ fontSize: fst(38), fontFamily: TITLE_FONT }}>
            {heading}
          </div>
        </div>
        {showAvatar && profile?.avatar ? (
          <img
            src={proxiedImage(profile.avatar)}
            alt={profile.name}
            referrerPolicy="no-referrer"
            crossOrigin="anonymous"
            style={{ width: 78, height: 78, borderRadius: '50%', border: '3px solid #c9a227', objectFit: 'cover' }}
          />
        ) : (
          <div style={{ width: 78 }} />
        )}
      </div>
      <div className="mx-auto mt-3 h-px w-4/5 bg-gradient-to-r from-transparent via-[#c9a227] to-transparent" />

      <div className="mt-8 space-y-5">
        {awards.map((a) => {
          const r = getResult(a.id)
          const winner = r.winner ? movieById(r.winner.movieId) : undefined
          const winNom = r.winner ? r.nominations.find((n) => n.movieId === r.winner!.movieId) : null
          const noms = r.nominations.filter((n) => n.movieId !== r.winner?.movieId && n.movieId !== TBD_ID)
          // 获奖位未定：名单显示提名，获奖行显示未定
          const pendingWinner = r.winnerTbd || r.winner?.movieId === TBD_ID
          // 导演类奖项：行内人物即影片导演，不再重复显示影片导演信息
          const directorAward = a.id === 'best-director' || a.id === 'favorite-director'
          // 颁奖词：文本输入 > 电影短评 > 奖项说明；都没有则不显示
          const citation = !pendingWinner && winner ? (r.citation?.trim() || winner.shortComment.trim() || a.description.trim()) : ''
          return (
            <div key={a.id} className="border-b border-dashed border-[#d8d8cc] pb-3">
              {/* 关闭颁奖词时整块水平居中，再整体左移两个字宽（2×标题字号），避免视觉重心偏右 */}
              <div className={`flex items-center gap-4${showCitation ? '' : ' justify-center'}`} style={showCitation ? undefined : { transform: `translateX(-${2 * fst(38)}px)` }}>
              <div className="pt-info w-40 shrink-0 pt-0.5 text-right font-bold" style={{ color: GOLD, fontFamily: AWARD_FONT, fontSize: fsi(20) }}>
                {a.name}
              </div>
              <div className={showCitation ? 'min-w-0 flex-1 space-y-1' : 'w-[440px] shrink-0 space-y-1'}>
                {pendingWinner ? (
                  <div className={`flex items-baseline${showCitation ? '' : ' justify-center'}`}>
                    <span className="mr-1.5 inline-block w-4 shrink-0 text-center">👑</span>
                    <span className="pt-info font-bold" style={{ color: GOLD, fontSize: fsi(14) }}>
                      未定
                    </span>
                  </div>
                ) : winNom && winner ? (
                  <ListLine movie={winner} person={resolvePerson(a, winNom, winner).name || undefined} color={GOLD} winner directorAward={directorAward} scale={gi.scale} />
                ) : (
                  <div className="flex items-baseline">
                    <span className="mr-1.5 inline-block w-4 shrink-0 text-center">👑</span>
                    <span className="pt-info font-bold" style={{ color: GOLD, fontSize: fsi(14) }}>
                      —
                    </span>
                  </div>
                )}
                {noms.map((n) => {
                  const m = movieById(n.movieId)
                  if (!m) return null
                  const name = n.person?.name || resolvePerson(a, n, m).name || undefined
                  return <ListLine key={n.movieId} movie={m} person={name} color={INK_GREEN} directorAward={directorAward} scale={gi.scale} />
                })}
              </div>
              {/* 右侧颁奖词（可关）；右缘大致对齐报头用户头像的中线 */}
              {showCitation ? (
                <div className="pt-citation mr-10 w-72 shrink-0 text-right italic leading-relaxed text-[#6b7280]" style={{ fontSize: fsc(12) }}>
                  {citation ? `“${citation}”` : ''}
                </div>
              ) : null}
              </div>
            </div>
          )
        })}
      </div>

      {showQr && <SiteQrFooter qrUrl={qrUrl} width={1000} titleFont={gt.font} />}
      <div className="pt-title mt-8 text-center tracking-widest text-[#9ca3af]" style={{ fontSize: fst(12) }}>
        — {new Date().toISOString().slice(0, 10)} · 由「私人奥斯卡」生成 —
      </div>
    </div>
  )
}

export default function PosterSection() {
  const store = useStore()
  const { activeAwards, year, yearMode, career, profile, getResult } = store
  const [exporting, setExporting] = useState<string | null>(null)
  const [uploadDraft, setUploadDraft] = useState<ExportDraft | null>(null)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [exportSuccessOpen, setExportSuccessOpen] = useState(false)
  const [pendingExport, setPendingExport] = useState<{ nodeId: string; filename: string } | null>(null)
  const [cols, setCols] = useState<2 | 4 | 6>(4)
  const [ratio, setRatio] = useState<1 | 2 | 3>(2)
  const [preview, setPreview] = useState<'grand' | 'list'>('grand')
  const [customTitle, setCustomTitle] = useState(() => localStorage.getItem('poster-custom-title') ?? '')
  const [customListTitle, setCustomListTitle] = useState(() => localStorage.getItem('poster-custom-list-title') ?? '')
  const [customSubtitle, setCustomSubtitle] = useState(() => localStorage.getItem('poster-custom-subtitle') ?? '')
  const [customListSubtitle, setCustomListSubtitle] = useState(() => localStorage.getItem('poster-custom-list-subtitle') ?? '')

  // 懒加载全部提名影片的演职员数据，供人物照片自动匹配
  const nominatedIds = activeAwards.flatMap((a) => getResult(a.id).nominations.map((n) => n.movieId).filter((id) => id !== TBD_ID))
  useCreditsLoader(nominatedIds)
  const [showAvatar, setShowAvatar] = useState(() => localStorage.getItem('poster-show-avatar') !== '0')
  const [showOscar, setShowOscar] = useState(() => localStorage.getItem('poster-show-oscar') !== '0')
  const [nameOnly, setNameOnly] = useState(() => localStorage.getItem('poster-name-only') === '1')
  // 完整名单是否显示颁奖词（关闭后其余信息居中）
  const [listCitation, setListCitation] = useState(() => localStorage.getItem('poster-list-citation') !== '0')
  // 显示网站二维码（海报与名单底部站点信息段落），默认开启，奥斯卡与 Top 榜共用同一开关
  const [showQr, setShowQr] = useState(() => localStorage.getItem('site-show-qr') !== '0')
  const qrUrl = useSiteQrCode()
  // 海报/名单三组文字样式（标题/副标题、奖项名/电影信息、颁奖词），各自保存在 localStorage
  const [grandGroups, setGrandGroups] = useState<PosterTextGroups>(() => loadTextGroups('poster-grand-text'))
  const [listGroups, setListGroups] = useState<PosterTextGroups>(() => loadTextGroups('poster-list-text'))
  function updateGroups(key: keyof PosterTextGroups, v: PosterTextStyle) {
    if (preview === 'grand') {
      const next = { ...grandGroups, [key]: v }
      setGrandGroups(next)
      saveTextGroups('poster-grand-text', next)
    } else {
      const next = { ...listGroups, [key]: v }
      setListGroups(next)
      saveTextGroups('poster-list-text', next)
    }
  }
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

  // 自适应预览缩放：让海报尽量占满预览区宽度
  const grandW = cols === 6 ? 1620 : 1080
  const posterW = preview === 'grand' ? grandW : 1000
  const scale = Math.max(0.2, Math.min(1, (containerW - 48) / posterW))

  async function exportPoster(nodeId: string, filename: string) {
    const node = document.getElementById(nodeId)
    if (!node) return
    try {
      setExporting(nodeId)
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
      const pictureId = globalThis.crypto.randomUUID().replaceAll('-', '')
      const dataUrl = embedJpegPictureId(canvas.toDataURL('image/jpeg', 0.92), pictureId)
      const a = document.createElement('a')
      a.download = filename
      a.href = dataUrl
      a.click()
      setUploadDraft({
        blob: dataUrlToBlob(dataUrl),
        selection: profile ? createSelectionSnapshot(store, activeAwards, new Date(), 'oscars') : null,
        pictureId,
        posterType: preview === 'grand' ? 'oscar' : 'nominations',
        filename,
      })
      setExportSuccessOpen(true)
      trackPosterExport(preview === 'grand' ? 'oscar' : 'nominations')
      // 导出成功后把本次用到的自定义奖项上报到自定义库（不存在则新建，存在则使用量 +1；失败不影响导出）
      const usedCustomAwards = activeAwards
        .filter((award) => store.customAwards.some((custom) => custom.id === award.id))
        .map((award) => ({ name: award.name, description: award.description }))
      if (usedCustomAwards.length > 0) {
        void communityApi.recordCustomLibraryUsage({ awards: usedCustomAwards }).catch(() => undefined)
      }
      toast.success('海报已导出')
    } catch (e) {
      console.error(e)
      toast.error('导出失败，请重试')
    } finally {
      setExporting(null)
    }
  }

  function exportCurrent() {
    const nodeId = preview === 'grand' ? 'grand-poster' : 'list-poster'
    const filename =
      preview === 'grand'
        ? (career ? '光影生涯奥斯卡海报.jpg' : `${year}${yearMode === 'release' ? '上映' : ''}私人奥斯卡海报.jpg`)
        : (career ? '光影生涯奥斯卡完整名单.jpg' : `${year}${yearMode === 'release' ? '上映' : ''}私人奥斯卡完整名单.jpg`)
    // 还有奖项未评出时先确认，避免把半成品占位海报当成成品导出。
    if (missingAwardCount > 0) {
      setPendingExport({ nodeId, filename })
      return
    }
    return exportPoster(nodeId, filename)
  }

  const awardedCount = activeAwards.length
  const missingAwardCount = activeAwards.filter((award) => {
    const r = getResult(award.id)
    return !r.winner || r.winner.movieId === TBD_ID || r.winnerTbd
  }).length
  const yearLabel = career ? '光影生涯' : yearMode === 'release' ? `${year}上映` : `${year} 年度`
  const defaultGrandTitle = career
    ? `${profile?.name ? profile.name + ' ' : ''}光影生涯奥斯卡`
    : `${profile?.name ? profile.name + ' ' : ''}${year}${yearMode === 'release' ? '上映' : ''} 私人奥斯卡`
  const defaultListTitle = `${defaultGrandTitle}完整名单`
  const defaultGrandSubtitle = 'PERSONAL ACADEMY AWARDS'
  const defaultListSubtitle = career ? 'NOMINATIONS · CAREER' : `NOMINATIONS · ${year}${yearMode === 'release' ? '上映' : ''}`

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4">
      <section className="flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 font-serif text-2xl font-bold text-[#1b4332]">
            <Trophy className="h-6 w-6" />
            奥斯卡
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            把已完成的奥斯卡评选排成海报或完整名单，导出 JPEG 后可直接上传到人人奥斯卡。
          </p>
        </div>
      </section>

      {/* 导出设置：合并为一个卡片 */}
      <div className="space-y-3 rounded-md border bg-card p-4">
        <div>
          <h3 className="font-bold">生成 {yearLabel}海报</h3>
          <p className="text-sm text-muted-foreground">
            {profile ? `${profile.name} · ` : ''}共 {awardedCount} 个奖项{missingAwardCount > 0 ? `，还有 ${missingAwardCount} 个未评出` : '，已全部评出'}。请先完成「评选」页的奖项设置，再导出海报。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="text-sm font-bold">预览内容</span>
          <div className="flex items-center gap-1 rounded-md border p-0.5 text-sm">
            <button
              className={`rounded px-2.5 py-1 transition ${preview === 'grand' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
              onClick={() => setPreview('grand')}
            >
              预览海报
            </button>
            <button
              className={`rounded px-2.5 py-1 transition ${preview === 'list' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
              onClick={() => setPreview('list')}
            >
              预览完整名单
            </button>
          </div>
          {preview === 'grand' && (
          <div className="flex items-center gap-1 rounded-md border p-0.5 text-sm">
            <button
              className={`rounded px-2.5 py-1 transition ${cols === 2 ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
              onClick={() => setCols(2)}
            >
              一行两个
            </button>
            <button
              className={`rounded px-2.5 py-1 transition ${cols === 4 ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
              onClick={() => setCols(4)}
            >
              一行四个
            </button>
            <button
              title="单元格大小与一行四个相同，每行多排 2 列，整幅宽度约为其 1.5 倍"
              className={`rounded px-2.5 py-1 transition ${cols === 6 ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
              onClick={() => setCols(6)}
            >
              一行六个
            </button>
          </div>
          )}
        </div>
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
              checked={showAvatar}
              onCheckedChange={(on) => {
                setShowAvatar(on)
                localStorage.setItem('poster-show-avatar', on ? '1' : '0')
              }}
            />
            报头显示用户头像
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
          {preview === 'list' && (
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Switch
              checked={listCitation}
              onCheckedChange={(on) => {
                setListCitation(on)
                localStorage.setItem('poster-list-citation', on ? '1' : '0')
              }}
            />
            显示颁奖词
          </label>
          )}
          {preview === 'grand' && (
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Switch
              checked={nameOnly}
              onCheckedChange={(on) => {
                setNameOnly(on)
                localStorage.setItem('poster-name-only', on ? '1' : '0')
              }}
            />
            仅显示电影名
          </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="text-sm font-bold">导出清晰度</span>
          <div className="flex items-center gap-1 rounded-md border p-0.5 text-sm">
            {([1, 2, 3] as const).map((r) => (
              <button
                key={r}
                title={preview === 'grand' ? `海报宽约 ${grandW * r} px（高度随奖项数量变化）` : `名单宽约 ${1000 * r} px（高度随奖项数量变化）`}
                className={`rounded px-2.5 py-1 transition ${ratio === r ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
                onClick={() => setRatio(r)}
              >
                {r}x
              </button>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">
            {preview === 'grand' ? `海报宽度 ${grandW * ratio} px` : `名单宽度 ${1000 * ratio} px`}（高度随奖项数量变化）
          </span>
        </div>
        {/* 三组文字样式：行间无分隔线；与导出清晰度行用分隔线分开。本机字体按钮统一一个、置于最前 */}
        <div className="space-y-2 border-t pt-3">
          <LocalFontLoaderButton />
          <TextStyleControls
            label="标题/副标题"
            value={(preview === 'grand' ? grandGroups : listGroups).title}
            onChange={(v) => updateGroups('title', v)}
          />
          <TextStyleControls
            label="奖项名/电影信息"
            value={(preview === 'grand' ? grandGroups : listGroups).info}
            onChange={(v) => updateGroups('info', v)}
          />
          {/* 主海报没有颁奖词，仅完整名单显示颁奖词控制行 */}
          {preview === 'list' && listCitation && (
            <TextStyleControls
              label="颁奖词"
              value={listGroups.citation}
              onChange={(v) => updateGroups('citation', v)}
            />
          )}
        </div>
        {/* 预览海报时：只显示海报的标题/副标题输入；与三组文字样式用分隔线分开 */}
        {preview === 'grand' && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="w-16 shrink-0 text-sm font-bold">海报标题</span>
          <Input
            className="max-w-md"
            placeholder={defaultGrandTitle}
            value={customTitle}
            onChange={(e) => {
              setCustomTitle(e.target.value)
              localStorage.setItem('poster-custom-title', e.target.value)
            }}
          />
          <Button variant="outline" size="sm" onClick={() => {
            setCustomTitle('')
            localStorage.removeItem('poster-custom-title')
          }}>
            恢复默认标题
          </Button>
        </div>
        )}
        {/* 预览完整名单时：只显示名单的标题/副标题输入；与三组文字样式用分隔线分开 */}
        {preview === 'list' && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="w-16 shrink-0 text-sm font-bold">名单标题</span>
          <Input
            className="max-w-md"
            placeholder={defaultListTitle}
            value={customListTitle}
            onChange={(e) => {
              setCustomListTitle(e.target.value)
              localStorage.setItem('poster-custom-list-title', e.target.value)
            }}
          />
          <Button variant="outline" size="sm" onClick={() => {
            setCustomListTitle('')
            localStorage.removeItem('poster-custom-list-title')
          }}>
            恢复默认标题
          </Button>
        </div>
        )}
        {preview === 'grand' && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="w-16 shrink-0 text-sm font-bold">海报副标题</span>
          <Input
            className="max-w-md"
            placeholder={defaultGrandSubtitle}
            value={customSubtitle}
            onChange={(e) => {
              setCustomSubtitle(e.target.value)
              localStorage.setItem('poster-custom-subtitle', e.target.value)
            }}
          />
          <Button variant="outline" size="sm" onClick={() => {
            setCustomSubtitle('')
            localStorage.removeItem('poster-custom-subtitle')
          }}>
            恢复默认标题
          </Button>
        </div>
        )}
        {preview === 'list' && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="w-16 shrink-0 text-sm font-bold">名单副标题</span>
          <Input
            className="max-w-md"
            placeholder={defaultListSubtitle}
            value={customListSubtitle}
            onChange={(e) => {
              setCustomListSubtitle(e.target.value)
              localStorage.setItem('poster-custom-list-subtitle', e.target.value)
            }}
          />
          <Button variant="outline" size="sm" onClick={() => {
            setCustomListSubtitle('')
            localStorage.removeItem('poster-custom-list-subtitle')
          }}>
            恢复默认标题
          </Button>
        </div>
        )}
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <Button onClick={exportCurrent} disabled={!!exporting}>
            {exporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            {preview === 'grand' ? '导出海报' : '导出完整名单'}
          </Button>
        </div>
      </div>

      {/* 预览：缩放展示实际 1080/1000 宽的海报 */}
      <div ref={previewRef} className="space-y-8 overflow-x-auto rounded-md border bg-[#e5e5dd] p-6">
        {preview === 'grand' ? (
          <div className="origin-top-left" style={{ transform: `scale(${scale})` }}>
            <GrandPoster awards={activeAwards} cols={cols} showAvatar={showAvatar} showOscar={showOscar} nameOnly={nameOnly} showQr={showQr} qrUrl={qrUrl} customTitle={customTitle} customSubtitle={customSubtitle} textGroups={grandGroups} />
          </div>
        ) : (
          <div className="origin-top-left" style={{ transform: `scale(${scale})` }}>
            <ListPoster awards={activeAwards} showAvatar={showAvatar} showOscar={showOscar} showCitation={listCitation} showQr={showQr} qrUrl={qrUrl} customTitle={customListTitle} customSubtitle={customListSubtitle} textGroups={listGroups} />
          </div>
        )}
      </div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Trophy className="h-3.5 w-3.5 text-[#c9a227]" /> 预览按 {Math.round(scale * 100)}% 自适应缩放显示。当前导出 {ratio}x 清晰度：海报宽约 {grandW * ratio} px，名单海报宽约 {1000 * ratio} px，高度随奖项数量变化。
      </p>
      {/* 底部导出入口：与顶部导出按钮等价，滚动到预览底部时无需回到设置区 */}
      <div className="flex justify-center pt-2">
        <Button size="lg" className="px-10" onClick={exportCurrent} disabled={!!exporting}>
          {exporting ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Download className="mr-2 h-5 w-5" />}
          {preview === 'grand' ? '导出海报' : '导出完整名单'}
        </Button>
      </div>
      <AlertDialog open={!!pendingExport} onOpenChange={(open) => { if (!open) setPendingExport(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>还有 {missingAwardCount} 个奖项未评出</AlertDialogTitle>
            <AlertDialogDescription>
              {preview === 'grand'
                ? `共 ${awardedCount} 个奖项，还有 ${missingAwardCount} 个奖项没有最终获奖结果，导出的海报里它们会显示「未评出」占位卡片。`
                : `共 ${awardedCount} 个奖项，还有 ${missingAwardCount} 个奖项没有最终获奖结果，导出的完整名单里它们会留空。`}
              建议先到「评选」页完成全部奖项，再导出正式海报。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>返回修改</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = pendingExport
                setPendingExport(null)
                if (target) void exportPoster(target.nodeId, target.filename)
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
