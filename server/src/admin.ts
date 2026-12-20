import type { FastifyInstance } from 'fastify'
import { z, type ZodType } from 'zod'
import { prisma } from './db.js'
import { requireAdmin } from './auth.js'
import { runMaintenance, DEFAULT_EVENT_RETENTION_DAYS } from './maintenance.js'
import { removeUploadedFiles } from './storage.js'

function parse<T>(schema: ZodType<T>, value: unknown): T {
  return schema.parse(value)
}

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
})
const usersQuerySchema = listQuerySchema.extend({ q: z.string().trim().max(100).optional() })
const roleSchema = z.object({ role: z.enum(['admin', 'user']) })
const maintenanceSchema = z.object({
  retentionDays: z.coerce.number().int().min(1).max(3650).optional(),
})

function pageArgs(query: { page: number; pageSize: number }) {
  return { skip: (query.page - 1) * query.pageSize, take: query.pageSize }
}

/** 轻量管理后台 API：仅 role=admin 的社区账号可访问。 */
export function registerAdminRoutes(app: FastifyInstance): void {
  app.get('/api/community/admin/overview', { preHandler: requireAdmin }, async () => {
    const [
      users, admins, sessions, activeSessions, selections, posters, likes,
      stickers, stickerWalls, customLibraryItems, siteEvents, visitors, guests,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { role: 'admin' } }),
      prisma.session.count(),
      prisma.session.count({ where: { expiresAt: { gt: new Date() } } }),
      prisma.selection.count(),
      prisma.poster.count(),
      prisma.like.count(),
      prisma.sticker.count(),
      prisma.stickerWall.count(),
      prisma.customLibraryItem.count(),
      prisma.siteEvent.count(),
      prisma.siteVisitor.count(),
      prisma.$queryRaw<{ count: number | bigint }[]>`SELECT COUNT(DISTINCT visitorId) AS count FROM SiteEvent WHERE eventType = 'visit' AND visitorId IS NOT NULL`,
    ])
    const detailExports = await prisma.$queryRaw<{ posterType: string; count: number | bigint }[]>`
      SELECT posterType, COUNT(*) AS count FROM SiteEvent WHERE eventType = 'export' AND posterType IS NOT NULL GROUP BY posterType
    `
    const aggregatedExports = await prisma.$queryRaw<{ posterType: string; count: number | bigint }[]>`
      SELECT posterType, SUM(count) AS count FROM SiteEventAggregate WHERE eventType = 'export' AND posterType <> '' GROUP BY posterType
    `
    const exportCounts: Record<string, number> = {}
    for (const row of [...detailExports, ...aggregatedExports]) {
      exportCounts[row.posterType] = (exportCounts[row.posterType] ?? 0) + Number(row.count)
    }
    const aggregates = await prisma.siteEventAggregate.aggregate({ _sum: { count: true } }).catch(() => ({ _sum: { count: null as number | null } }))
    return {
      users, admins, sessions, activeSessions, selections, posters, likes,
      stickers, stickerWalls, customLibraryItems, siteEvents,
      visitors: visitors > 0 ? visitors : Number(guests[0]?.count ?? 0),
      aggregatesCount: aggregates._sum.count ?? 0,
      exportCounts: {
        oscar: exportCounts.oscar ?? 0,
        nominations: exportCounts.nominations ?? 0,
        top: exportCounts.top ?? 0,
      },
      eventRetentionDays: DEFAULT_EVENT_RETENTION_DAYS,
    }
  })

  app.get('/api/community/admin/users', { preHandler: requireAdmin }, async (request) => {
    const query = parse(usersQuerySchema, request.query)
    const where = query.q
      ? { OR: [{ username: { contains: query.q } }, { displayName: { contains: query.q } }] }
      : {}
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...pageArgs(query),
        include: { _count: { select: { selections: true, stickers: true, stickerWalls: true, sessions: true } } },
      }),
    ])
    return {
      total, page: query.page, pageSize: query.pageSize,
      items: users.map((user) => ({
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        doubanUid: user.doubanUid,
        role: user.role,
        createdAt: user.createdAt,
        counts: {
          selections: user._count.selections,
          stickers: user._count.stickers,
          stickerWalls: user._count.stickerWalls,
          sessions: user._count.sessions,
        },
      })),
    }
  })

  app.patch('/api/community/admin/users/:id/role', { preHandler: requireAdmin }, async (request, reply) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params)
    const { role } = parse(roleSchema, request.body)
    if (id === request.communityUser!.id) {
      return reply.code(400).send({ error: '不能修改自己的管理员身份' })
    }
    const user = await prisma.user.findUnique({ where: { id } })
    if (!user) return reply.code(404).send({ error: '用户不存在' })
    if (user.role === 'admin' && role === 'user') {
      const adminCount = await prisma.user.count({ where: { role: 'admin' } })
      if (adminCount <= 1) return reply.code(400).send({ error: '至少需要保留一名管理员' })
    }
    const updated = await prisma.user.update({ where: { id }, data: { role } })
    return { id: updated.id, username: updated.username, role: updated.role }
  })

  app.delete('/api/community/admin/users/:id', { preHandler: requireAdmin }, async (request, reply) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params)
    if (id === request.communityUser!.id) {
      return reply.code(400).send({ error: '不能删除当前登录的管理员账号' })
    }
    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        selections: { include: { posters: true } },
        stickers: true,
        stickerWalls: true,
      },
    })
    if (!user) return reply.code(404).send({ error: '用户不存在' })
    if (user.role === 'admin') {
      const adminCount = await prisma.user.count({ where: { role: 'admin' } })
      if (adminCount <= 1) return reply.code(400).send({ error: '至少需要保留一名管理员' })
    }
    const files = [
      ...user.selections.flatMap((selection) => selection.posters.flatMap((poster) => [poster.fileName, poster.thumbName])),
      ...user.stickers.flatMap((sticker) => [sticker.fileName, sticker.thumbName]),
      ...user.stickerWalls.flatMap((wall) => [wall.fileName, wall.thumbName]),
    ]
    await prisma.user.delete({ where: { id } })
    await removeUploadedFiles(files)
    return { ok: true }
  })

  app.get('/api/community/admin/posters', { preHandler: requireAdmin }, async (request) => {
    const query = parse(listQuerySchema, request.query)
    const [total, posters] = await Promise.all([
      prisma.poster.count(),
      prisma.poster.findMany({
        orderBy: { uploadedAt: 'desc' },
        ...pageArgs(query),
        include: { selection: { include: { owner: true } } },
      }),
    ])
    return {
      total, page: query.page, pageSize: query.pageSize,
      items: posters.map((poster) => ({
        pictureId: poster.pictureId,
        posterType: poster.posterType,
        imageUrl: `/api/community/media/${poster.fileName}`,
        thumbnailUrl: `/api/community/media/${poster.thumbName}`,
        width: poster.width,
        height: poster.height,
        likeCount: poster.likeCount,
        uploadedAt: poster.uploadedAt,
        ownerName: poster.selection.ownerName,
        ownerUsername: poster.selection.owner.username,
        selectionId: poster.selection.selectionId,
        mode: poster.selection.mode,
        topCategoryName: poster.selection.topCategoryName,
        scopeType: poster.selection.scopeType,
        scopeYear: poster.selection.scopeYear,
      })),
    }
  })

  app.delete('/api/community/admin/posters/:pictureId', { preHandler: requireAdmin }, async (request, reply) => {
    const { pictureId } = parse(z.object({ pictureId: z.string().regex(/^[0-9a-f]{32}$/) }), request.params)
    const poster = await prisma.poster.findUnique({ where: { pictureId }, include: { selection: { include: { _count: { select: { posters: true } } } } } })
    if (!poster) return reply.code(404).send({ error: '海报不存在' })
    if (poster.selection._count.posters <= 1) {
      await prisma.selection.delete({ where: { id: poster.selectionId } })
    } else {
      await prisma.poster.delete({ where: { id: poster.id } })
    }
    await removeUploadedFiles([poster.fileName, poster.thumbName])
    return { ok: true }
  })

  app.get('/api/community/admin/stickers', { preHandler: requireAdmin }, async (request) => {
    const query = parse(listQuerySchema, request.query)
    const [total, stickers] = await Promise.all([
      prisma.sticker.count(),
      prisma.sticker.findMany({
        orderBy: { createdAt: 'desc' },
        ...pageArgs(query),
        include: { owner: true, tags: { include: { tag: true } } },
      }),
    ])
    return {
      total, page: query.page, pageSize: query.pageSize,
      items: stickers.map((sticker) => ({
        pictureId: sticker.pictureId,
        imageUrl: `/api/community/media/${sticker.fileName}`,
        thumbnailUrl: `/api/community/media/${sticker.thumbName}`,
        movieTitle: sticker.movieTitle,
        tags: sticker.tags.map((link) => link.tag.name),
        likeCount: sticker.likeCount,
        useCount: sticker.useCount,
        createdAt: sticker.createdAt,
        ownerName: sticker.owner.displayName,
        ownerUsername: sticker.owner.username,
      })),
    }
  })

  app.delete('/api/community/admin/stickers/:pictureId', { preHandler: requireAdmin }, async (request, reply) => {
    const { pictureId } = parse(z.object({ pictureId: z.string().regex(/^[0-9a-f]{32}$/) }), request.params)
    const sticker = await prisma.sticker.findUnique({ where: { pictureId } })
    if (!sticker) return reply.code(404).send({ error: '贴纸不存在' })
    await prisma.sticker.delete({ where: { id: sticker.id } })
    await removeUploadedFiles([sticker.fileName, sticker.thumbName])
    return { ok: true }
  })

  app.get('/api/community/admin/walls', { preHandler: requireAdmin }, async (request) => {
    const query = parse(listQuerySchema, request.query)
    const [total, walls] = await Promise.all([
      prisma.stickerWall.count(),
      prisma.stickerWall.findMany({
        orderBy: { createdAt: 'desc' },
        ...pageArgs(query),
        include: { owner: true },
      }),
    ])
    return {
      total, page: query.page, pageSize: query.pageSize,
      items: walls.map((wall) => ({
        pictureId: wall.pictureId,
        imageUrl: `/api/community/media/${wall.fileName}`,
        thumbnailUrl: `/api/community/media/${wall.thumbName}`,
        stickerCount: wall.stickerCount,
        likeCount: wall.likeCount,
        createdAt: wall.createdAt,
        ownerName: wall.owner.displayName,
        ownerUsername: wall.owner.username,
      })),
    }
  })

  app.delete('/api/community/admin/walls/:pictureId', { preHandler: requireAdmin }, async (request, reply) => {
    const { pictureId } = parse(z.object({ pictureId: z.string().regex(/^[0-9a-f]{32}$/) }), request.params)
    const wall = await prisma.stickerWall.findUnique({ where: { pictureId } })
    if (!wall) return reply.code(404).send({ error: '贴纸画不存在' })
    await prisma.stickerWall.delete({ where: { id: wall.id } })
    await removeUploadedFiles([wall.fileName, wall.thumbName])
    return { ok: true }
  })

  app.post('/api/community/admin/maintenance', { preHandler: requireAdmin }, async (request) => {
    const body = parse(maintenanceSchema.optional(), request.body ?? {}) ?? {}
    return runMaintenance({ retentionDays: body.retentionDays })
  })
}
