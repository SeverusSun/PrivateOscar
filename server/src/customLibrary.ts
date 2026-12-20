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
    description: row.description,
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
    const entries: { kind: 'award' | 'topCategory'; name: string; key: string; description: string }[] = []
    const seen = new Map<string, (typeof entries)[number]>()
    const push = (kind: 'award' | 'topCategory', raw: string, rawDescription?: string) => {
      const name = normalizeCustomName(raw).slice(0, CUSTOM_LIBRARY_LIMITS.maxNameLength)
      if (!name) return
      const key = customNameKey(name)
      const description = (rawDescription ?? '').trim().slice(0, CUSTOM_LIBRARY_LIMITS.maxDescriptionLength)
      const dedupeKey = `${kind}:${key}`
      const previous = seen.get(dedupeKey)
      if (previous) {
        // 同一批里重复出现时只计一次，但若先前没有说明而本次带了说明则补上
        if (!previous.description && description) previous.description = description
        return
      }
      const entry = { kind, name, key, description }
      seen.set(dedupeKey, entry)
      entries.push(entry)
    }
    for (const award of body.awards ?? []) {
      if (typeof award === 'string') push('award', award)
      else push('award', award.name, award.description)
    }
    if (body.topCategory) push('topCategory', body.topCategory)
    if (entries.length === 0) return reply.code(400).send({ error: '没有可记录的自定义项' })
    await prisma.$transaction(async (tx) => {
      for (const entry of entries) {
        await tx.customLibraryItem.upsert({
          where: { kind_nameKey: { kind: entry.kind, nameKey: entry.key } },
          create: {
            kind: entry.kind,
            name: entry.name,
            nameKey: entry.key,
            description: entry.description || null,
            useCount: 1,
          },
          update: {
            useCount: { increment: 1 },
            // 本次带了说明则同步为最新说明；未带说明（例如旧客户端或未填写）时保留自定义库里已有的说明
            ...(entry.description ? { description: entry.description } : {}),
          },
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
