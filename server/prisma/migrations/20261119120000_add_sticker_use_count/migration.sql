-- 贴纸使用量：导出贴纸墙时累加
ALTER TABLE "Sticker" ADD COLUMN "useCount" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "Sticker_useCount_createdAt_idx" ON "Sticker"("useCount", "createdAt");
