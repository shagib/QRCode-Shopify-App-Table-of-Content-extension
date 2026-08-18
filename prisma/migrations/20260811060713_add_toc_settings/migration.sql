-- CreateTable
CREATE TABLE "TocSettings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "headingTitle" TEXT NOT NULL DEFAULT 'Table of Contents',
    "enableH1" BOOLEAN NOT NULL DEFAULT false,
    "enableH2" BOOLEAN NOT NULL DEFAULT true,
    "enableH3" BOOLEAN NOT NULL DEFAULT true,
    "bgColor" TEXT NOT NULL DEFAULT '#f4f4f4',
    "textColor" TEXT NOT NULL DEFAULT '#000000',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "TocSettings_shop_key" ON "TocSettings"("shop");
