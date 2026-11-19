import { access } from 'node:fs/promises'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import sharp from 'sharp'
import type { FastifyInstance } from 'fastify'
import { buildApp } from './app.js'
import { prisma } from './db.js'
import { config } from './config.js'
import { createUuid32 } from '../../app/src/shared/selection.js'

let app: FastifyInstance
let png: Buffer
let pngNoAlpha: Buffer
let jpeg: Buffer
let sequence = 0

beforeAll(async () => {
  app = await buildApp()
  png = await sharp({
    create: { width: 160, height: 120, channels: 4, background: { r: 220, g: 40, b: 40, alpha: 0.6 } },
  }).png().toBuffer()
  pngNoAlpha = await sharp({
    create: { width: 80, height: 80, channels: 3, background: '#1b4332' },
  }).png().toBuffer()
  jpeg = await sharp({
    create: { width: 96, height: 64, channels: 3, background: '#1b4332' },
  }).jpeg().toBuffer()
})

beforeEach(async () => {
  await prisma.stickerWallLike.deleteMany()
  await prisma.stickerWall.deleteMany()
  await prisma.stickerContribution.deleteMany()
  await prisma.stickerLike.deleteMany()
  await prisma.stickerTagLink.deleteMany()
  await prisma.sticker.deleteMany()
  await prisma.tag.deleteMany()
  await prisma.siteEvent.deleteMany()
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

async function register(doubanUid = '232857659'): Promise<string> {
  sequence += 1
  const response = await app.inject({
    method: 'POST',
    url: '/api/community/auth/register',
    payload: { username: `sticker_user_${sequence}`, password: 'password123', displayName: `用户 ${sequence}`, doubanUid },
  })
  expect(response.statusCode).toBe(201)
  const cookie = response.headers['set-cookie']
  return (Array.isArray(cookie) ? cookie[0] : cookie)!.split(';')[0]
}

function multipart(fields: Record<string, string>, file: { buffer: Buffer; name: string; type: string }) {
  const boundary = `----sticker${Date.now()}${Math.random().toString(16).slice(2)}`
  const parts: Buffer[] = Object.entries(fields).map(([key, value]) =>
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`),
  )
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`,
    ),
  )
  parts.push(file.buffer)
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`))
  return {
    payload: Buffer.concat(parts),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  }
}

async function uploadSticker(
  cookie: string,
  overrides: Record<string, string> = {},
  file = { buffer: png, name: 'sticker.png', type: 'image/png' },
) {
  const fields: Record<string, string> = {
    pictureId: createUuid32(),
    movieId: '1292052',
    movieTitle: '红辣椒',
    tags: JSON.stringify(['今敏', '动画', '今敏']),
    ...overrides,
  }
  const { payload, headers } = multipart(fields, file)
  return app.inject({
    method: 'POST',
    url: '/api/community/stickers',
    payload,
    headers: { ...headers, cookie },
  })
}

async function uploadWall(cookie: string, overrides: Record<string, string> = {}, file = jpeg) {
  const fields: Record<string, string> = {
    pictureId: createUuid32(),
    stickerCount: '5',
    ...overrides,
  }
  const { payload, headers } = multipart(fields, { buffer: file, name: 'wall.jpg', type: 'image/jpeg' })
  return app.inject({
    method: 'POST',
    url: '/api/community/sticker-walls',
    payload,
    headers: { ...headers, cookie },
  })
}

describe('贴纸', () => {
  it('上传 PNG 贴纸并保留透明缩略图', async () => {
    const cookie = await register()
    const pictureId = createUuid32()
    const response = await uploadSticker(cookie, { pictureId })
    expect(response.statusCode).toBe(201)
    const { sticker } = response.json()
    expect(sticker.width).toBe(160)
    expect(sticker.height).toBe(120)
    expect(sticker.imageUrl).toBe(`/api/community/media/sticker-${pictureId}.png`)
    expect(sticker.thumbnailUrl).toBe(`/api/community/media/sticker-${pictureId}-thumb.webp`)
    expect(sticker.tags.slice().sort()).toEqual(['今敏', '动画'].sort())
    expect(sticker.movieTitle).toBe('红辣椒')

    const thumb = await sharp(path.join(config.uploadDir, `sticker-${pictureId}-thumb.webp`)).metadata()
    expect(thumb.hasAlpha).toBe(true)
    expect(thumb.width).toBe(160)
    expect(thumb.format).toBe('webp')
  })

  it('同一图片标识重复上传是幂等的', async () => {
    const cookie = await register()
    const pictureId = createUuid32()
    expect((await uploadSticker(cookie, { pictureId })).statusCode).toBe(201)
    const second = await uploadSticker(cookie, { pictureId })
    expect(second.statusCode).toBe(200)
    expect(second.json().idempotent).toBe(true)
    expect(await prisma.sticker.count()).toBe(1)
  })

  it('拒绝 JPEG、无透明通道和超量 tag', async () => {
    const cookie = await register()
    const asJpeg = await uploadSticker(cookie, {}, { buffer: jpeg, name: 'sticker.png', type: 'image/png' })
    expect(asJpeg.statusCode).toBe(400)
    expect(asJpeg.json().error).toContain('PNG')

    const noAlpha = await uploadSticker(cookie, {}, { buffer: pngNoAlpha, name: 'sticker.png', type: 'image/png' })
    expect(noAlpha.statusCode).toBe(400)
    expect(noAlpha.json().error).toContain('透明')

    const tooManyTags = await uploadSticker(cookie, {
      tags: JSON.stringify(Array.from({ length: 9 }, (_, index) => `tag${index}`)),
    })
    expect(tooManyTags.statusCode).toBe(400)
  })

  it('点赞幂等、可取消并出现在列表状态中', async () => {
    const owner = await register()
    const other = await register('1000001')
    const pictureId = createUuid32()
    expect((await uploadSticker(owner, { pictureId })).statusCode).toBe(201)

    const like = await app.inject({
      method: 'POST',
      url: `/api/community/stickers/${pictureId}/like`,
      headers: { cookie: other },
    })
    expect(like.json()).toEqual({ liked: true, likeCount: 1 })
    const again = await app.inject({
      method: 'POST',
      url: `/api/community/stickers/${pictureId}/like`,
      headers: { cookie: other },
    })
    expect(again.json().likeCount).toBe(1)
    expect(await prisma.stickerLike.count()).toBe(1)

    const list = await app.inject({ method: 'GET', url: '/api/community/stickers', headers: { cookie: other } })
    expect(list.json().items[0].likedByMe).toBe(true)
    const ownerList = await app.inject({ method: 'GET', url: '/api/community/stickers', headers: { cookie: owner } })
    expect(ownerList.json().items[0].likedByMe).toBe(false)

    const unlike = await app.inject({
      method: 'DELETE',
      url: `/api/community/stickers/${pictureId}/like`,
      headers: { cookie: other },
    })
    expect(unlike.json()).toEqual({ liked: false, likeCount: 0 })
    const unlikeAgain = await app.inject({
      method: 'DELETE',
      url: `/api/community/stickers/${pictureId}/like`,
      headers: { cookie: other },
    })
    expect(unlikeAgain.json().likeCount).toBe(0)
  })

  it('按电影、tag 与点赞排序检索', async () => {
    const cookie = await register()
    const first = await uploadSticker(cookie, { movieId: '1292052', movieTitle: '红辣椒', tags: JSON.stringify(['今敏']) })
    await uploadSticker(cookie, { movieId: '1291546', movieTitle: '霸王别姬', tags: JSON.stringify(['张国荣', '陈凯歌']) })

    const byTag = await app.inject({ method: 'GET', url: '/api/community/stickers?tag=今敏' })
    expect(byTag.json().total).toBe(1)
    const byTitle = await app.inject({ method: 'GET', url: '/api/community/stickers?movieTitle=霸王' })
    expect(byTitle.json().total).toBe(1)
    const byMovieId = await app.inject({ method: 'GET', url: '/api/community/stickers?movieId=1292052' })
    expect(byMovieId.json().total).toBe(1)
    const missing = await app.inject({ method: 'GET', url: '/api/community/stickers?tag=不存在的标签' })
    expect(missing.json().total).toBe(0)

    const pictureId = first.json().sticker.pictureId
    await app.inject({
      method: 'POST',
      url: `/api/community/stickers/${pictureId}/like`,
      headers: { cookie },
    })
    const sorted = await app.inject({ method: 'GET', url: '/api/community/stickers?sort=likes' })
    expect(sorted.json().items[0].pictureId).toBe(pictureId)
  })

  it('登录用户可补充关联并记录贡献，重复值不记录', async () => {
    const owner = await register()
    const contributor = await register('1000002')
    const pictureId = createUuid32()
    await uploadSticker(owner, { pictureId })

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/community/stickers/${pictureId}`,
      headers: { cookie: contributor, 'content-type': 'application/json' },
      payload: { movieId: '1291546', movieTitle: '霸王别姬', addTags: ['张国荣', '今敏'] },
    })
    expect(patch.statusCode).toBe(200)
    const sticker = patch.json().sticker
    expect(sticker.movieId).toBe('1291546')
    expect(sticker.movieTitle).toBe('霸王别姬')
    expect(sticker.tags).toContain('张国荣')
    expect(sticker.tags).toContain('今敏')
    expect(await prisma.stickerContribution.count()).toBe(3)

    const repeat = await app.inject({
      method: 'PATCH',
      url: `/api/community/stickers/${pictureId}`,
      headers: { cookie: contributor, 'content-type': 'application/json' },
      payload: { movieId: '1291546', movieTitle: '霸王别姬', addTags: ['张国荣'] },
    })
    expect(repeat.statusCode).toBe(200)
    expect(await prisma.stickerContribution.count()).toBe(3)

    const overflow = await app.inject({
      method: 'PATCH',
      url: `/api/community/stickers/${pictureId}`,
      headers: { cookie: contributor, 'content-type': 'application/json' },
      payload: { addTags: Array.from({ length: 8 }, (_, index) => `额外${index}`) },
    })
    expect(overflow.statusCode).toBe(400)
  })

  it('只有作者能删除贴纸，删除后文件移除', async () => {
    const owner = await register()
    const other = await register('1000003')
    const pictureId = createUuid32()
    await uploadSticker(owner, { pictureId })

    const denied = await app.inject({
      method: 'DELETE',
      url: `/api/community/stickers/${pictureId}`,
      headers: { cookie: other },
    })
    expect(denied.statusCode).toBe(403)

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/community/stickers/${pictureId}`,
      headers: { cookie: owner },
    })
    expect(removed.statusCode).toBe(204)
    const detail = await app.inject({ method: 'GET', url: `/api/community/stickers/${pictureId}` })
    expect(detail.statusCode).toBe(404)
    await expect(access(path.join(config.uploadDir, `sticker-${pictureId}.png`))).rejects.toThrow()
  })

  it('未登录不能上传', async () => {
    const { payload, headers } = multipart(
      { pictureId: createUuid32() },
      { buffer: png, name: 'sticker.png', type: 'image/png' },
    )
    const response = await app.inject({ method: 'POST', url: '/api/community/stickers', payload, headers })
    expect(response.statusCode).toBe(401)
  })
})

describe('贴纸画', () => {
  it('上传、列表、点赞与删除', async () => {
    const owner = await register()
    const other = await register('1000004')
    const pictureId = createUuid32()
    const created = await uploadWall(owner, { pictureId })
    expect(created.statusCode).toBe(201)
    const wall = created.json().wall
    expect(wall.stickerCount).toBe(5)
    expect(wall.imageUrl).toBe(`/api/community/media/wall-${pictureId}.jpg`)

    const list = await app.inject({ method: 'GET', url: '/api/community/sticker-walls' })
    expect(list.json().total).toBe(1)
    expect(list.json().items[0].stickerCount).toBe(5)

    const like = await app.inject({
      method: 'POST',
      url: `/api/community/sticker-walls/${pictureId}/like`,
      headers: { cookie: other },
    })
    expect(like.json()).toEqual({ liked: true, likeCount: 1 })
    const again = await app.inject({
      method: 'POST',
      url: `/api/community/sticker-walls/${pictureId}/like`,
      headers: { cookie: other },
    })
    expect(again.json().likeCount).toBe(1)

    const denied = await app.inject({
      method: 'DELETE',
      url: `/api/community/sticker-walls/${pictureId}`,
      headers: { cookie: other },
    })
    expect(denied.statusCode).toBe(403)
    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/community/sticker-walls/${pictureId}`,
      headers: { cookie: owner },
    })
    expect(removed.statusCode).toBe(204)
    expect(await prisma.stickerWall.count()).toBe(0)
  })

  it('贴纸画只接受 JPEG', async () => {
    const cookie = await register()
    const response = await uploadWall(cookie, {}, png)
    expect(response.statusCode).toBe(400)
    expect(response.json().error).toContain('JPEG')
  })
})

describe('贴纸使用量', () => {
  it('导出上报后累加，并按使用量排序', async () => {
    const cookie = await register()
    const first = await uploadSticker(cookie)
    const second = await uploadSticker(cookie)
    const firstId = first.json().sticker.pictureId
    expect(second.statusCode).toBe(201)

    const report = await app.inject({
      method: 'POST',
      url: '/api/community/stickers/usage',
      payload: { pictureIds: [firstId, firstId] },
    })
    expect(report.statusCode).toBe(200)
    expect(report.json().updated).toBe(1)
    expect((await prisma.sticker.findUnique({ where: { pictureId: firstId } }))?.useCount).toBe(1)

    const sorted = await app.inject({ method: 'GET', url: '/api/community/stickers?sort=uses' })
    expect(sorted.json().items[0].pictureId).toBe(firstId)
    expect(sorted.json().items[0].useCount).toBe(1)
    expect(sorted.json().items[1].useCount).toBe(0)

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/community/stickers/usage',
      payload: { pictureIds: [] },
    })
    expect(invalid.statusCode).toBe(400)
  })
})
