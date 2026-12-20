import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from './app.js'
import { prisma } from './db.js'
import { aggregateAndPruneSiteEvents, pruneExpiredSessions } from './maintenance.js'

let app: FastifyInstance
let sequence = 0

beforeAll(async () => {
  app = await buildApp()
})

beforeEach(async () => {
  await prisma.siteEventAggregate.deleteMany()
  await prisma.siteEvent.deleteMany()
  await prisma.siteVisitor.deleteMany()
  await prisma.like.deleteMany()
  await prisma.poster.deleteMany()
  await prisma.selectionItem.deleteMany()
  await prisma.selection.deleteMany()
  await prisma.session.deleteMany()
  await prisma.user.deleteMany()
})

afterAll(async () => {
  await app.close()
  await prisma.$disconnect()
})

async function register(name?: string): Promise<{ cookie: string; id: string; username: string }> {
  sequence += 1
  const username = name ?? `admin_user_${sequence}`
  const response = await app.inject({
    method: 'POST', url: '/api/community/auth/register',
    payload: { username, password: 'password123', displayName: `管理员 ${sequence}`, doubanUid: `admin-uid-${sequence}` },
  })
  expect(response.statusCode).toBe(201)
  const cookie = response.headers['set-cookie']
  return { cookie: (Array.isArray(cookie) ? cookie[0] : cookie)!.split(';')[0], id: response.json().user.id, username }
}

async function promote(id: string) {
  await prisma.user.update({ where: { id }, data: { role: 'admin' } })
}

