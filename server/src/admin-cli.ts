import { prisma } from './db.js'
import { runMaintenance, DEFAULT_EVENT_RETENTION_DAYS } from './maintenance.js'
import { removeUploadedFiles } from './storage.js'

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

function valueOf(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : undefined
}

async function overview() {
  const [
    users, admins, sessions, activeSessions, selections, posters, likes,
    stickers, stickerWalls, customLibraryItems, siteEvents, visitors, aggregates,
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
    prisma.siteEventAggregate.aggregate({ _sum: { count: true } }),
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
  return {
    users, admins, sessions, activeSessions, selections, posters, likes,
    stickers, stickerWalls, customLibraryItems, siteEvents, visitors,
    aggregatedEvents: aggregates._sum.count ?? 0,
    exportCounts: {
      oscar: exportCounts.oscar ?? 0,
      nominations: exportCounts.nominations ?? 0,
      top: exportCounts.top ?? 0,
    },
    eventRetentionDays: DEFAULT_EVENT_RETENTION_DAYS,
  }
}

async function listUsers(query?: string, limit = 30) {
  const where = query
    ? { OR: [{ username: { contains: query } }, { displayName: { contains: query } }] }
    : {}
  return prisma.user.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { _count: { select: { selections: true, stickers: true, stickerWalls: true, sessions: true } } },
  }).then((users) => users.map((user) => ({
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    doubanUid: user.doubanUid,
    role: user.role,
    recoveryCodeSet: Boolean(user.recoveryCodeHash),
    createdAt: user.createdAt,
    counts: user._count,
  })))
}

async function findUser(username: string) {
  const user = await prisma.user.findUnique({ where: { username } })
  if (!user) fail(`用户不存在: ${username}`)
  return user
}

async function setRole(username: string, role: 'admin' | 'user') {
  const user = await findUser(username)
  if (user.role === 'admin' && role === 'user') {
    const admins = await prisma.user.count({ where: { role: 'admin' } })
    if (admins <= 1) fail('至少需要保留一名管理员')
  }
  const updated = await prisma.user.update({ where: { id: user.id }, data: { role } })
  return { id: updated.id, username: updated.username, role: updated.role }
}

async function deleteUser(username: string) {
  const user = await prisma.user.findUnique({
    where: { username },
    include: { selections: { include: { posters: true } }, stickers: true, stickerWalls: true },
  })
  if (!user) fail(`用户不存在: ${username}`)
  if (user.role === 'admin') {
    const admins = await prisma.user.count({ where: { role: 'admin' } })
    if (admins <= 1) fail('至少需要保留一名管理员')
  }
  const files = [
    ...user.selections.flatMap((selection) => selection.posters.flatMap((poster) => [poster.fileName, poster.thumbName])),
    ...user.stickers.flatMap((sticker) => [sticker.fileName, sticker.thumbName]),
    ...user.stickerWalls.flatMap((wall) => [wall.fileName, wall.thumbName]),
  ]
  await prisma.user.delete({ where: { id: user.id } })
  await removeUploadedFiles(files)
  return { deleted: user.username, filesRemoved: files.length, selections: user.selections.length, stickers: user.stickers.length, walls: user.stickerWalls.length }
}

function usage() {
  console.log([
    '私人奥斯卡 管理脚本',
    '用法: npm run admin -- <命令> [参数]',
    '',
    '  stats                         站点数据概览',
    '  users [--q 关键词] [--limit 30] 列出用户',
    '  promote <username>            设为管理员',
    '  demote <username>             取消管理员',
    '  delete-user <username> --yes   删除用户及其上传文件',
    '  cleanup [--days 90]           清理过期会话，聚合并清理旧站点事件明细',
  ].join('\n'))
}

async function main() {
  const [command = 'help', ...args] = process.argv.slice(2)
  switch (command) {
    case 'stats':
      return overview()
    case 'users':
      return listUsers(valueOf(args, '--q'), Number(valueOf(args, '--limit') ?? 30))
    case 'promote':
      if (!args[0]) fail('缺少 username')
      return setRole(args[0], 'admin')
    case 'demote':
      if (!args[0]) fail('缺少 username')
      return setRole(args[0], 'user')
    case 'delete-user':
      if (!args[0]) fail('缺少 username')
      if (!args.includes('--yes')) fail('删除用户需要加 --yes 确认')
      return deleteUser(args[0])
    case 'cleanup': {
      const days = valueOf(args, '--days')
      const retentionDays = days ? Number(days) : undefined
      if (retentionDays !== undefined && (!Number.isInteger(retentionDays) || retentionDays < 1)) fail('--days 必须是正整数')
      return runMaintenance({ retentionDays })
    }
    case 'help':
    case '--help':
    case '-h':
      usage()
      return undefined
    default:
      fail(`未知命令: ${command}\n\n${usage()}`)
  }
}

try {
  const result = await main()
  if (result !== undefined) console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
