import { mkdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import sharp from 'sharp'
import { z, type ZodType } from 'zod'
import { Prisma } from '@prisma/client'
import { config } from './config.js'
import { prisma } from './db.js'
import { currentUser, requireAuth } from './auth.js'
import {
  STICKER_LIMITS,
  normalizeTagName,
  pictureIdSchema,
  stickerMetaSchema,
  stickerPatchSchema,
  stickerQuerySchema,
  stickerUsageSchema,
  wallMetaSchema,
  wallQuerySchema,
} from '../../app/src/shared/sticker.js'

function parse<T>(schema: ZodType<T>, value: unknown): T {
  return schema.parse(value)
}

async function removeFiles(...names: string[]): Promise<void> {
  await Promise.all(names.map((name) => unlink(path.join(config.uploadDir, name)).catch(() => undefined)))
}

function mediaUrl(name: string): string {
  return `/api/community/media/${name}`
}

const stickerInclude = {
  tags: { include: { tag: true } },
  owner: true,
} satisfies Prisma.StickerInclude

const wallInclude = { owner: true } satisfies Prisma.StickerWallInclude

type StickerRow = Prisma.StickerGetPayload<{ include: typeof stickerInclude }>
type WallRow = Prisma.StickerWallGetPayload<{ include: typeof wallInclude }>

function publicSticker(row: StickerRow, likedByMe = false) {
  return {
    pictureId: row.pictureId,
    imageUrl: mediaUrl(row.fileName),
    thumbnailUrl: mediaUrl(row.thumbName),
    width: row.width,
    height: row.height,
    likeCount: row.likeCount,
    useCount: row.useCount,
    likedByMe,
    createdAt: row.createdAt.toISOString(),
    movieId: row.movieId,
    movieTitle: row.movieTitle,
    tags: row.tags.map((link) => link.tag.name).sort((a, b) => a.localeCompare(b, 'zh-CN')),
    ownerName: row.owner.displayName,
  }
}

function publicWall(row: WallRow, likedByMe = false) {
  return {
    pictureId: row.pictureId,
    imageUrl: mediaUrl(row.fileName),
    thumbnailUrl: mediaUrl(row.thumbName),
    width: row.width,
    height: row.height,
    stickerCount: row.stickerCount,
    likeCount: row.likeCount,
    likedByMe,
    createdAt: row.createdAt.toISOString(),
    ownerName: row.owner.displayName,
  }
}

function readField(file: { fields: Record<string, unknown> }, name: string): string {
  const value = file.fields[name]
  return value && typeof value === 'object' && 'value' in value ? String(value.value) : ''
}

function parseTagsField(raw: string): unknown[] {
  if (!raw.trim()) return []
  const parsed: unknown = JSON.parse(raw)
  if (!Array.isArray(parsed)) throw new SyntaxError('tags 必须是数组')
  return parsed
}

async function uploadSticker(request: FastifyRequest, reply: FastifyReply) {
  const user = request.communityUser!
  const file = await request.file()
  if (!file) return reply.code(400).send({ error: '缺少 PNG 文件' })
  let meta: { pictureId: string; movieId?: string | null; movieTitle?: string | null; tags?: string[] }
  let buffer: Buffer
  try {
    meta = parse(stickerMetaSchema, {
      pictureId: readField(file, 'pictureId'),
      movieId: readField(file, 'movieId') || null,
      movieTitle: readField(file, 'movieTitle') || null,
      tags: parseTagsField(readField(file, 'tags')),
    })
    buffer = await file.toBuffer()
  } catch (error) {
    if (error instanceof SyntaxError) return reply.code(400).send({ error: 'tag 列表格式错误' })
    throw error
  }
  if (buffer.length > STICKER_LIMITS.maxFileBytes) {
    return reply.code(413).send({ error: `贴纸不能超过 ${STICKER_LIMITS.maxFileBytes / 1024 / 1024} MB` })
  }

  const duplicate = await prisma.sticker.findUnique({ where: { pictureId: meta.pictureId }, include: stickerInclude })
  if (duplicate) {
    if (duplicate.ownerId !== user.id) return reply.code(409).send({ error: '图片标识已存在，请重新导出' })
    return reply.send({ sticker: publicSticker(duplicate), idempotent: true })
  }

  let metadata: sharp.Metadata
  try {
    metadata = await sharp(buffer, { limitInputPixels: 40_000_000 }).metadata()
  } catch {
    return reply.code(400).send({ error: '无法解析上传的图片' })
  }
  if (metadata.format !== 'png' || !metadata.width || !metadata.height) {
    return reply.code(400).send({ error: '上传文件不是有效 PNG 图片' })
  }
  if (!metadata.hasAlpha) return reply.code(400).send({ error: '贴纸 PNG 需要保留透明通道' })
  const longEdge = Math.max(metadata.width, metadata.height)
  const shortEdge = Math.min(metadata.width, metadata.height)
  if (longEdge > STICKER_LIMITS.maxStickerEdge) {
    return reply.code(400).send({ error: `贴纸长边不能超过 ${STICKER_LIMITS.maxStickerEdge} 像素` })
  }
  if (shortEdge < STICKER_LIMITS.minStickerEdge) {
    return reply.code(400).send({ error: `贴纸短边不能小于 ${STICKER_LIMITS.minStickerEdge} 像素` })
  }

  const fileName = `sticker-${meta.pictureId}.png`
  const thumbName = `sticker-${meta.pictureId}-thumb.webp`
  await mkdir(config.uploadDir, { recursive: true })
  await sharp(buffer, { limitInputPixels: 40_000_000 })
    .resize({ width: 512, withoutEnlargement: true })
    .webp({ quality: 82, alphaQuality: 90 })
    .toFile(path.join(config.uploadDir, thumbName))
  await sharp(buffer, { limitInputPixels: 40_000_000 }).png().toFile(path.join(config.uploadDir, fileName))

  const tags = meta.tags ?? []
  try {
    const sticker = await prisma.sticker.create({
      data: {
        pictureId: meta.pictureId,
        ownerId: user.id,
        fileName,
        thumbName,
        width: metadata.width,
        height: metadata.height,
        sizeBytes: buffer.length,
        movieId: meta.movieId ?? null,
        movieTitle: meta.movieTitle ?? null,
        tags: {
          create: tags.map((name) => ({
            tag: { connectOrCreate: { where: { name }, create: { name } } },
          })),
        },
      },
      include: stickerInclude,
    })
    return reply.code(201).send({ sticker: publicSticker(sticker) })
  } catch (error) {
    await removeFiles(fileName, thumbName)
    throw error
  }
}

async function uploadWall(request: FastifyRequest, reply: FastifyReply) {
  const user = request.communityUser!
  const file = await request.file()
  if (!file) return reply.code(400).send({ error: '缺少 JPEG 文件' })
  let meta: { pictureId: string; stickerCount?: number }
  let buffer: Buffer
  try {
    meta = parse(wallMetaSchema, {
      pictureId: readField(file, 'pictureId'),
      stickerCount: readField(file, 'stickerCount') || undefined,
    })
    buffer = await file.toBuffer()
  } catch (error) {
    if (error instanceof SyntaxError) return reply.code(400).send({ error: '贴纸画参数格式错误' })
    throw error
  }
  if (buffer.length > STICKER_LIMITS.maxWallBytes) {
    return reply.code(413).send({ error: `贴纸画不能超过 ${STICKER_LIMITS.maxWallBytes / 1024 / 1024} MB` })
  }

  const duplicate = await prisma.stickerWall.findUnique({ where: { pictureId: meta.pictureId }, include: wallInclude })
  if (duplicate) {
    if (duplicate.ownerId !== user.id) return reply.code(409).send({ error: '图片标识已存在，请重新导出' })
    return reply.send({ wall: publicWall(duplicate), idempotent: true })
  }

  let metadata: sharp.Metadata
  try {
    metadata = await sharp(buffer, { limitInputPixels: 80_000_000 }).metadata()
  } catch {
    return reply.code(400).send({ error: '无法解析上传的图片' })
  }
  if (metadata.format !== 'jpeg' || !metadata.width || !metadata.height) {
    return reply.code(400).send({ error: '上传文件不是有效 JPEG 图片' })
  }
  const longEdge = Math.max(metadata.width, metadata.height)
  if (longEdge > STICKER_LIMITS.maxWallEdge) {
    return reply.code(400).send({ error: `贴纸画长边不能超过 ${STICKER_LIMITS.maxWallEdge} 像素` })
  }

  const fileName = `wall-${meta.pictureId}.jpg`
  const thumbName = `wall-${meta.pictureId}-thumb.jpg`
  await mkdir(config.uploadDir, { recursive: true })
  await sharp(buffer, { limitInputPixels: 80_000_000 })
    .resize({ width: 640, withoutEnlargement: true })
    .jpeg({ quality: 82 })
    .toFile(path.join(config.uploadDir, thumbName))
  await sharp(buffer, { limitInputPixels: 80_000_000 }).toFile(path.join(config.uploadDir, fileName))

  try {
    const wall = await prisma.stickerWall.create({
      data: {
        pictureId: meta.pictureId,
        ownerId: user.id,
        fileName,
        thumbName,
        width: metadata.width,
        height: metadata.height,
        sizeBytes: buffer.length,
        stickerCount: meta.stickerCount ?? 0,
      },
      include: wallInclude,
    })
    return reply.code(201).send({ wall: publicWall(wall) })
  } catch (error) {
    await removeFiles(fileName, thumbName)
    throw error
  }
}

export async function registerStickerRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/api/community/stickers',
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: config.isTest ? 10_000 : 20, timeWindow: '1 minute' } },
    },
    uploadSticker,
  )

  app.get('/api/community/stickers', async (request) => {
    const query = parse(stickerQuerySchema, request.query)
    const user = query.mine ? await currentUser(request) : null
    if (query.mine && !user) {
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize, requiresAuth: true }
    }
    const tag = query.tag ? normalizeTagName(query.tag) : null
    const where: Prisma.StickerWhereInput = {
      ...(tag ? { tags: { some: { tag: { name: tag } } } } : {}),
      ...(query.movieId ? { movieId: query.movieId } : {}),
      ...(query.movieTitle ? { movieTitle: { contains: query.movieTitle } } : {}),
      ...(query.mine ? { ownerId: user!.id } : {}),
      ...(query.owner
        ? {
            owner: {
              is: {
                OR: [{ doubanUid: query.owner }, { displayName: { contains: query.owner } }],
              },
            },
          }
        : {}),
    }
    const orderBy: Prisma.StickerOrderByWithRelationInput[] = query.sort === 'likes'
      ? [{ likeCount: 'desc' }, { createdAt: 'desc' }]
      : query.sort === 'uses'
        ? [{ useCount: 'desc' }, { createdAt: 'desc' }]
        : [{ createdAt: 'desc' }]
    const [total, stickers] = await Promise.all([
      prisma.sticker.count({ where }),
      prisma.sticker.findMany({
        where,
        orderBy,
        include: stickerInclude,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ])
    const viewer = user ?? (await currentUser(request))
    const liked = viewer
      ? await prisma.stickerLike.findMany({
          where: { userId: viewer.id, stickerId: { in: stickers.map((sticker) => sticker.id) } },
          select: { stickerId: true },
        })
      : []
    const likedIds = new Set(liked.map((item) => item.stickerId))
    return {
      items: stickers.map((sticker) => publicSticker(sticker, likedIds.has(sticker.id))),
      total,
      page: query.page,
      pageSize: query.pageSize,
      requiresAuth: false,
    }
  })

  // 导出贴纸墙时由前端上报画布中引用的贴纸，累计使用量；匿名可用但有限流。
  app.post('/api/community/stickers/usage', {
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const body = parse(stickerUsageSchema, request.body)
    const pictureIds = [...new Set(body.pictureIds)]
    const result = await prisma.sticker.updateMany({
      where: { pictureId: { in: pictureIds } },
      data: { useCount: { increment: 1 } },
    })
    return reply.send({ updated: result.count })
  })

  app.get('/api/community/stickers/:pictureId', async (request, reply) => {
    const { pictureId } = parse(z.object({ pictureId: pictureIdSchema }), request.params)
    const sticker = await prisma.sticker.findUnique({ where: { pictureId }, include: stickerInclude })
    if (!sticker) return reply.code(404).send({ error: '贴纸不存在' })
    const user = await currentUser(request)
    const liked = user
      ? await prisma.stickerLike.findUnique({
          where: { userId_stickerId: { userId: user.id, stickerId: sticker.id } },
        })
      : null
    return { sticker: publicSticker(sticker, Boolean(liked)) }
  })

  app.post(
    '/api/community/stickers/:pictureId/like',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { pictureId } = parse(z.object({ pictureId: pictureIdSchema }), request.params)
      const sticker = await prisma.sticker.findUnique({ where: { pictureId } })
      if (!sticker) return reply.code(404).send({ error: '贴纸不存在' })
      await prisma.$transaction(async (tx) => {
        const created = await tx.$executeRaw`
          INSERT OR IGNORE INTO "StickerLike" ("userId", "stickerId")
          VALUES (${request.communityUser!.id}, ${sticker.id})
        `
        if (created > 0) {
          await tx.sticker.update({ where: { id: sticker.id }, data: { likeCount: { increment: 1 } } })
        }
      })
      const updated = await prisma.sticker.findUnique({ where: { id: sticker.id } })
      return { liked: true, likeCount: updated!.likeCount }
    },
  )

  app.delete(
    '/api/community/stickers/:pictureId/like',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { pictureId } = parse(z.object({ pictureId: pictureIdSchema }), request.params)
      const sticker = await prisma.sticker.findUnique({ where: { pictureId } })
      if (!sticker) return reply.code(404).send({ error: '贴纸不存在' })
      await prisma.$transaction(async (tx) => {
        const deleted = await tx.stickerLike.deleteMany({
          where: { userId: request.communityUser!.id, stickerId: sticker.id },
        })
        if (deleted.count > 0) {
          await tx.sticker.update({ where: { id: sticker.id }, data: { likeCount: { decrement: 1 } } })
        }
      })
      const updated = await prisma.sticker.findUnique({ where: { id: sticker.id } })
      return { liked: false, likeCount: updated!.likeCount }
    },
  )

  app.patch(
    '/api/community/stickers/:pictureId',
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: config.isTest ? 10_000 : 30, timeWindow: '1 hour' } },
    },
    async (request, reply) => {
      const { pictureId } = parse(z.object({ pictureId: pictureIdSchema }), request.params)
      const body = parse(stickerPatchSchema, request.body ?? {})
      const sticker = await prisma.sticker.findUnique({ where: { pictureId }, include: stickerInclude })
      if (!sticker) return reply.code(404).send({ error: '贴纸不存在' })

      const existingTags = sticker.tags.map((link) => link.tag.name)
      const additions = (body.addTags ?? []).filter(
        (name) => !existingTags.some((existing) => existing.toLowerCase() === name.toLowerCase()),
      )
      if (existingTags.length + additions.length > STICKER_LIMITS.maxTags) {
        return reply.code(400).send({ error: `每个贴纸最多关联 ${STICKER_LIMITS.maxTags} 个 tag` })
      }

      const contributions: { field: string; oldValue: string | null; newValue: string | null }[] = []
      if (body.movieId !== undefined && (body.movieId ?? null) !== sticker.movieId) {
        contributions.push({ field: 'movieId', oldValue: sticker.movieId, newValue: body.movieId ?? null })
      }
      if (body.movieTitle !== undefined && (body.movieTitle ?? null) !== sticker.movieTitle) {
        contributions.push({
          field: 'movieTitle',
          oldValue: sticker.movieTitle,
          newValue: body.movieTitle ?? null,
        })
      }
      for (const name of additions) {
        contributions.push({ field: 'tag', oldValue: null, newValue: name })
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (body.movieId !== undefined || body.movieTitle !== undefined) {
          await tx.sticker.update({
            where: { id: sticker.id },
            data: {
              ...(body.movieId !== undefined ? { movieId: body.movieId ?? null } : {}),
              ...(body.movieTitle !== undefined ? { movieTitle: body.movieTitle ?? null } : {}),
            },
          })
        }
        for (const name of additions) {
          const tag = await tx.tag.upsert({ where: { name }, create: { name }, update: {} })
          await tx.stickerTagLink.upsert({
            where: { stickerId_tagId: { stickerId: sticker.id, tagId: tag.id } },
            create: { stickerId: sticker.id, tagId: tag.id },
            update: {},
          })
        }
        if (contributions.length) {
          await tx.stickerContribution.createMany({
            data: contributions.map((item) => ({
              ...item,
              stickerId: sticker.id,
              userId: request.communityUser!.id,
            })),
          })
        }
        return tx.sticker.findUniqueOrThrow({ where: { id: sticker.id }, include: stickerInclude })
      })

      return { sticker: publicSticker(updated) }
    },
  )

  app.delete(
    '/api/community/stickers/:pictureId',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { pictureId } = parse(z.object({ pictureId: pictureIdSchema }), request.params)
      const sticker = await prisma.sticker.findUnique({ where: { pictureId } })
      if (!sticker) return reply.code(404).send({ error: '贴纸不存在' })
      if (sticker.ownerId !== request.communityUser!.id) {
        return reply.code(403).send({ error: '只能删除自己的贴纸' })
      }
      await prisma.sticker.delete({ where: { id: sticker.id } })
      await removeFiles(sticker.fileName, sticker.thumbName)
      return reply.code(204).send()
    },
  )

  app.post(
    '/api/community/sticker-walls',
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: config.isTest ? 10_000 : 20, timeWindow: '1 minute' } },
    },
    uploadWall,
  )

  app.get('/api/community/sticker-walls', async (request) => {
    const query = parse(wallQuerySchema, request.query)
    const user = query.mine ? await currentUser(request) : null
    if (query.mine && !user) {
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize, requiresAuth: true }
    }
    const where: Prisma.StickerWallWhereInput = {
      ...(query.mine ? { ownerId: user!.id } : {}),
      ...(query.owner
        ? {
            owner: {
              is: {
                OR: [{ doubanUid: query.owner }, { displayName: { contains: query.owner } }],
              },
            },
          }
        : {}),
    }
    const orderBy: Prisma.StickerWallOrderByWithRelationInput[] = query.sort === 'likes'
      ? [{ likeCount: 'desc' }, { createdAt: 'desc' }]
      : [{ createdAt: 'desc' }]
    const [total, walls] = await Promise.all([
      prisma.stickerWall.count({ where }),
      prisma.stickerWall.findMany({
        where,
        orderBy,
        include: wallInclude,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ])
    const viewer = user ?? (await currentUser(request))
    const liked = viewer
      ? await prisma.stickerWallLike.findMany({
          where: { userId: viewer.id, wallId: { in: walls.map((wall) => wall.id) } },
          select: { wallId: true },
        })
      : []
    const likedIds = new Set(liked.map((item) => item.wallId))
    return {
      items: walls.map((wall) => publicWall(wall, likedIds.has(wall.id))),
      total,
      page: query.page,
      pageSize: query.pageSize,
      requiresAuth: false,
    }
  })

  app.post(
    '/api/community/sticker-walls/:pictureId/like',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { pictureId } = parse(z.object({ pictureId: pictureIdSchema }), request.params)
      const wall = await prisma.stickerWall.findUnique({ where: { pictureId } })
      if (!wall) return reply.code(404).send({ error: '贴纸画不存在' })
      await prisma.$transaction(async (tx) => {
        const created = await tx.$executeRaw`
          INSERT OR IGNORE INTO "StickerWallLike" ("userId", "wallId")
          VALUES (${request.communityUser!.id}, ${wall.id})
        `
        if (created > 0) {
          await tx.stickerWall.update({ where: { id: wall.id }, data: { likeCount: { increment: 1 } } })
        }
      })
      const updated = await prisma.stickerWall.findUnique({ where: { id: wall.id } })
      return { liked: true, likeCount: updated!.likeCount }
    },
  )

  app.delete(
    '/api/community/sticker-walls/:pictureId/like',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { pictureId } = parse(z.object({ pictureId: pictureIdSchema }), request.params)
      const wall = await prisma.stickerWall.findUnique({ where: { pictureId } })
      if (!wall) return reply.code(404).send({ error: '贴纸画不存在' })
      await prisma.$transaction(async (tx) => {
        const deleted = await tx.stickerWallLike.deleteMany({
          where: { userId: request.communityUser!.id, wallId: wall.id },
        })
        if (deleted.count > 0) {
          await tx.stickerWall.update({ where: { id: wall.id }, data: { likeCount: { decrement: 1 } } })
        }
      })
      const updated = await prisma.stickerWall.findUnique({ where: { id: wall.id } })
      return { liked: false, likeCount: updated!.likeCount }
    },
  )

  app.delete(
    '/api/community/sticker-walls/:pictureId',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { pictureId } = parse(z.object({ pictureId: pictureIdSchema }), request.params)
      const wall = await prisma.stickerWall.findUnique({ where: { pictureId } })
      if (!wall) return reply.code(404).send({ error: '贴纸画不存在' })
      if (wall.ownerId !== request.communityUser!.id) {
        return reply.code(403).send({ error: '只能删除自己的贴纸画' })
      }
      await prisma.stickerWall.delete({ where: { id: wall.id } })
      await removeFiles(wall.fileName, wall.thumbName)
      return reply.code(204).send()
    },
  )
}
