ALTER TABLE "RepairTicket" ADD COLUMN "trackingTokenHash" TEXT;

CREATE UNIQUE INDEX "RepairTicket_trackingTokenHash_key"
  ON "RepairTicket"("trackingTokenHash");
