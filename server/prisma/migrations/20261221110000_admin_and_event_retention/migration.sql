-- 管理员角色与站点事件保留策略基础表
ALTER TABLE "User" ADD COLUMN "role" TEXT NOT NULL DEFAULT 'user';

CREATE TABLE "SiteEventAggregate" (
    "date" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "posterType" TEXT NOT NULL DEFAULT '',
    "count" INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY ("date", "eventType", "posterType")
);

CREATE TABLE "SiteVisitor" (
    "visitorId" TEXT NOT NULL PRIMARY KEY,
    "firstSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "SiteEvent_createdAt_idx" ON "SiteEvent"("createdAt");

-- 用现有访问明细回填去重访客，保证累计访客数在明细被清理后不回退
INSERT OR IGNORE INTO "SiteVisitor" ("visitorId", "firstSeenAt")
SELECT "visitorId", MIN("createdAt") FROM "SiteEvent"
WHERE "eventType" = 'visit' AND "visitorId" IS NOT NULL
GROUP BY "visitorId";
