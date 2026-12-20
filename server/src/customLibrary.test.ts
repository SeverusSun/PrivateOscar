import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from './app.js'
import { prisma } from './db.js'
import { createUuid32 } from '../../app/src/shared/selection.js'

let app: FastifyInstance
let sequence = 0

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

beforeAll(async () => {
  app = await buildApp()
})

beforeEach(async () => {
  await prisma.customLibraryLike.deleteMany()
  await prisma.customLibraryItem.deleteMany()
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
    payload: { username: `library_user_${sequence}`, password: 'password123', displayName: `用户 ${sequence}`, doubanUid },
  })
  expect(response.statusCode).toBe(201)
  const cookie = response.headers['set-cookie']
  return (Array.isArray(cookie) ? cookie[0] : cookie)!.split(';')[0]
}

async function recordUsage(payload: Record<string, unknown>) {
  return app.inject({ method: 'POST', url: '/api/community/custom-library/usage', payload })
}

async function listLibrary(query: string) {
  const response = await app.inject({ method: 'GET', url: `/api/community/custom-library?${query}` })
  expect(response.statusCode).toBe(200)
  return response.json().items as { id: string; kind: string; name: string; description: string | null; useCount: number; likeCount: number; likedByMe: boolean; createdAt: string }[]
}

describe('custom library', () => {
  it('creates entries on first use, increments on repeat, and deduplicates normalized names', async () => {
    const first = await recordUsage({ awards: ['最佳群戏', ' 最佳群戏 ', '最佳原创设定'], topCategory: '90年代' })
    expect(first.statusCode).toBe(200)
    expect(first.json()).toEqual({ updated: 3 })
    const second = await recordUsage({ awards: ['最佳群戏'] })
    expect(second.json()).toEqual({ updated: 1 })

    const awards = await listLibrary('kind=award')
    expect(awards.map((item) => [item.name, item.useCount])).toEqual([['最佳群戏', 2], ['最佳原创设定', 1]])
    const top = await listLibrary('kind=topCategory')
    expect(top.map((item) => [item.name, item.useCount])).toEqual([['90年代', 1]])
  })

  it('rejects empty or oversized usage payloads', async () => {
    expect((await recordUsage({})).statusCode).toBe(400)
    expect((await recordUsage({ awards: [] })).statusCode).toBe(400)
    expect((await recordUsage({ awards: ['x'.repeat(101)] })).statusCode).toBe(400)
    expect((await recordUsage({ awards: [{ name: '最佳群戏', description: 'x'.repeat(501) }] })).statusCode).toBe(400)
  })

  it('stores an award description from first use and keeps or updates it on later uses', async () => {
    const created = await recordUsage({ awards: [{ name: '最佳群戏', description: ' 群戏最出彩的片子 ' }] })
    expect(created.statusCode).toBe(200)
    expect(created.json()).toEqual({ updated: 1 })
    let [item] = await listLibrary('kind=award')
    expect(item).toMatchObject({ name: '最佳群戏', description: '群戏最出彩的片子', useCount: 1 })

    // 同一批里名称重复只计一次，缺说明的重复项不会清掉已有说明
    const duplicate = await recordUsage({ awards: ['最佳群戏', { name: ' 最佳群戏 ', description: '' }] })
    expect(duplicate.json()).toEqual({ updated: 1 })
    ;[item] = await listLibrary('kind=award')
    expect(item).toMatchObject({ description: '群戏最出彩的片子', useCount: 2 })

    // 未带说明（旧客户端或未填写）时保留已有说明
    await recordUsage({ awards: ['最佳群戏'] })
    ;[item] = await listLibrary('kind=award')
    expect(item).toMatchObject({ description: '群戏最出彩的片子', useCount: 3 })

    // 带新说明时同步更新
    await recordUsage({ awards: [{ name: '最佳群戏', description: '更新后的说明' }] })
    ;[item] = await listLibrary('kind=award')
    expect(item).toMatchObject({ description: '更新后的说明', useCount: 4 })

    // 没有说明的奖项与 Top 自定义类别保持 null
    await recordUsage({ awards: ['最佳原创设定'], topCategory: '法国新浪潮' })
    const noDesc = (await listLibrary('kind=award')).find((row) => row.name === '最佳原创设定')
    expect(noDesc?.description).toBeNull()
    const [top] = await listLibrary('kind=topCategory')
    expect(top.description).toBeNull()
  })

  it('supports likes with login, is idempotent, and reports likedByMe', async () => {
    await recordUsage({ awards: ['最佳群戏'] })
    const [item] = await listLibrary('kind=award')
    expect(item.likeCount).toBe(0)

    const anonymous = await app.inject({ method: 'POST', url: `/api/community/custom-library/${item.id}/like` })
    expect(anonymous.statusCode).toBe(401)

    const cookie = await register()
    const liked = await app.inject({ method: 'POST', url: `/api/community/custom-library/${item.id}/like`, headers: { cookie } })
    expect(liked.statusCode).toBe(200)
    expect(liked.json()).toEqual({ liked: true, likeCount: 1 })
    const likedAgain = await app.inject({ method: 'POST', url: `/api/community/custom-library/${item.id}/like`, headers: { cookie } })
    expect(likedAgain.json()).toEqual({ liked: true, likeCount: 1 })

    const withUser = await app.inject({ method: 'GET', url: '/api/community/custom-library?kind=award', headers: { cookie } })
    expect(withUser.json().items[0]).toMatchObject({ likeCount: 1, likedByMe: true })

    const unliked = await app.inject({ method: 'DELETE', url: `/api/community/custom-library/${item.id}/like`, headers: { cookie } })
    expect(unliked.json()).toEqual({ liked: false, likeCount: 0 })
    const unlikedAgain = await app.inject({ method: 'DELETE', url: `/api/community/custom-library/${item.id}/like`, headers: { cookie } })
    expect(unlikedAgain.json()).toEqual({ liked: false, likeCount: 0 })

    const missing = await app.inject({ method: 'POST', url: '/api/community/custom-library/nope/like', headers: { cookie } })
    expect(missing.statusCode).toBe(404)
  })

  it('sorts by uses/likes/new, searches by name, and limits to the top N', async () => {
    await recordUsage({ awards: ['Alpha'] })
    await sleep(1100)
    await recordUsage({ awards: ['Beta', 'Gamma'] })
    await recordUsage({ awards: ['Beta'] })
    await recordUsage({ awards: ['Gamma'] })
    await recordUsage({ awards: ['Gamma'] })
    // Beta 2, Gamma 3, Alpha 1
    expect((await listLibrary('kind=award&sort=uses')).map((item) => item.name)).toEqual(['Gamma', 'Beta', 'Alpha'])
    expect((await listLibrary('kind=award&sort=uses&limit=2')).map((item) => item.name)).toEqual(['Gamma', 'Beta'])

    const beta = (await listLibrary('kind=award&search= bet '))[0]
    expect(beta.name).toBe('Beta')
    expect((await listLibrary('kind=award&search=alpha')).map((item) => item.name)).toEqual(['Alpha'])

    const cookie = await register()
    await app.inject({ method: 'POST', url: `/api/community/custom-library/${beta.id}/like`, headers: { cookie } })
    expect((await listLibrary('kind=award&sort=likes')).map((item) => item.name)[0]).toBe('Beta')
    expect((await listLibrary('kind=award&sort=new')).map((item) => item.name)[0]).toBe('Gamma')
  })

  it('merges custom award and custom top category stats by normalized name', async () => {
    const user = await prisma.user.create({
      data: { username: 'stats_user', passwordHash: 'x', displayName: '统计用户', doubanUid: '10001' },
    })
    const now = new Date('2026-12-20T00:00:00.000Z')
    const makeSelection = async (data: { mode: string; topCategoryKey: string; topCategoryName: string; items: { awardId?: string; awardName?: string; entryType: string; movieId: string; movieTitle: string; movieDirectors?: string; doubanRating?: number }[] }) => {
      const selection = await prisma.selection.create({
        data: {
          selectionId: createUuid32(),
          logicalKey: createUuid32(),
          ownerId: user.id,
          ownerUid: user.doubanUid!,
          ownerName: user.displayName,
          mode: data.mode,
          scopeType: 'career',
          topCategoryKey: data.topCategoryKey,
          topCategoryName: data.topCategoryName,
          payloadJson: '{}',
          contentHash: createUuid32(),
          createdAt: now,
        },
      })
      await prisma.selectionItem.createMany({
        data: data.items.map((item) => ({
          selectionId: selection.id,
          entryType: item.entryType,
          movieId: item.movieId,
          movieTitle: item.movieTitle,
          movieDirectors: item.movieDirectors ?? '导演',
          doubanRating: item.doubanRating ?? 8.5,
          awardId: item.awardId ?? null,
          awardName: item.awardName ?? null,
        })),
      })
    }
    await makeSelection({
      mode: 'oscars', topCategoryKey: 'built', topCategoryName: '内置',
      items: [
        { awardId: 'custom-1', awardName: '最佳群戏', entryType: 'winner', movieId: 'm1', movieTitle: '影片一' },
        { awardId: 'best-picture', awardName: '最佳影片', entryType: 'winner', movieId: 'm3', movieTitle: '影片三' },
      ],
    })
    await makeSelection({
      mode: 'oscars', topCategoryKey: 'built', topCategoryName: '内置',
      items: [
        { awardId: 'custom-2', awardName: ' 最佳群戏 ', entryType: 'winner', movieId: 'm2', movieTitle: '影片二' },
        { awardId: 'custom-1', awardName: '最佳群戏', entryType: 'winner', movieId: 'm1', movieTitle: '影片一' },
      ],
    })
    await makeSelection({
      mode: 'top', topCategoryKey: 'custom:1', topCategoryName: '法国新浪潮',
      items: [{ entryType: 'top', movieId: 't1', movieTitle: '榜单一' }],
    })
    await makeSelection({
      mode: 'top', topCategoryKey: 'custom:2', topCategoryName: '法国新浪潮',
      items: [{ entryType: 'top', movieId: 't1', movieTitle: '榜单一' }, { entryType: 'top', movieId: 't2', movieTitle: '榜单二' }],
    })

    const oscars = await app.inject({ method: 'GET', url: '/api/community/stats/selections?mode=oscars' })
    const oscarsGroups = oscars.json().groups as { id: string; name: string; entries: { movieId: string; count: number }[] }[]
    const merged = oscarsGroups.find((group) => group.id === 'custom-name:最佳群戏')
    expect(merged?.name).toBe('最佳群戏')
    expect(merged?.entries.map((entry) => [entry.movieId, entry.count])).toEqual([['m1', 2], ['m2', 1]])
    expect(oscarsGroups.some((group) => group.id === 'custom-1' || group.id === 'custom-2')).toBe(false)
    expect(oscarsGroups.some((group) => group.id === 'best-picture')).toBe(true)

    const top = await app.inject({ method: 'GET', url: '/api/community/stats/selections?mode=top' })
    const topGroups = top.json().groups as { id: string; name: string; entries: { movieId: string; count: number }[] }[]
    const mergedTop = topGroups.find((group) => group.id === 'custom-name:法国新浪潮')
    expect(mergedTop?.entries.map((entry) => [entry.movieId, entry.count])).toEqual([['t1', 2], ['t2', 1]])
  })
})
