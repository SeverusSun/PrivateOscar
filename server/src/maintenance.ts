import { prisma } from './db.js'

export const DEFAULT_EVENT_RETENTION_DAYS = 90

export interface SiteEventMaintenanceResult {
  aggregated: number
  pruned: number
  cutoff: string
  retentionDays: number
}

/** 删除已过期的登录会话（会话本身在鉴权时也会被惰性清理，这里负责定期批量清掉没人再访问的过期记录）。 */
export async function pruneExpiredSessions(now = new Date()): Promise<number> {
  const result = await prisma.session.deleteMany({ where: { expiresAt: { lte: now } } })
  return result.count
}

/**
 * 站点事件保留策略：
 * - 明细（SiteEvent）只保留最近 retentionDays 天（默认 90 天）；
 * - 更早的明细先按「日期 + 事件类型 + 图片类型」聚合进 SiteEventAggregate，再删除明细；
 * - 访客去重集合单独保存在 SiteVisitor，不受明细清理影响，累计访客数不会回退；
 * - 导出次数统计 = 明细计数 + 聚合计数。
 */
export async function aggregateAndPruneSiteEvents(options: { retentionDays?: number; now?: Date } = {}): Promise<SiteEventMaintenanceResult> {
  const retentionDays = options.retentionDays ?? DEFAULT_EVENT_RETENTION_DAYS
  const now = options.now ?? new Date()
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000)

  const oldEvents = await prisma.siteEvent.findMany({
    where: { createdAt: { lt: cutoff } },
    select: { eventType: true, posterType: true, visitorId: true, createdAt: true },
  })

  const buckets = new Map<string, { date: string; eventType: string; posterType: string; count: number }>()
  for (const event of oldEvents) {
    const date = event.createdAt.toISOString().slice(0, 10)
    const posterType = event.posterType ?? ''
    const key = `${date}|${event.eventType}|${posterType}`
    const bucket = buckets.get(key)
    if (bucket) bucket.count += 1
    else buckets.set(key, { date, eventType: event.eventType, posterType, count: 1 })
  }

  const oldVisitors = new Map<string, Date>()
  for (const event of oldEvents) {
    if (event.eventType === 'visit' && event.visitorId) {
      const first = oldVisitors.get(event.visitorId)
      if (!first || event.createdAt < first) oldVisitors.set(event.visitorId, event.createdAt)
    }
  }

  let aggregated = 0
  let pruned = 0
  await prisma.$transaction(async (tx) => {
    for (const [visitorId, firstSeenAt] of oldVisitors) {
      await tx.siteVisitor.upsert(
        { where: { visitorId }, create: { visitorId, firstSeenAt }, update: {} },
      )
    }
    for (const bucket of buckets.values()) {
      aggregated += bucket.count
      await tx.siteEventAggregate.upsert({
        where: { date_eventType_posterType: { date: bucket.date, eventType: bucket.eventType, posterType: bucket.posterType } },
        create: bucket,
        update: { count: { increment: bucket.count } },
      })
    }
    const deleted = await tx.siteEvent.deleteMany({ where: { createdAt: { lt: cutoff } } })
    pruned = deleted.count
  })

  return { aggregated, pruned, cutoff: cutoff.toISOString(), retentionDays }
}

export async function runMaintenance(options: { retentionDays?: number; now?: Date } = {}) {
  const sessionsPruned = await pruneExpiredSessions(options.now)
  const events = await aggregateAndPruneSiteEvents(options)
  return { sessionsPruned, ...events }
}