describe('admin api and data hygiene', () => {
  it('requires login and admin role', async () => {
    const anonymous = await app.inject({ method: 'GET', url: '/api/community/admin/overview' })
    expect(anonymous.statusCode).toBe(401)
    const { cookie } = await register()
    const forbidden = await app.inject({ method: 'GET', url: '/api/community/admin/overview', headers: { cookie } })
    expect(forbidden.statusCode).toBe(403)
    expect(forbidden.json().error).toBe('需要管理员权限')
  })

  it('lists users, changes roles, and protects self and the last admin', async () => {
    const admin = await register('admin_one')
    await promote(admin.id)
    const regular = await register('admin_regular')
    const adminCookie = admin.cookie

    const me = await app.inject({ method: 'GET', url: '/api/community/auth/me', headers: { cookie: adminCookie } })
    expect(me.json().user.role).toBe('admin')

    const overview = await app.inject({ method: 'GET', url: '/api/community/admin/overview', headers: { cookie: adminCookie } })
    expect(overview.statusCode).toBe(200)
    expect(overview.json().users).toBe(2)
    expect(overview.json().admins).toBe(1)

    const users = await app.inject({ method: 'GET', url: '/api/community/admin/users?q=admin_regular', headers: { cookie: adminCookie } })
    expect(users.statusCode).toBe(200)
    expect(users.json().total).toBe(1)
    expect(users.json().items[0].username).toBe('admin_regular')

    const selfDemote = await app.inject({ method: 'PATCH', url: `/api/community/admin/users/${admin.id}/role`, headers: { cookie: adminCookie }, payload: { role: 'user' } })
    expect(selfDemote.statusCode).toBe(400)

    const promoteOther = await app.inject({ method: 'PATCH', url: `/api/community/admin/users/${regular.id}/role`, headers: { cookie: adminCookie }, payload: { role: 'admin' } })
    expect(promoteOther.statusCode).toBe(200)
    expect(promoteOther.json().role).toBe('admin')

    const demoteOther = await app.inject({ method: 'PATCH', url: `/api/community/admin/users/${regular.id}/role`, headers: { cookie: adminCookie }, payload: { role: 'user' } })
    expect(demoteOther.statusCode).toBe(200)
    expect(demoteOther.json().role).toBe('user')

    const selfDelete = await app.inject({ method: 'DELETE', url: `/api/community/admin/users/${admin.id}`, headers: { cookie: adminCookie } })
    expect(selfDelete.statusCode).toBe(400)
  })

  it('deletes a user with their sessions and content', async () => {
    const admin = await register('admin_delete')
    await promote(admin.id)
    const target = await register('admin_target')

    const deleted = await app.inject({ method: 'DELETE', url: `/api/community/admin/users/${target.id}`, headers: { cookie: admin.cookie } })
    expect(deleted.statusCode).toBe(200)
    expect(await prisma.user.findUnique({ where: { id: target.id } })).toBeNull()
    expect(await prisma.session.count({ where: { userId: target.id } })).toBe(0)
    const me = await app.inject({ method: 'GET', url: '/api/community/auth/me', headers: { cookie: target.cookie } })
    expect(me.json().user).toBeNull()
  })

  it('prunes expired sessions but keeps valid sessions', async () => {
    const { id } = await register('session_user')
    const valid = await app.inject({
      method: 'POST', url: '/api/community/auth/register',
      payload: { username: 'session_user_valid', password: 'password123', displayName: '有效会话', doubanUid: 'session-valid' },
    })
    expect(valid.statusCode).toBe(201)
    await prisma.session.create({
      data: { userId: id, tokenHash: 'expired-token-hash', expiresAt: new Date(Date.now() - 60_000) },
    })
    expect(await pruneExpiredSessions()).toBeGreaterThanOrEqual(1)
    expect(await prisma.session.count({ where: { tokenHash: 'expired-token-hash' } })).toBe(0)
    expect(await prisma.session.count({ where: { userId: id } })).toBe(1)
    expect(await prisma.session.count({ where: { userId: valid.json().user.id } })).toBeGreaterThanOrEqual(1)
  })

  it('aggregates and prunes old site events while preserving stats', async () => {
    const admin = await register('admin_maintenance')
    await promote(admin.id)
    const oldDate = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000)
    const visitorId = 'a'.repeat(32)

    await prisma.siteEvent.createMany({
      data: [
        { eventId: '1'.repeat(32), eventType: 'visit', visitorId, createdAt: oldDate },
        { eventId: '2'.repeat(32), eventType: 'visit', visitorId, createdAt: oldDate },
        { eventId: '3'.repeat(32), eventType: 'export', posterType: 'oscar', createdAt: oldDate },
        { eventId: '4'.repeat(32), eventType: 'export', posterType: 'top', createdAt: oldDate },
        { eventId: '5'.repeat(32), eventType: 'export', posterType: 'top', createdAt: new Date() },
      ],
    })

    const before = await app.inject({ method: 'GET', url: '/api/community/stats/site' })
    expect(before.json().visitorCount).toBe(1)
    expect(before.json().exportCounts).toEqual({ oscar: 1, nominations: 0, top: 2 })

    const maintenance = await app.inject({
      method: 'POST', url: '/api/community/admin/maintenance', headers: { cookie: admin.cookie }, payload: { retentionDays: 90 },
    })
    expect(maintenance.statusCode).toBe(200)
    expect(maintenance.json().aggregated).toBe(4)
    expect(maintenance.json().pruned).toBe(4)
    expect(await prisma.siteEvent.count()).toBe(1)
    expect(await prisma.siteEventAggregate.count()).toBe(3)

    const after = await app.inject({ method: 'GET', url: '/api/community/stats/site' })
    expect(after.json().visitorCount).toBe(1)
    expect(after.json().exportCounts).toEqual({ oscar: 1, nominations: 0, top: 2 })

    // 再跑一次不会重复累加
    const again = await app.inject({
      method: 'POST', url: '/api/community/admin/maintenance', headers: { cookie: admin.cookie }, payload: { retentionDays: 90 },
    })
    expect(again.json().aggregated).toBe(0)
    expect(again.json().pruned).toBe(0)
    const afterAgain = await app.inject({ method: 'GET', url: '/api/community/stats/site' })
    expect(afterAgain.json().exportCounts).toEqual({ oscar: 1, nominations: 0, top: 2 })
  })

  it('aggregateAndPruneSiteEvents respects custom retention windows', async () => {
    const oldDate = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000)
    await prisma.siteEvent.create({
      data: { eventId: '6'.repeat(32), eventType: 'export', posterType: 'nominations', createdAt: oldDate },
    })
    const result = await aggregateAndPruneSiteEvents({ retentionDays: 7 })
    expect(result.aggregated).toBe(1)
    expect(result.pruned).toBe(1)
    expect(await prisma.siteEvent.count()).toBe(0)
    expect(await prisma.siteEventAggregate.count()).toBe(1)
  })
})
