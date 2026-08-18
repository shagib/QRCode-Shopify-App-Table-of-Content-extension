-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_TocSettings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "headingTitle" TEXT NOT NULL DEFAULT 'Table of Contents',
    "enableH1" BOOLEAN NOT NULL DEFAULT false,
    "enableH2" BOOLEAN NOT NULL DEFAULT true,
    "enableH3" BOOLEAN NOT NULL DEFAULT true,
    "enableH4" BOOLEAN NOT NULL DEFAULT false,
    "bgColor" TEXT NOT NULL DEFAULT '#f4f4f4',
    "textColor" TEXT NOT NULL DEFAULT '#000000',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_TocSettings" ("bgColor", "createdAt", "enableH1", "enableH2", "enableH3", "headingTitle", "id", "shop", "textColor", "updatedAt") SELECT "bgColor", "createdAt", "enableH1", "enableH2", "enableH3", "headingTitle", "id", "shop", "textColor", "updatedAt" FROM "TocSettings";
DROP TABLE "TocSettings";
ALTER TABLE "new_TocSettings" RENAME TO "TocSettings";
CREATE UNIQUE INDEX "TocSettings_shop_key" ON "TocSettings"("shop");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;