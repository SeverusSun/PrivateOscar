import { useState } from 'react'
import { KeyRound, LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import RecoveryManageDialog from '@/components/RecoveryManageDialog'
import { useCommunityAuth } from '@/lib/communityAuthContext'

export default function CommunityAccountControls() {
  const { user, loading, openAuth, logout } = useCommunityAuth()
  const [recoveryOpen, setRecoveryOpen] = useState(false)

  return (
    <div className="flex flex-wrap items-center gap-3">
      {user ? (
        <>
          <span className="text-sm font-medium">已登录：{user.displayName}</span>
          <Button variant="outline" size="sm" onClick={() => setRecoveryOpen(true)}>
            <KeyRound className="mr-1.5 h-4 w-4" />{user.recoveryCodeSet ? '重置恢复码' : '生成恢复码'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void logout()}>
            <LogOut className="mr-1.5 h-4 w-4" />退出社区账号
          </Button>
          <RecoveryManageDialog open={recoveryOpen} onOpenChange={setRecoveryOpen} />
        </>
      ) : (
        <Button variant="outline" size="sm" onClick={openAuth} disabled={loading}>登录社区账号</Button>
      )}
    </div>
  )
}
