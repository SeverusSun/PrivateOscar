import { useEffect, useState } from 'react'
import { Clapperboard, Library, Vote, Trophy, ListOrdered, BookOpen, UsersRound, Sticker, ShieldCheck, Menu, X } from 'lucide-react'
import SyncSection from '@/sections/SyncSection'
import LibrarySection from '@/sections/LibrarySection'
import AwardsSection from '@/sections/AwardsSection'
import PosterSection from '@/sections/PosterSection'
import TopSection from '@/sections/TopSection'
import CommunitySection from '@/sections/CommunitySection'
import StickerWallSection from '@/sections/StickerWallSection'
import { useStickerWorkbench } from '@/sticker/workbench'
import AboutSection from '@/sections/AboutSection'
import AdminSection from '@/sections/AdminSection'
import { useCommunityAuth } from '@/lib/communityAuthContext'
import BackToTop from '@/components/BackToTop'

const TABS: { id: string; label: string; icon: typeof Clapperboard }[] = [
  { id: 'sync', label: '同步', icon: Clapperboard },
  { id: 'library', label: '影库', icon: Library },
  { id: 'awards', label: '评选', icon: Vote },
  { id: 'poster', label: '奥斯卡', icon: Trophy },
  { id: 'top', label: 'Top榜', icon: ListOrdered },
  { id: 'sticker', label: '贴纸墙', icon: Sticker },
  { id: 'community', label: '人人奥斯卡', icon: UsersRound },
  { id: 'about', label: '关于', icon: BookOpen },
]

type TabId = string

export default function Home() {
  const { user } = useCommunityAuth()
  // 贴纸工作台提升到页面级，切换页签时不卸载截图、蒙版与推理引擎。
  const stickerWorkbench = useStickerWorkbench()
  const tabs = user?.role === 'admin' ? [...TABS, { id: 'admin', label: '管理', icon: ShieldCheck }] : TABS
  const [menuOpen, setMenuOpen] = useState(false)
  const [tab, setTab] = useState<TabId>(() => {
    // 支持 ?tab=sticker 这类深链接（贴纸墙调试/分享时省一次点击）。
    const requested = new URLSearchParams(window.location.search).get('tab')
    return requested && (requested === 'admin' || TABS.some((item) => item.id === requested)) ? requested : 'sync'
  })

  // 评选页「评选好啦」等界面通过自定义事件跳转导航（无需把 tab 状态提升进全局仓库）
  useEffect(() => {
    const onNavigate = (e: Event) => setTab((e as CustomEvent<TabId>).detail)
    window.addEventListener('po:navigate', onNavigate)
    return () => window.removeEventListener('po:navigate', onNavigate)
  }, [])

  return (
    <div className="min-h-screen">
      {/* 仿豆瓣顶部导航 */}
      <header className="sticky top-0 z-20 border-b border-[#0d5c1e] bg-[#007722] text-white shadow-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-2 sm:gap-6 sm:px-4">
          <div className="flex items-center gap-2 text-base font-bold tracking-wide sm:text-lg">
            <Clapperboard className="h-5 w-5 shrink-0" />
            私人奥斯卡
          </div>
          <nav className="hidden h-full min-w-0 flex-1 overflow-x-auto sm:flex" aria-label="主导航">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-sm transition hover:bg-[#00661e] sm:px-4 ${
                  tab === t.id ? 'bg-[#00661e] font-bold' : 'text-white/85'
                }`}
              >
                <t.icon className="h-4 w-4" />
                {t.label}
              </button>
            ))}
          </nav>
          {/* 移动端：站名始终可见，导航收进「菜单」按钮，展开后按两列列全部入口，不再靠横向滚动寻找 */}
          <button
            type="button"
            className="ml-auto flex h-10 shrink-0 items-center gap-1.5 rounded px-3 text-sm font-medium transition hover:bg-[#00661e] sm:hidden"
            aria-label={menuOpen ? '关闭导航菜单' : '打开导航菜单'}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            菜单
          </button>
        </div>
        {menuOpen && (
          <nav id="mobile-nav" aria-label="移动端导航" className="border-t border-white/15 bg-[#007722] px-3 py-3 sm:hidden">
            <div className="grid grid-cols-2 gap-1.5">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTab(t.id)
                    setMenuOpen(false)
                  }}
                  className={`flex items-center gap-2 rounded px-3 py-2.5 text-left text-sm transition ${
                    tab === t.id ? 'bg-white/15 font-bold' : 'text-white/90 hover:bg-white/10'
                  }`}
                >
                  <t.icon className="h-4 w-4 shrink-0" />
                  {t.label}
                </button>
              ))}
            </div>
          </nav>
        )}
      </header>
      {menuOpen && (
        <div
          className="fixed inset-0 z-10 bg-black/30 sm:hidden"
          aria-hidden="true"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <main className="py-8">
        {tab === 'sync' && <SyncSection />}
        {tab === 'library' && <LibrarySection />}
        {tab === 'awards' && <AwardsSection />}
        {tab === 'poster' && <PosterSection />}
        {tab === 'top' && <TopSection />}
        {tab === 'sticker' && <StickerWallSection workbench={stickerWorkbench} />}
        {tab === 'community' && <CommunitySection />}
        {tab === 'about' && <AboutSection />}
        {tab === 'admin' && <AdminSection />}
      </main>

      {/* 影库 / 评选 / 奥斯卡 / Top榜页显示可拖动回顶按钮 */}
      {tab !== 'sync' && <BackToTop />}

      <footer className="border-t py-6 text-center text-xs text-muted-foreground">
        <p>本地数据不会自动上传，主动上传的内容将公开展示 · 私人奥斯卡</p>
        <p className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <a
            href="https://beian.miit.gov.cn/"
            target="_blank"
            rel="noopener noreferrer"
            className="transition-colors hover:text-foreground hover:underline"
          >
            豫ICP备2026061766号-1
          </a>
          <a
            href="https://beian.mps.gov.cn/#/query/webSearch?code=44030002021449"
            target="_blank"
            rel="noopener noreferrer"
            className="transition-colors hover:text-foreground hover:underline"
          >
            粤公网安备44030002021449号
          </a>
        </p>
      </footer>
    </div>
  )
}
