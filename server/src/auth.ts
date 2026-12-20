import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { User } from '@prisma/client'
import { prisma } from './db.js'
import { config } from './config.js'

export const SESSION_COOKIE = 'community_session'
const SESSION_DAYS = 30

// Crockford Base32（去掉 I/L/O/U，避免抄录时混淆）；20 位约 100 bit 熵。
const RECOVERY_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const RECOVERY_LENGTH = 20

export function serializeUser(user: User) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    doubanUid: user.doubanUid,
    recoveryCodeSet: Boolean(user.recoveryCodeHash),
    role: user.role,
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function generateRecoveryCode(): string {
  const bytes = randomBytes(RECOVERY_LENGTH)
  let code = ''
  for (let i = 0; i < RECOVERY_LENGTH; i += 1) code += RECOVERY_ALPHABET[bytes[i] % 32]
  return code
}

export function formatRecoveryCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? code
}

// 输入归一化：去分隔符、转大写、混淆字符映射；保存哈希前统一走这里。
export function normalizeRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0')
}

function hashRecoveryCode(normalizedCode: string): string {
  return createHash('sha256').update(`pos-recovery:${normalizedCode}`).digest('hex')
}

export function createRecoveryCode(): { formatted: string; hash: string } {
  const code = generateRecoveryCode()
  return { formatted: formatRecoveryCode(code), hash: hashRecoveryCode(code) }
}

export function recoveryCodeHashMatches(storedHash: string | null, normalizedCode: string): boolean {
  if (!storedHash) return false
  const stored = Buffer.from(storedHash, 'hex')
  const candidate = Buffer.from(hashRecoveryCode(normalizedCode), 'hex')
  return stored.length === candidate.length && timingSafeEqual(stored, candidate)
}

export async function createSession(userId: string, reply: FastifyReply): Promise<void> {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000)
  await prisma.session.create({ data: { userId, tokenHash: hashToken(token), expiresAt } })
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    expires: expiresAt,
  })
}

export async function currentUser(request: FastifyRequest): Promise<User | null> {
  const token = request.cookies[SESSION_COOKIE]
  if (!token) return null
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  })
  if (!session) return null
  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined)
    return null
  }
  return session.user
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const user = await currentUser(request)
  if (!user) {
    await reply.code(401).send({ error: '请先登录网站账号' })
    return
  }
  request.communityUser = user
}

export async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  await requireAuth(request, reply)
  if (reply.sent) return
  if (request.communityUser?.role !== 'admin') {
    await reply.code(403).send({ error: '需要管理员权限' })
  }
}

export async function destroySession(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = request.cookies[SESSION_COOKIE]
  if (token) await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } })
  reply.clearCookie(SESSION_COOKIE, { path: '/' })
}

declare module 'fastify' {
  interface FastifyRequest {
    communityUser?: User
  }
}
