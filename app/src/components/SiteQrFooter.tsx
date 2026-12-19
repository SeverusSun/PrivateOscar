import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

/** 海报底部展示的站点信息 */
export const SITE_NAME = '私人奥斯卡'
export const SITE_DOMAIN = 'privateoscar.cn'
export const SITE_URL = 'https://privateoscar.cn'
export const SITE_SLOGAN = 'Private_Oscar（私人奥斯卡）—— 基于你的豆瓣书影音档案，举办一场完全属于你自己的电影奥斯卡，并生成可以分享的专属海报。'

const GOLD = '#c9a227'
const INK_GREEN = '#1b4332'
const TITLE_FONT = '"KaiTi", "STKaiti", "KaiTi SC", "楷体", "Noto Serif SC", serif'

let cachedQr: string | null = null
let pendingQr: Promise<string> | null = null
const listeners = new Set<(url: string) => void>()

function loadQr(): Promise<string> {
  if (cachedQr) return Promise.resolve(cachedQr)
  if (!pendingQr) {
    pendingQr = QRCode.toDataURL(SITE_URL, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 360,
      color: { dark: INK_GREEN, light: '#ffffff' },
    })
      .then((url) => {
        cachedQr = url
        listeners.forEach((fn) => fn(url))
        return url
      })
      .finally(() => {
        pendingQr = null
      })
  }
  return pendingQr
}

/** 生成并缓存站点首页二维码（dataURL）；导出时图片已内联，html-to-image 不会产生跨域问题 */
export function useSiteQrCode(): string {
  const [url, setUrl] = useState(() => cachedQr ?? '')
  useEffect(() => {
    if (cachedQr) {
      setUrl(cachedQr)
      return
    }
    let alive = true
    const listener = (next: string) => {
      if (alive) setUrl(next)
    }
    listeners.add(listener)
    loadQr()
      .then((next) => {
        if (alive) setUrl(next)
      })
      .catch(() => {})
    return () => {
      alive = false
      listeners.delete(listener)
    }
  }, [])
  return url
}

/** 海报/名单/榜单底部的站点信息段落：整体居中，左侧网站名、Slogan、域名，右侧站点二维码 */
export default function SiteQrFooter({ qrUrl, width, titleFont }: { qrUrl: string; width: number; titleFont?: string }) {
  const big = width >= 1500
  const qrSize = big ? 156 : 108
  return (
    <div
      className="flex items-center justify-center border-t border-[#d8d8cc]"
      style={{ marginTop: big ? 32 : 22, paddingTop: big ? 20 : 14, gap: big ? 32 : 20 }}
    >
      <div className="text-center" style={{ minWidth: 0, maxWidth: big ? 680 : 600 }}>
        <div
          style={{
            fontFamily: titleFont || TITLE_FONT,
            fontSize: big ? 34 : 24,
            fontWeight: 700,
            color: INK_GREEN,
            letterSpacing: '0.08em',
          }}
        >
          {SITE_NAME}
        </div>
        <div style={{ marginTop: big ? 8 : 5, fontSize: big ? 17 : 13, lineHeight: 1.5, color: '#4b5563' }}>{SITE_SLOGAN}</div>
        <div style={{ marginTop: big ? 6 : 4, fontSize: big ? 16 : 12, color: GOLD, letterSpacing: '0.08em' }}>
          {SITE_DOMAIN}
        </div>
      </div>
      {qrUrl ? (
        <img
          src={qrUrl}
          alt={`扫码访问 ${SITE_URL}`}
          width={qrSize}
          height={qrSize}
          style={{ width: qrSize, height: qrSize, flexShrink: 0, borderRadius: 6, background: '#ffffff' }}
        />
      ) : (
        <div style={{ width: qrSize, height: qrSize, flexShrink: 0, borderRadius: 6, background: '#ecece2' }} />
      )}
    </div>
  )
}
