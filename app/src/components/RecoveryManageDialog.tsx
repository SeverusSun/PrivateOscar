import { useEffect, useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import RecoveryCodeCard from '@/components/RecoveryCodeCard'
import { useCommunityAuth } from '@/lib/communityAuthContext'

export default function RecoveryManageDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user, regenerateRecovery } = useCommunityAuth()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [newCode, setNewCode] = useState('')

  useEffect(() => {
    if (open) return
    setPassword('')
    setError('')
    setNewCode('')
  }, [open])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const code = await regenerateRecovery(password)
      setNewCode(code)
      setPassword('')
      toast.success('恢复码已更新')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '重置失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{user?.recoveryCodeSet ? '重置恢复码' : '生成恢复码'}</DialogTitle>
          <DialogDescription>
            恢复码用于在忘记密码或忘记网站账号时找回账号，无需邮箱。生成新恢复码后，旧的恢复码会立即失效。请先输入当前密码验证身份，再保存新生成的恢复码。
          </DialogDescription>
        </DialogHeader>
        {newCode ? (
          <div className="space-y-4">
            <RecoveryCodeCard code={newCode} extra="新恢复码只显示这一次，网站只保存其哈希，之后无法再次查看；登录会话保持有效。" />
            <Button type="button" variant="destructive" className="w-full" onClick={() => onOpenChange(false)}>我已保存</Button>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={submit}>
            <div className="space-y-2">
              <Label htmlFor="recovery-current-password">当前密码</Label>
              <Input
                id="recovery-current-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)}
                placeholder="输入当前登录密码" autoComplete="current-password" required minLength={8} maxLength={72}
              />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {user?.recoveryCodeSet ? '确认重置恢复码' : '生成恢复码'}
            </Button>
          </form>
        )}
        {!newCode && (
          <DialogFooter className="sm:justify-center">
            <Button variant="link" onClick={() => onOpenChange(false)} disabled={busy}>取消</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
