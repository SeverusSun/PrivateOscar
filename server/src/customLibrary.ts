import type { FastifyInstance } from 'fastify'
import { z, type ZodType } from 'zod'
import { Prisma } from '@prisma/client'
import { config } from './config.js'
import { prisma } from './db.js'
import { currentUser, requireAuth } from './auth.js'
import {
  CUSTOM_LIBRARY_LIMITS,
  customLibraryQuerySchema,
  customLibraryUsageSchema,
  customNameKey,
  normalizeCustomName,
} from '../../app/src/shared/customLibrary.js'

function parse<T>(schema: ZodType<T>, value: unknown): T {
  return schema.parse(value)
}

type LibraryRow = Prisma.CustomLibraryItemGetPayload<object>

function publicItem(row: LibraryRow, likedByMe = false) {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    useCount: row.useCount,
    likeCount: row.likeCount,
    likedByMe,
    createdAt: row.createdAt.toISOString(),
  }
}

export function registerCustomLibraryRoutes(app: FastifyInstance) {
  app.get('/api/community/custom-library', async (request) => {
    const query = parse(customLibraryQuerySchema, request.query)
    const where: Prisma.CustomLibraryItemWhereInput = {
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.search ? { nameKey: { contains: customNameKey(query.search) } } : {}),
    }
    const orderBy: Prisma.CustomLibraryItemOrderByWithRelationInput[] =
      query.sort === 'likes'
        ? [{ likeCount: 'desc' }, { useCount: 'desc' }, { createdAt: 'desc' }]
        : query.sort === 'new'
          ? [{ createdAt: 'desc' }]
          : [{ useCount: 'desc' }, { likeCount: 'desc' }, { createdAt: 'desc' }]
    const items = await prisma.customLibraryItem.findMany({ where, orderBy, take: query.limit })
    const user = await currentUser(request)
    const liked = user
      ? await prisma.customLibraryLike.findMany({
          where: { userId: user.id, itemId: { in: items.map((item) => item.id) } },
          select: { itemId: true },
        })
      : []
    const likedIds = new Set(liked.map((row) => row.itemId))
    return { items: items.map((item) => publicItem(item, likedIds.has(item.id))) }
  })

  app.post('/api/community/custom-library/usage', {
    config: { rateLimit: { max: config.isTest ? 10_000 : 120, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const body = parse(customLibraryUsageSchema, request.body ?? {})
    const entries: { kind: 'award' | 'topCategory'; name: string; key: string }[] = []
    const seen = new Set<string>()
    const push = (kind: 'award' | 'topCategory', raw: string) => {
      const name = normalizeCustomName(raw).slice(0, CUSTOM_LIBRARY_LIMITS.maxNameLength)
      if (!name) return
      const key = customNameKey(name)
      const dedupeKey = `${kind}:${key}`
      if (seen.has(dedupeKey)) return
      seen.add(dedupeKey)
      entries.push({ kind, name, key })
    }
    for (const award of body.awards ?? []) push('award', award)
    if (body.topCategory) push('topCategory', body.topCategory)
    if (entries.length === 0) return reply.code(400).send({ error: '没有可记录的自定义项' })
    await prisma.$transaction(async (tx) => {
      for (const entry of entries) {
        await tx.customLibraryItem.upsert({
          where: { kind_nameKey: { kind: entry.kind, nameKey: entry.key } },
          create: { kind: entry.kind, name: entry.name, nameKey: entry.key, useCount: 1 },
          update: { useCount: { increment: 1 } },
        })
      }
    })
    return reply.send({ updated: entries.length })
  })

  app.post('/api/community/custom-library/:id/like', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = parse(z.object({ id: z.string().min(1).max(100) }), request.params)
    const item = await prisma.customLibraryItem.findUnique({ where: { id } })
    if (!item) return reply.code(404).send({ error: '自定义项不存在' })
    const userId = request.communityUser!.id
    const updated = await prisma.$transaction(async (tx) => {
      const created = await tx.$executeRaw`
        INSERT OR IGNORE INTO "CustomLibraryLike" ("userId", "itemId") VALUES (${userId}, ${item.id})
      `
      if (Number(created) > 0) {
        return tx.customLibraryItem.update({
          where: { id: item.id },
          data: { likeCount: { increment: 1 } },
        })
      }
      return item
    })
    return { liked: true, likeCount: updated.likeCount }
  })

  app.delete('/api/community/custom-library/:id/like', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = parse(z.object({ id: z.string().min(1).max(100) }), request.params)
    const item = await prisma.customLibraryItem.findUnique({ where: { id } })
    if (!item) return reply.code(404).send({ error: '自定义项不存在' })
    const userId = request.communityUser!.id
    const updated = await prisma.$transaction(async (tx) => {
      const removed = await tx.customLibraryLike.deleteMany({ where: { userId, itemId: item.id } })
      if (removed.count > 0) {
        return tx.customLibraryItem.update({
          where: { id: item.id },
          data: { likeCount: { decrement: 1 } },
        })
      }
      return item
    })
    return { liked: false, likeCount: updated.likeCount }
  })
}
