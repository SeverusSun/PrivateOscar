import { createContext, useContext } from 'react'
import type { CommunityUser } from '@/lib/communityApi'

export interface Credentials {
  username: string
  password: string
  displayName?: string
  doubanUid?: string
}

interface CommunityAuthContextValue {
  user: CommunityUser | null
  loading: boolean
  authOpen: boolean
  setAuthOpen: (open: boolean) => void
  openAuth: () => void
  /** 注册时返回新账号的恢复码；登录时不返回恢复码 */
  authenticate: (mode: 'login' | 'register', credentials: Credentials) => Promise<{ user: CommunityUser; recoveryCode?: string }>
  /** 用当前密码重新生成恢复码（旧恢复码立即失效） */
  regenerateRecovery: (password: string) => Promise<string>
  logout: () => Promise<void>
}

export const CommunityAuthContext = createContext<CommunityAuthContextValue | null>(null)

export function useCommunityAuth(): CommunityAuthContextValue {
  const context = useContext(CommunityAuthContext)
  if (!context) throw new Error('useCommunityAuth 必须在 CommunityAuthProvider 内使用')
  return context
}
