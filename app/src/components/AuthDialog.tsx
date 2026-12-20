import { useEffect, useState, type FormEvent } from 'react'
import { Check, KeyRound, Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import RecoveryCodeCard from '@/components/RecoveryCodeCard'
import { communityApi } from '@/lib/communityApi'
import { useCommunityAuth } from '@/lib/communityAuthContext'
import { useStore } from '@/store'

type Mode = 'login' | 'register' | 'recover'
type RecoverStep = 'input' | 'found' | 'done'

export default function AuthDialog() {
  const { authOpen, setAuthOpen, authenticate } = useCommunityAuth()
  const { profile } = useStore()
  const [mode, setMode] = useState<Mode>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [registerDoubanUid, setRegisterDoubanUid] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [issuedCode, setIssuedCode] = useState('')
  const [recoveryStep, setRecoveryStep] = useState<RecoverStep>('input')
  const [recoveryCode, setRecoveryCode] = useState('')
  const [recoveryUsername, setRecoveryUsername] = useState('')
  const [foundUsername, setFoundUsername] = useState('')
  const [foundDisplayName, setFoundDisplayName] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  useEffect(() => {
    if (authOpen) return
    setMode('login')
    setPassword('')
    setRegisterDoubanUid('')
    setError('')
    setIssuedCode('')
    setRecoveryStep('input')
    setRecoveryCode('')
    setRecoveryUsername('')
    setFoundUsername('')
    setFoundDisplayName('')
    setNewPassword('')
    setConfirmPassword('')
  }, [authOpen])

  useEffect(() => {
    if (authOpen && mode === 'register' && !issuedCode) setRegisterDoubanUid(profile?.uid ?? '')
  }, [authOpen, mode, profile?.uid, issuedCode])

  function switchMode(next: Mode) {
    if (next === 'register') setRegisterDoubanUid(profile?.uid ?? '')
    setMode(next)
    setError('')
    setIssuedCode('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await authenticate(mode as 'login' | 'register', {
        username: username.trim(), password,
        displayName: displayName.trim() || profile?.name || username.trim(),
        doubanUid: mode === 'register' ? (registerDoubanUid.trim() || undefined) : profile?.uid,
      })
      setPassword('')
      if (mode === 'register' && result.recoveryCode) setIssuedCode(result.recoveryCode)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  async function lookupAccount(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await communityApi.recoveryLookup({
        recoveryCode: recoveryCode.trim(),
        username: recoveryUsername.trim() || undefined,
      })
      setFoundUsername(result.username)
      setFoundDisplayName(result.displayName)
      setRecoveryStep('found')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '查找失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  async function resetPassword(event: FormEvent) {
    event.preventDefault()
    if (newPassword !== confirmPassword) {
      setError('两次输入的新密码不一致')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await communityApi.recoveryReset({
        recoveryCode: recoveryCode.trim(),
        username: foundUsername,
        newPassword,
      })
      setIssuedCode(result.recoveryCode)
      setRecoveryStep('done')
      setNewPassword('')
      setConfirmPassword('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '重置失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  const title = mode === 'login' ? '登录社区账号'
    : mode === 'register' ? (issuedCode ? '注册成功' : '注册社区账号')
      : recoveryStep === 'done' ? '密码已重置' : recoveryStep === 'found' ? '设置新密码' : '找回账号'

  const description = mode === 'login' ? `上传、覆盖和点赞以网站账号为准。${profile ? `若该账号尚未绑定豆瓣 UID，将绑定为当前同步 UID ${profile.uid}。` : '该账号需要绑定豆瓣 UID 后才能上传当前同步档案对应的内容。'}`
    : mode === 'register' ? `注册成功后会生成一次性展示的恢复码，请务必保存；忘记密码或账号时凭恢复码可找回。绑定豆瓣账户用于确认上传归属和检测重复评选，同一个豆瓣账户可以绑定多个社区账号。${profile ? `已将当前同步的豆瓣 UID（${profile.uid}）填入输入框，可修改。` : '当前未同步豆瓣档案，请在输入框中手动填写豆瓣 UID。'}`
      : recoveryStep === 'done' ? '请用新密码重新登录，旧密码和旧恢复码均已失效。'
        : recoveryStep === 'found' ? `已找到账号「${foundDisplayName}」（${foundUsername}）。`
          : '输入注册时生成的恢复码即可找回账号并重设密码，无需邮箱。'

  return (
    <Dialog open={authOpen} onOpenChange={(open) => !busy && setAuthOpen(open)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {mode === 'register' && issuedCode && (
          <div className="space-y-4">
            <RecoveryCodeCard
              code={issuedCode}
              extra="注册成功。恢复码只显示这一次，网站之后无法再次查看，请立即保存。"
            />
            <Button type="button" variant="destructive" className="w-full" onClick={() => setAuthOpen(false)}>
              <Check className="mr-2 h-4 w-4" />我已保存，开始使用
            </Button>
          </div>
        )}

        {mode === 'recover' && recoveryStep === 'done' && issuedCode && (
          <div className="space-y-4">
            <RecoveryCodeCard
              code={issuedCode}
              extra="密码重置后恢复码已更换，旧恢复码与旧登录会话均已失效。请保存新的恢复码。"
            />
            <Button type="button" className="w-full" onClick={() => { switchMode('login'); setRecoveryStep('input') }}>
              使用新密码登录
            </Button>
          </div>
        )}

        {mode === 'recover' && recoveryStep === 'input' && (
          <form className="space-y-4" onSubmit={lookupAccount}>
            <div className="space-y-2">
              <Label htmlFor="community-recovery-code">恢复码</Label>
              <Input
                id="community-recovery-code" value={recoveryCode} onChange={(event) => setRecoveryCode(event.target.value)}
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" autoComplete="off" required
                className="font-mono tracking-wide uppercase"
              />
              <p className="text-xs text-muted-foreground">不区分大小写，可省略短横线；字母 I、L 按 1 处理，O 按 0 处理。</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="community-recovery-username">网站账号（可选）</Label>
              <Input
                id="community-recovery-username" value={recoveryUsername} onChange={(event) => setRecoveryUsername(event.target.value)}
                placeholder="填写可加快校验" autoComplete="username" maxLength={32}
              />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              查找账号
            </Button>
          </form>
        )}

        {mode === 'recover' && recoveryStep === 'found' && (
          <form className="space-y-4" onSubmit={resetPassword}>
            <div className="space-y-2">
              <Label htmlFor="community-new-password">新密码</Label>
              <Input
                id="community-new-password" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)}
                placeholder="至少 8 位" autoComplete="new-password" required minLength={8} maxLength={72}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="community-confirm-password">确认新密码</Label>
              <Input
                id="community-confirm-password" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="再次输入新密码" autoComplete="new-password" required minLength={8} maxLength={72}
              />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              重置密码
            </Button>
            <Button type="button" variant="link" className="w-full" onClick={() => { setRecoveryStep('input'); setError('') }} disabled={busy}>
              返回修改恢复码
            </Button>
          </form>
        )}

        {(mode === 'login' || (mode === 'register' && !issuedCode)) && (
          <form className="space-y-4" onSubmit={submit}>
            <div className="space-y-2">
              <Label htmlFor="community-username">网站账号</Label>
              <Input id="community-username" value={username} onChange={(event) => setUsername(event.target.value)}
                placeholder="3–32 位字母、数字或下划线" autoComplete="username" required minLength={3} maxLength={32} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="community-password">密码</Label>
              <Input id="community-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)}
                placeholder="至少 8 位" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={8} maxLength={72} />
            </div>
            {mode === 'register' && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="community-display-name">公开显示名称</Label>
                  <Input id="community-display-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)}
                    placeholder={profile?.name ?? '用于人人奥斯卡展示'} required maxLength={100} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="community-douban-uid">绑定豆瓣账户</Label>
                  <Input id="community-douban-uid" value={registerDoubanUid} onChange={(event) => setRegisterDoubanUid(event.target.value)}
                    placeholder="豆瓣 UID（豆瓣个人主页地址中的数字）" autoComplete="off" required maxLength={100} />
                  <p className="text-xs leading-relaxed text-muted-foreground">用于确认上传归属和检测重复评选；已同步豆瓣档案时自动填入，可修改。未同步时请手动输入。</p>
                </div>
              </>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {mode === 'login' ? '登录' : '注册并登录'}
            </Button>
          </form>
        )}

        <DialogFooter className="sm:justify-center">
          {mode === 'recover' && recoveryStep === 'input' && (
            <Button variant="link" onClick={() => switchMode('login')} disabled={busy}>返回登录</Button>
          )}
          {mode === 'recover' && recoveryStep === 'found' && null}
          {mode === 'login' && (
            <>
              <Button variant="link" onClick={() => switchMode('recover')} disabled={busy}>
                <KeyRound className="mr-1 h-4 w-4" />忘记密码 / 找回账号
              </Button>
              <Button variant="link" onClick={() => switchMode('register')} disabled={busy}>没有账号？注册一个</Button>
            </>
          )}
          {mode === 'register' && !issuedCode && (
            <Button variant="link" onClick={() => switchMode('login')} disabled={busy}>已有账号？返回登录</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
