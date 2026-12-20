import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { communityApi, type CommunityUser } from '@/lib/communityApi'
import { flushCommunityEvents, trackCommunityVisit } from '@/lib/communityEvents'
import { CommunityAuthContext, type Credentials } from '@/lib/communityAuthContext'
import AuthDialog from '@/components/AuthDialog'

export function CommunityAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CommunityUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [authOpen, setAuthOpen] = useState(false)

  useEffect(() => {
    communityApi.me().then((result) => setUser(result.user)).catch(() => setUser(null)).finally(() => setLoading(false))
    trackCommunityVisit()
    const flush = () => { void flushCommunityEvents() }
    window.addEventListener('online', flush)
    return () => window.removeEventListener('online', flush)
  }, [])

  async function authenticate(mode: 'login' | 'register', credentials: Credentials) {
    if (mode === 'register') {
      const result = await communityApi.register({ ...credentials, displayName: credentials.displayName!.trim() })
      setUser(result.user)
      toast.success('注册并登录成功')
      return { user: result.user, recoveryCode: result.recoveryCode }
    }
    const result = await communityApi.login(credentials)
    setUser(result.user)
    setAuthOpen(false)
    toast.success('登录成功')
    return { user: result.user }
  }

  async function regenerateRecovery(password: string) {
    const result = await communityApi.regenerateRecovery({ password })
    setUser(result.user)
    return result.recoveryCode
  }

  async function logout() {
    await communityApi.logout()
    setUser(null)
    toast.success('已退出社区账号')
  }

  return (
    <CommunityAuthContext.Provider value={{ user, loading, authOpen, setAuthOpen, openAuth: () => setAuthOpen(true), authenticate, regenerateRecovery, logout }}>
      {children}
      <AuthDialog />
    </CommunityAuthContext.Provider>
  )
}
