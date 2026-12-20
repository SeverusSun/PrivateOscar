import { useEffect, useState, type FormEvent } from 'react'
import { Check, Copy, KeyRound, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { communityApi } from '@/lib/communityApi'
import { useCommunityAuth } from '@/lib/communityAuthContext'
import { useStore } from '@/store'

type Mode = 'login' | 'register' | 'recover'
type RecoverStep = 'input' | 'found' | 'done'

function RecoveryCodeCard({ code, hint }: { code: string; hint: string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 rounded-lg border bg-muted/50 p-3">
        <code className="flex-1 select-all break-all font-mono text-base font-semibold tracking-wide">{code}</code>
        <Button
          type="button" variant="outline" size="icon" aria-label="复制恢复码"
          onClick={() => {
            navigator.clipboard.writeText(code)
              .then(() => toast.success('已复制恢复码'))
              .catch(() => toast.error('复制失败，请手动选中复制'))
          }}
        >
          <Copy className="h-4 w-4" />
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
    </div>
  )
}

export default function AuthDialog() {
  const { authOpen, setAuthOpen, authenticate } = useCommunityAuth()
  const { profile } = useStore()
  const [mode, setMode] = useState<Mode>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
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

  function switchMode(next: Mode) {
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
        doubanUid: profile?.uid,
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

  const description = mode === 'login' ? `上传、覆盖和点赞以网站账号为准。${profile ? `当前同步 UID 将绑定为 ${profile.uid}。` : '注册时可暂不绑定豆瓣 UID。'}`
    : mode === 'register' ? `注册成功后会生成一次性可用的恢复码，请妥善保存；忘记密码时凭恢复码可找回账号。${profile ? `当前同步 UID 将绑定为 ${profile.uid}。` : ''}`
      : recoveryStep === 'done' ? '请用新密码重新登录，旧密码和旧恢复码均已失效。'
        : recoveryStep === 'found' ? `已找到账号「${foundDisplayName}」（${foundUsername}）。`
          : '输入注册时生成的恢复码即可找回账号并重设密码，无需邮箱。'

  return (
    <Dialog open={authOpen} onOpenChange={(open) => !busy && setAuthOpen(open)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {mode === 'register' && issuedCode && (
          <div className="space-y-4">
            <RecoveryCodeCard
              code={issuedCode}
              hint="恢复码只显示这一次，网站无法再次查看。请立即抄写或复制保存；如果遗失，可登录后在账号设置中重置。"
            />
            <Button type="button" className="w-full" onClick={() => setAuthOpen(false)}>
              <Check className="mr-2 h-4 w-4" />我已保存，开始使用
            </Button>
          </div>
        )}

        {mode === 'recover' && recoveryStep === 'done' && issuedCode && (
          <div className="space-y-4">
            <RecoveryCodeCard
              code={issuedCode}
              hint="密码重置后恢复码已更换，旧恢复码与旧登录会话均已失效。请保存新的恢复码。"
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
              <div className="space-y-2">
                <Label htmlFor="community-display-name">公开显示名称</Label>
                <Input id="community-display-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)}
                  placeholder={profile?.name ?? '用于人人奥斯卡展示'} required maxLength={100} />
              </div>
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
