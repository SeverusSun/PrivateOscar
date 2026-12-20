import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

const points = [
  '恢复码用于在没有邮箱的情况下找回账号：忘记密码或忘记网站账号时，在登录窗口点「忘记密码 / 找回账号」，输入恢复码即可找到账号并重设密码。',
  '请立即抄写或复制到安全的地方离线保存，不要只留在浏览器或聊天记录中。',
  '请勿把恢复码告诉任何人：任何持有恢复码的人都可以重置你的密码并访问账号。',
  '重置密码后，旧密码、旧恢复码立即失效，并会生成新的恢复码，需要重新保存。',
  '如果忘记或丢失恢复码但还记得当前密码：可登录后在账号设置中点击「重置恢复码 / 生成恢复码」，输入当前密码生成新恢复码，旧恢复码立即失效。',
]

export default function RecoveryCodeCard({ code, extra }: { code: string; extra?: string }) {
  return (
    <div className="space-y-3">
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
      {extra && <p className="text-sm font-medium">{extra}</p>}
      <div className="space-y-1.5 rounded-md border bg-muted/30 p-3">
        <p className="text-xs font-semibold text-foreground">关于恢复码</p>
        <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-muted-foreground">
          {points.map((point) => <li key={point}>{point}</li>)}
        </ul>
      </div>
    </div>
  )
}
