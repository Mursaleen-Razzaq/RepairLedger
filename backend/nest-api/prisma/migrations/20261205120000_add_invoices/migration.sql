CREATE UNIQUE INDEX "Estimate_id_shopId_repairTicketId_key"
  ON "Estimate"("id", "shopId", "repairTicketId");

CREATE TABLE "Invoice" (
  "id" TEXT NOT NULL,
  "invoiceNumber" VARCHAR(40) NOT NULL,
  "shopId" TEXT NOT NULL,
  "repairTicketId" TEXT NOT NULL,
  "estimateId" TEXT NOT NULL,
  "estimateRevision" INTEGER NOT NULL,
  "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'PKR',
  "subtotal" DECIMAL(12,2) NOT NULL,
  "discount" DECIMAL(12,2) NOT NULL,
  "tax" DECIMAL(12,2) NOT NULL,
  "total" DECIMAL(12,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Invoice_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Invoice_repairTicketId_fkey" FOREIGN KEY ("repairTicketId") REFERENCES "RepairTicket"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Invoice_estimateId_shopId_repairTicketId_fkey" FOREIGN KEY ("estimateId", "shopId", "repairTicketId") REFERENCES "Estimate"("id", "shopId", "repairTicketId") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Invoice_invoiceNumber_key" ON "Invoice"("invoiceNumber");
CREATE UNIQUE INDEX "Invoice_estimateId_key" ON "Invoice"("estimateId");
CREATE UNIQUE INDEX "Invoice_estimateId_shopId_repairTicketId_key"
  ON "Invoice"("estimateId", "shopId", "repairTicketId");
CREATE INDEX "Invoice_shopId_createdAt_idx" ON "Invoice"("shopId", "createdAt");
CREATE INDEX "Invoice_repairTicketId_idx" ON "Invoice"("repairTicketId");

CREATE TABLE "InvoiceItem" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "type" "EstimateItemType" NOT NULL,
  "description" TEXT NOT NULL,
  "quantity" DECIMAL(12,3) NOT NULL,
  "unitPrice" DECIMAL(12,2) NOT NULL,
  "total" DECIMAL(12,2) NOT NULL,

  CONSTRAINT "InvoiceItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InvoiceItem_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "InvoiceItem_invoiceId_idx" ON "InvoiceItem"("invoiceId");
