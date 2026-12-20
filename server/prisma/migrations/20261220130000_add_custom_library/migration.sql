-- CreateTable
CREATE TABLE "CustomLibraryItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "CustomLibraryLike" (
    "userId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("userId", "itemId"),
    CONSTRAINT "CustomLibraryLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CustomLibraryLike_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "CustomLibraryItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "CustomLibraryItem_kind_useCount_idx" ON "CustomLibraryItem"("kind", "useCount");

-- CreateIndex
CREATE INDEX "CustomLibraryItem_kind_likeCount_idx" ON "CustomLibraryItem"("kind", "likeCount");

-- CreateIndex
CREATE INDEX "CustomLibraryItem_createdAt_idx" ON "CustomLibraryItem"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomLibraryItem_kind_nameKey_key" ON "CustomLibraryItem"("kind", "nameKey");

-- CreateIndex
CREATE INDEX "CustomLibraryLike_itemId_idx" ON "CustomLibraryLike"("itemId");

