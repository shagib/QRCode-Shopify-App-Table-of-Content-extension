CREATE TABLE "QRCodeScan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "qrCodeHandle" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "QRCodeScan_shop_qrCodeHandle_idx"
ON "QRCodeScan"("shop", "qrCodeHandle");
