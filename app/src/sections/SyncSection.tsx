import { useState } from 'react'
import { RefreshCw, Clapperboard, Link2, UserRound, Trash2, UsersRound } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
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
import { useStore } from '@/store'
import type { Profile } from '@/types'
import { proxiedImage } from '@/lib/storage'
import { fetchUser, parseUid, syncMovies, type SyncProgress } from '@/lib/douban'
import CommunityAccountControls from '@/components/CommunityAccountControls'

export default function SyncSection() {
  const { profile, movies, results, topPicks, applySyncedAccount, resetAll } = useStore()
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<SyncProgress | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [pendingSwitch, setPendingSwitch] = useState<{ uid: string; profile: Profile } | null>(null)
  const [includeTv, setIncludeTv] = useState(() => localStorage.getItem('sync-include-tv') === '1')

  const selectionCount = Object.keys(results).length + Object.keys(topPicks).length
  const hasExistingData = !!profile || movies.length > 0 || selectionCount > 0

  // 拉取与写入分离：只有完整同步成功后才原子地更新资料与影库，避免中途失败留下半套数据
  async function commitSync(uid: string, nextProfile: Profile, switchingAccount: boolean) {
    const list = await syncMovies(uid, setProgress, { includeTv })
    applySyncedAccount(nextProfile, list, { clearSelections: switchingAccount })
    toast.success(
      switchingAccount && selectionCount > 0
        ? `已切换账号并清空原评选与 Top 榜，同步完成，共 ${list.length} 条词条`
        : `同步完成，共 ${list.length} 条词条`
    )
  }

  async function handleSync() {
    try {
      setBusy(true)
      setProgress({ phase: '正在解析账号…', done: 0, total: 0 })
      const uid = parseUid(input || profile?.uid || '')
      const p = await fetchUser(uid)
      // 换了豆瓣账号（或此前没有账号但已有本地数据）时，先让用户确认会覆盖影库并清空旧评选
      const switchingAccount = !profile || profile.uid !== p.uid
      if (switchingAccount && hasExistingData) {
        setPendingSwitch({ uid, profile: p })
        setProgress(null)
        return
      }
      setProgress({ phase: '账号验证成功', done: 0, total: 0 })
      await commitSync(uid, p, switchingAccount)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '同步失败，请稍后重试')
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  async function handleConfirmSwitch() {
    const target = pendingSwitch
    if (!target) return
    setPendingSwitch(null)
    try {
      setBusy(true)
      await commitSync(target.uid, target.profile, true)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '同步失败，请稍后重试')
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  const doneCount = movies.filter((m) => m.status === 'done').length
  const doingCount = movies.filter((m) => m.status === 'doing').length
  const wishCount = movies.filter((m) => m.status === 'wish').length
  const manualCount = movies.filter((m) => m.status === 'manual').length

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-primary">
            <Clapperboard className="h-5 w-5" /> 同步豆瓣账户
          </CardTitle>
          <CardDescription>
            输入你的豆瓣用户 ID 或主页链接（如 https://www.douban.com/people/abc/），自动抓取「想看 / 在看 /
            看过」的全部电影词条。所有数据仅保存在你自己的浏览器本地。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="douban-input">豆瓣账号</Label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Link2 className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="douban-input"
                  className="pl-9"
                  placeholder={profile ? `${profile.name}（${profile.uid}）` : '用户 ID 或主页链接'}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                />
              </div>
              <Button onClick={handleSync} disabled={busy}>
                {busy ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : null}
                {busy ? '同步中…' : profile ? '重新同步' : '开始同步'}
              </Button>
              <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-sm text-muted-foreground">
                <Checkbox
                  checked={includeTv}
                  onCheckedChange={(v) => {
                    setIncludeTv(!!v)
                    localStorage.setItem('sync-include-tv', v ? '1' : '0')
                  }}
                />
                包含动画/剧集
              </label>
            </div>
          </div>

          {progress && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>{progress.phase}</span>
                {progress.total > 0 && (
                  <span>
                    {progress.done} / {progress.total}
                  </span>
                )}
              </div>
              <Progress value={progress.total ? (progress.done / progress.total) * 100 : 30} />
            </div>
          )}
        </CardContent>
      </Card>

      {/* 豆瓣账户卡：未同步时也显示占位（头像空白、待同步、0 部、清空按钮禁用） */}
      <Card>
        <CardContent className="flex items-center gap-4 pt-6">
          <Avatar className="h-14 w-14">
            {profile && <AvatarImage src={proxiedImage(profile.avatar)} referrerPolicy="no-referrer" />}
            <AvatarFallback>
              <UserRound className="h-6 w-6" />
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 space-y-1">
            <div className="text-lg font-bold">{profile?.name ?? '待同步'}</div>
            <div className="text-sm text-muted-foreground">
              书影音档案共 {movies.length} 部 · 看过 {doneCount} · 在看 {doingCount} · 想看 {wishCount} · 手动同步 {manualCount}
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={!profile}
            className={confirmReset ? 'border-destructive text-destructive hover:text-destructive' : 'shrink-0 text-muted-foreground hover:text-destructive'}
              onClick={() => {
                if (confirmReset) {
                  resetAll()
                  setConfirmReset(false)
                  toast.success('已清空全部数据，恢复默认')
                } else {
                  setConfirmReset(true)
                  window.setTimeout(() => setConfirmReset(false), 3500)
                }
              }}
            >
              <Trash2 className="mr-1.5 h-4 w-4" /> {confirmReset ? '真的吗？请再次点击' : '清空同步数据'}
            </Button>
          </CardContent>
        </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-primary">
            <UsersRound className="h-5 w-5" /> 社区账号
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* 登录按钮独立一行，居中于标题下方 */}
          <div className="flex justify-center">
            <CommunityAccountControls />
          </div>
          {/* 三条澄清：小圆点无序列表，浅灰色 */}
          <div className="space-y-1 text-sm leading-6 text-muted-foreground">
            <p>· 仅用于「人人奥斯卡」的上传、覆盖、点赞和删除自己的评选。</p>
            <p>· 社区账号是本网站的独立账号，不是豆瓣登录，也不会获取你的豆瓣密码。绑定豆瓣 UID 只用于确认上传归属和检测重复评选；多个社区账号可以绑定同一个豆瓣账户。</p>
            <p>· 不登录社区账号，不影响豆瓣同步、私人评选和海报导出。</p>
          </div>
        </CardContent>
      </Card>

      <AlertDialog open={!!pendingSwitch} onOpenChange={(open) => { if (!open) setPendingSwitch(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              切换到豆瓣账号「{pendingSwitch?.profile.name ?? pendingSwitch?.uid}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              当前数据属于{profile ? `「${profile.name}」` : '未绑定豆瓣账号的本地数据'}（影库 {movies.length} 部
              {selectionCount > 0 ? `，已有 ${selectionCount} 项评选结果 / Top 榜选片` : ''}）。
              继续同步会用新账号的影库覆盖当前影库，并清空全部奥斯卡评选结果与 Top 榜选片，操作无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleConfirmSwitch()}>覆盖影库并清空旧评选</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
