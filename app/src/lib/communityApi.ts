import type { PosterType, SelectionSnapshot } from '@/shared/selection'

export interface CommunityUser {
  id: string
  username: string
  displayName: string
  doubanUid: string | null
  recoveryCodeSet: boolean
  role: 'user' | 'admin'
}


export interface AdminOverview {
  users: number
  admins: number
  sessions: number
  activeSessions: number
  selections: number
  posters: number
  likes: number
  stickers: number
  stickerWalls: number
  customLibraryItems: number
  siteEvents: number
  visitors: number
  aggregatesCount: number
  exportCounts: Record<PosterType, number>
  eventRetentionDays: number
}

export interface AdminUser {
  id: string
  username: string
  displayName: string
  doubanUid: string | null
  role: 'user' | 'admin'
  createdAt: string
  counts: { selections: number; stickers: number; stickerWalls: number; sessions: number }
}

export interface AdminPoster {
  pictureId: string
  posterType: PosterType
  imageUrl: string
  thumbnailUrl: string
  width: number
  height: number
  likeCount: number
  uploadedAt: string
  ownerName: string
  ownerUsername: string
  selectionId: string
  mode: 'oscars' | 'top'
  topCategoryName: string | null
  scopeType: string
  scopeYear: number | null
}

export interface AdminSticker {
  pictureId: string
  imageUrl: string
  thumbnailUrl: string
  movieTitle: string | null
  tags: string[]
  likeCount: number
  useCount: number
  createdAt: string
  ownerName: string
  ownerUsername: string
}

export interface AdminWall {
  pictureId: string
  imageUrl: string
  thumbnailUrl: string
  stickerCount: number
  likeCount: number
  createdAt: string
  ownerName: string
  ownerUsername: string
}

export interface AdminMaintenanceResult {
  sessionsPruned: number
  aggregated: number
  pruned: number
  cutoff: string
  retentionDays: number
}

export interface RecoveryLookup {
  username: string
  displayName: string
  passwordReset: false
}

export interface RecoveryResetResult {
  username: string
  displayName: string
  passwordReset: true
  recoveryCode: string
}

export interface UploadConflict {
  selectionId: string
  uploadedAt: string
  likeCount: number
  posters: { posterType: PosterType; likeCount: number }[]
}

export interface CommunityPoster {
  pictureId: string
  posterType: PosterType
  imageUrl: string
  thumbnailUrl: string
  width: number
  height: number
  likeCount: number
  likedByMe: boolean
  uploadedAt: string
  selection: {
    selectionId: string
    ownerName: string
    mode: 'oscars' | 'top'
    scopeType: 'career' | 'marked' | 'release'
    scopeYear: number | null
    topCategoryKey: string | null
    topCategoryName: string | null
  }
}

export interface SelectionStatsGroup {
  id: string
  name: string
  entries: {
    movieId: string
    title: string
    directors: string
    doubanRating: number | null
    personName: string | null
    count: number
  }[]
}

export interface CommunitySticker {
  pictureId: string
  imageUrl: string
  thumbnailUrl: string
  width: number
  height: number
  likeCount: number
  useCount: number
  likedByMe: boolean
  movieId: string | null
  movieTitle: string | null
  tags: string[]
  ownerName: string
  createdAt: string
}

export interface CommunityWall {
  pictureId: string
  imageUrl: string
  thumbnailUrl: string
  width: number
  height: number
  stickerCount: number
  likeCount: number
  likedByMe: boolean
  ownerName: string
  createdAt: string
}

export type CustomLibraryKind = 'award' | 'topCategory'

export interface CustomLibraryItem {
  id: string
  kind: CustomLibraryKind
  name: string
  description: string | null
  useCount: number
  likeCount: number
  likedByMe: boolean
  createdAt: string
}

export interface StickerUploadMeta {
  blob: Blob
  pictureId: string
  movieId?: string | null
  movieTitle?: string | null
  tags?: string[]
  filename?: string
}

export interface ExportDraft {
  blob: Blob
  selection: SelectionSnapshot | null
  pictureId: string
  posterType: PosterType
  filename: string
}

export class CommunityApiError extends Error {
  status: number
  conflict?: UploadConflict

