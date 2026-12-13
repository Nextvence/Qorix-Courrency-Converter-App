-- CreateTable
CREATE TABLE "LanguageTranslationJob" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "languageCode" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "stepIndex" INTEGER NOT NULL DEFAULT 0,
    "cursor" TEXT,
    "processedResources" INTEGER NOT NULL DEFAULT 0,
    "translatedFields" INTEGER NOT NULL DEFAULT 0,
    "failedFields" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "heartbeatAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LanguageTranslationJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LanguageTranslationJob_shop_languageCode_createdAt_idx" ON "LanguageTranslationJob"("shop", "languageCode", "createdAt");

-- CreateIndex
CREATE INDEX "LanguageTranslationJob_status_createdAt_idx" ON "LanguageTranslationJob"("status", "createdAt");

