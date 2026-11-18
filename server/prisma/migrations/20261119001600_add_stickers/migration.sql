-- CreateTable
CREATE TABLE "Sticker" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "pictureId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "thumbName" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "movieId" TEXT,
    "movieTitle" TEXT,
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Sticker_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Tag" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "StickerTagLink" (
    "stickerId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,

    PRIMARY KEY ("stickerId", "tagId"),
    CONSTRAINT "StickerTagLink_stickerId_fkey" FOREIGN KEY ("stickerId") REFERENCES "Sticker" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StickerTagLink_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StickerLike" (
    "userId" TEXT NOT NULL,
    "stickerId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("userId", "stickerId"),
    CONSTRAINT "StickerLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StickerLike_stickerId_fkey" FOREIGN KEY ("stickerId") REFERENCES "Sticker" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StickerWall" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "pictureId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "thumbName" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "stickerCount" INTEGER NOT NULL DEFAULT 0,
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StickerWall_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StickerWallLike" (
    "userId" TEXT NOT NULL,
    "wallId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("userId", "wallId"),
    CONSTRAINT "StickerWallLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StickerWallLike_wallId_fkey" FOREIGN KEY ("wallId") REFERENCES "StickerWall" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StickerContribution" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "stickerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "oldValue" TEXT,
    "newValue" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StickerContribution_stickerId_fkey" FOREIGN KEY ("stickerId") REFERENCES "Sticker" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StickerContribution_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Sticker_pictureId_key" ON "Sticker"("pictureId");

-- CreateIndex
CREATE UNIQUE INDEX "Sticker_fileName_key" ON "Sticker"("fileName");

-- CreateIndex
CREATE UNIQUE INDEX "Sticker_thumbName_key" ON "Sticker"("thumbName");

-- CreateIndex
CREATE INDEX "Sticker_likeCount_createdAt_idx" ON "Sticker"("likeCount", "createdAt");

-- CreateIndex
CREATE INDEX "Sticker_createdAt_idx" ON "Sticker"("createdAt");

-- CreateIndex
CREATE INDEX "Sticker_ownerId_idx" ON "Sticker"("ownerId");

-- CreateIndex
CREATE INDEX "Sticker_movieId_idx" ON "Sticker"("movieId");

-- CreateIndex
CREATE INDEX "Sticker_movieTitle_idx" ON "Sticker"("movieTitle");

-- CreateIndex
CREATE UNIQUE INDEX "Tag_name_key" ON "Tag"("name");

-- CreateIndex
CREATE INDEX "StickerTagLink_tagId_idx" ON "StickerTagLink"("tagId");

-- CreateIndex
CREATE INDEX "StickerLike_stickerId_idx" ON "StickerLike"("stickerId");

-- CreateIndex
CREATE UNIQUE INDEX "StickerWall_pictureId_key" ON "StickerWall"("pictureId");

-- CreateIndex
CREATE UNIQUE INDEX "StickerWall_fileName_key" ON "StickerWall"("fileName");

-- CreateIndex
CREATE UNIQUE INDEX "StickerWall_thumbName_key" ON "StickerWall"("thumbName");

-- CreateIndex
CREATE INDEX "StickerWall_likeCount_createdAt_idx" ON "StickerWall"("likeCount", "createdAt");

-- CreateIndex
CREATE INDEX "StickerWall_createdAt_idx" ON "StickerWall"("createdAt");

-- CreateIndex
CREATE INDEX "StickerWall_ownerId_idx" ON "StickerWall"("ownerId");

-- CreateIndex
CREATE INDEX "StickerWallLike_wallId_idx" ON "StickerWallLike"("wallId");

-- CreateIndex
CREATE INDEX "StickerContribution_stickerId_createdAt_idx" ON "StickerContribution"("stickerId", "createdAt");