  constructor(message: string, status: number, conflict?: UploadConflict) {
    super(message)
    this.status = status
    this.conflict = conflict
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/community${path}`, { credentials: 'include', ...init })
  } catch {
    throw new CommunityApiError('无法连接社区服务，请确认后端已启动', 0)
  }
  const data = await response.json().catch(() => ({})) as { error?: string; conflict?: UploadConflict }
  if (!response.ok) throw new CommunityApiError(data.error ?? `请求失败（${response.status}）`, response.status, data.conflict)
  return data as T
}

export const communityApi = {
  me: () => request<{ user: CommunityUser | null }>('/auth/me'),
  login: (body: { username: string; password: string; doubanUid?: string }) =>
    request<{ user: CommunityUser }>('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  register: (body: { username: string; password: string; displayName: string; doubanUid?: string }) =>
    request<{ user: CommunityUser; recoveryCode: string }>('/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
  recoveryLookup: (body: { recoveryCode: string; username?: string }) =>
    request<RecoveryLookup>('/auth/recovery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  recoveryReset: (body: { recoveryCode: string; username: string; newPassword: string }) =>
    request<RecoveryResetResult>('/auth/recovery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  regenerateRecovery: (body: { password: string }) =>
    request<{ user: CommunityUser; recoveryCode: string }>('/auth/recovery/regenerate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  precheck: (selection: SelectionSnapshot, posterType: PosterType) =>
    request<{ conflict: UploadConflict | null }>('/selections/precheck', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ selection, posterType }),
    }),
  upload: async (draft: ExportDraft, conflictMode: 'none' | 'new' | 'overwrite') => {
    if (!draft.selection) throw new CommunityApiError('缺少评选数据', 400)
    const form = new FormData()
    form.append('selection', JSON.stringify(draft.selection))
    form.append('posterType', draft.posterType)
    form.append('pictureId', draft.pictureId)
    form.append('conflictMode', conflictMode)
    form.append('file', draft.blob, draft.filename)
    return request<{ poster: CommunityPoster; overwritten: boolean }>('/selections/upload', { method: 'POST', body: form })
  },
  posters: (query: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value))
    return request<{ items: CommunityPoster[]; total: number; page: number; pageSize: number; requiresAuth: boolean }>(`/posters?${params}`)
  },
  posterYears: (scope: 'marked' | 'release') =>
    request<{ years: number[] }>(`/posters/years?scope=${scope}`),
  like: (pictureId: string, liked: boolean) =>
    request<{ liked: boolean; likeCount: number }>(`/posters/${pictureId}/like`, { method: liked ? 'DELETE' : 'POST' }),
  deleteSelection: (selectionId: string) =>
    request<{ ok: true }>(`/selections/${selectionId}`, { method: 'DELETE' }),
  selectionStats: (mode: 'oscars' | 'top') =>
    request<{ mode: 'oscars' | 'top'; groups: SelectionStatsGroup[] }>(`/stats/selections?mode=${mode}`),
  recordEvent: (event: { eventId: string; eventType: 'visit' | 'export'; posterType?: PosterType; visitorId?: string }) =>
    request<{ ok: true }>('/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(event) }),
  siteStats: () => request<{ visitorCount: number; exportCounts: Record<PosterType, number> }>('/stats/site'),
  uploadSticker: async (meta: StickerUploadMeta) => {
    const form = new FormData()
    form.append('pictureId', meta.pictureId)
    if (meta.movieId) form.append('movieId', meta.movieId)
    if (meta.movieTitle) form.append('movieTitle', meta.movieTitle)
    if (meta.tags && meta.tags.length > 0) form.append('tags', JSON.stringify(meta.tags))
    // 字段必须排在文件之前：Fastify 在 request.file() 之后才读得到 fields。
    form.append('file', meta.blob, meta.filename ?? `sticker-${meta.pictureId}.png`)
    return request<{ sticker: CommunitySticker; idempotent?: boolean }>('/stickers', { method: 'POST', body: form })
  },
  stickers: (query: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value))
    return request<{ items: CommunitySticker[]; total: number; page: number; pageSize: number; requiresAuth: boolean }>(`/stickers?${params}`)
  },
  likeSticker: (pictureId: string, liked: boolean) =>
    request<{ liked: boolean; likeCount: number }>(`/stickers/${pictureId}/like`, { method: liked ? 'DELETE' : 'POST' }),
  deleteSticker: (pictureId: string) => request<{ ok: true }>(`/stickers/${pictureId}`, { method: 'DELETE' }),
  customLibrary: (query: { kind?: CustomLibraryKind; search?: string; sort?: 'uses' | 'likes' | 'new'; limit?: number } = {}) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value))
    const queryString = params.toString()
    return request<{ items: CustomLibraryItem[] }>(`/custom-library${queryString ? `?${queryString}` : ''}`)
  },
  recordCustomLibraryUsage: (payload: { awards?: (string | { name: string; description?: string })[]; topCategory?: string | null }) =>
    request<{ updated: number }>('/custom-library/usage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
  likeCustomLibrary: (id: string, liked: boolean) =>
    request<{ liked: boolean; likeCount: number }>(`/custom-library/${encodeURIComponent(id)}/like`, { method: liked ? 'DELETE' : 'POST' }),
  recordStickerUsage: (pictureIds: string[]) =>
    request<{ updated: number }>('/stickers/usage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pictureIds }) }),
  patchSticker: (pictureId: string, patch: { movieId?: string | null; movieTitle?: string | null; addTags?: string[] }) =>
    request<{ sticker: CommunitySticker }>(`/stickers/${pictureId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  uploadWall: async (meta: { blob: Blob; pictureId: string; stickerCount: number }) => {
    const form = new FormData()
    form.append('pictureId', meta.pictureId)
    form.append('stickerCount', String(meta.stickerCount))
    form.append('file', meta.blob, `wall-${meta.pictureId}.jpg`)
    return request<{ wall: CommunityWall; idempotent?: boolean }>('/sticker-walls', { method: 'POST', body: form })
  },
  walls: (query: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value))
    return request<{ items: CommunityWall[]; total: number; page: number; pageSize: number; requiresAuth: boolean }>(`/sticker-walls?${params}`)
  },
  likeWall: (pictureId: string, liked: boolean) =>
    request<{ liked: boolean; likeCount: number }>(`/sticker-walls/${pictureId}/like`, { method: liked ? 'DELETE' : 'POST' }),
  deleteWall: (pictureId: string) => request<{ ok: true }>(`/sticker-walls/${pictureId}`, { method: 'DELETE' }),
  adminOverview: () => request<AdminOverview>('/admin/overview'),
  adminUsers: (query: { q?: string; page?: number; pageSize?: number } = {}) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value))
    return request<{ total: number; page: number; pageSize: number; items: AdminUser[] }>(`/admin/users?${params}`)
  },
  adminSetRole: (id: string, role: 'admin' | 'user') =>
    request<{ id: string; username: string; role: string }>(`/admin/users/${id}/role`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }),
    }),
  adminDeleteUser: (id: string) => request<{ ok: true }>(`/admin/users/${id}`, { method: 'DELETE' }),
  adminPosters: (query: { page?: number; pageSize?: number } = {}) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, String(value))
    return request<{ total: number; page: number; pageSize: number; items: AdminPoster[] }>(`/admin/posters?${params}`)
  },
  adminDeletePoster: (pictureId: string) => request<{ ok: true }>(`/admin/posters/${pictureId}`, { method: 'DELETE' }),
  adminStickers: (query: { page?: number; pageSize?: number } = {}) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, String(value))
    return request<{ total: number; page: number; pageSize: number; items: AdminSticker[] }>(`/admin/stickers?${params}`)
  },
  adminDeleteSticker: (pictureId: string) => request<{ ok: true }>(`/admin/stickers/${pictureId}`, { method: 'DELETE' }),
  adminWalls: (query: { page?: number; pageSize?: number } = {}) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, String(value))
    return request<{ total: number; page: number; pageSize: number; items: AdminWall[] }>(`/admin/walls?${params}`)
  },
  adminDeleteWall: (pictureId: string) => request<{ ok: true }>(`/admin/walls/${pictureId}`, { method: 'DELETE' }),
  adminRunMaintenance: (body: { retentionDays?: number } = {}) =>
    request<AdminMaintenanceResult>('/admin/maintenance', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',')
  const mime = header.match(/^data:([^;]+)/)?.[1] ?? 'application/octet-stream'
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}
