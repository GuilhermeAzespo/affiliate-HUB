-- AlterTable
ALTER TABLE "SearchRule" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN "searchRuleId" TEXT;

-- CreateIndex
CREATE INDEX "Offer_workspaceId_searchRuleId_idx" ON "Offer"("workspaceId", "searchRuleId");

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_searchRuleId_fkey" FOREIGN KEY ("searchRuleId") REFERENCES "SearchRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;
