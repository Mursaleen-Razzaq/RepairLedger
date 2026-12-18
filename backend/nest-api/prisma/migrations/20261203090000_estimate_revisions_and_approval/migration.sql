CREATE TYPE "EstimateItemType" AS ENUM ('PART', 'LABOR', 'OTHER');
CREATE TYPE "EstimateActorType" AS ENUM ('SHOP_MEMBER', 'CUSTOMER_LINK', 'SYSTEM');
CREATE TYPE "EstimateEventAction" AS ENUM ('CREATED', 'UPDATED', 'SENT', 'APPROVED', 'REJECTED', 'EXPIRED');

DROP INDEX "Estimate_repairTicketId_key";

ALTER TABLE "Estimate"
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'PKR',
  ADD COLUMN "approvalTokenHash" TEXT,
  ADD COLUMN "tokenExpiresAt" TIMESTAMP(3),
  ADD COLUMN "tokenUsedAt" TIMESTAMP(3);

ALTER TABLE "EstimateItem"
  ADD COLUMN "type" "EstimateItemType" NOT NULL DEFAULT 'OTHER',
  ALTER COLUMN "quantity" TYPE DECIMAL(12,3) USING "quantity"::DECIMAL(12,3);

CREATE TABLE "EstimateApprovalEvent" (
  "id" TEXT NOT NULL,
  "estimateId" TEXT NOT NULL,
  "action" "EstimateEventAction" NOT NULL,
  "actorType" "EstimateActorType" NOT NULL,
  "shopMemberId" TEXT,
  "rejectionReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EstimateApprovalEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Estimate_repairTicketId_revision_key"
  ON "Estimate"("repairTicketId", "revision");
CREATE UNIQUE INDEX "Estimate_approvalTokenHash_key"
  ON "Estimate"("approvalTokenHash");
CREATE INDEX "Estimate_tokenExpiresAt_idx" ON "Estimate"("tokenExpiresAt");
CREATE INDEX "EstimateApprovalEvent_estimateId_createdAt_idx"
  ON "EstimateApprovalEvent"("estimateId", "createdAt");
CREATE INDEX "EstimateApprovalEvent_shopMemberId_idx"
  ON "EstimateApprovalEvent"("shopMemberId");

ALTER TABLE "EstimateApprovalEvent"
  ADD CONSTRAINT "EstimateApprovalEvent_estimateId_fkey"
    FOREIGN KEY ("estimateId") REFERENCES "Estimate"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "EstimateApprovalEvent_shopMemberId_fkey"
    FOREIGN KEY ("shopMemberId") REFERENCES "ShopMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Estimate" DROP CONSTRAINT "Estimate_shopId_fkey";
ALTER TABLE "Estimate" DROP CONSTRAINT "Estimate_repairTicketId_fkey";
ALTER TABLE "Estimate"
  ADD CONSTRAINT "Estimate_shopId_fkey"
    FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Estimate_repairTicketId_fkey"
    FOREIGN KEY ("repairTicketId") REFERENCES "RepairTicket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "Estimate_one_sent_per_repair_idx"
  ON "Estimate"("repairTicketId") WHERE "status" = 'SENT';

INSERT INTO "EstimateApprovalEvent" ("id", "estimateId", "action", "actorType", "createdAt")
SELECT md5('legacy-estimate-sent:' || "id"), "id", 'SENT', 'SYSTEM', COALESCE("sentAt", "createdAt")
FROM "Estimate" WHERE "status" = 'SENT';

INSERT INTO "EstimateApprovalEvent" ("id", "estimateId", "action", "actorType", "createdAt")
SELECT md5('legacy-estimate-expired:' || "id"), "id", 'EXPIRED', 'SYSTEM', COALESCE("sentAt", "createdAt")
FROM "Estimate" WHERE "status" = 'SENT';

UPDATE "Estimate" SET "status" = 'EXPIRED' WHERE "status" = 'SENT';
