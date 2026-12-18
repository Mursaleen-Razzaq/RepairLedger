INSERT INTO "EstimateApprovalEvent" ("id", "estimateId", "action", "actorType", "createdAt")
SELECT md5('estimate-history-created:' || e."id"), e."id", 'CREATED', 'SYSTEM', e."createdAt"
FROM "Estimate" e
WHERE NOT EXISTS (
  SELECT 1 FROM "EstimateApprovalEvent" event
  WHERE event."estimateId" = e."id" AND event."action" = 'CREATED'
);

INSERT INTO "EstimateApprovalEvent" ("id", "estimateId", "action", "actorType", "createdAt")
SELECT md5('estimate-history-sent:' || e."id"), e."id", 'SENT', 'SYSTEM', COALESCE(e."sentAt", e."updatedAt")
FROM "Estimate" e
WHERE e."sentAt" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "EstimateApprovalEvent" event
    WHERE event."estimateId" = e."id" AND event."action" = 'SENT'
  );

INSERT INTO "EstimateApprovalEvent" ("id", "estimateId", "action", "actorType", "createdAt")
SELECT md5('estimate-history-approved:' || e."id"), e."id", 'APPROVED', 'SYSTEM', COALESCE(e."approvedAt", e."updatedAt")
FROM "Estimate" e
WHERE (e."status" = 'APPROVED' OR e."approvedAt" IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM "EstimateApprovalEvent" event
    WHERE event."estimateId" = e."id" AND event."action" = 'APPROVED'
  );

INSERT INTO "EstimateApprovalEvent" ("id", "estimateId", "action", "actorType", "createdAt")
SELECT md5('estimate-history-rejected:' || e."id"), e."id", 'REJECTED', 'SYSTEM', COALESCE(e."rejectedAt", e."updatedAt")
FROM "Estimate" e
WHERE (e."status" = 'REJECTED' OR e."rejectedAt" IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM "EstimateApprovalEvent" event
    WHERE event."estimateId" = e."id" AND event."action" = 'REJECTED'
  );

INSERT INTO "EstimateApprovalEvent" ("id", "estimateId", "action", "actorType", "createdAt")
SELECT md5('estimate-history-expired:' || e."id"), e."id", 'EXPIRED', 'SYSTEM', e."updatedAt"
FROM "Estimate" e
WHERE e."status" = 'EXPIRED'
  AND NOT EXISTS (
    SELECT 1 FROM "EstimateApprovalEvent" event
    WHERE event."estimateId" = e."id" AND event."action" = 'EXPIRED'
  );

ALTER TABLE "Estimate"
  ADD CONSTRAINT "Estimate_revision_positive" CHECK ("revision" >= 1);
