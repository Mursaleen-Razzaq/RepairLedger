CREATE TYPE "PaymentMethod" AS ENUM (
  'CASH',
  'CARD',
  'BANK_TRANSFER',
  'MOBILE_WALLET',
  'OTHER'
);

-- Required by the composite payment-to-invoice foreign key. Existing invoice
-- rows and invoice behavior are unchanged.
CREATE UNIQUE INDEX "Invoice_id_shopId_key"
  ON "Invoice"("id", "shopId");

CREATE TABLE "Payment" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "shopId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "method" "PaymentMethod" NOT NULL,
  "reference" VARCHAR(100),
  "notes" VARCHAR(500),
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "recordedByUserId" TEXT NOT NULL,
  "recordedByName" VARCHAR(255) NOT NULL,
  "voidedAt" TIMESTAMP(3),
  "voidReason" VARCHAR(500),
  "voidedByUserId" TEXT,
  "voidedByName" VARCHAR(255),

  CONSTRAINT "Payment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Payment_amount_positive_check"
    CHECK ("amount" > 0),
  CONSTRAINT "Payment_void_audit_check"
    CHECK (
      (
        "voidedAt" IS NULL
        AND "voidReason" IS NULL
        AND "voidedByUserId" IS NULL
        AND "voidedByName" IS NULL
      )
      OR
      (
        "voidedAt" IS NOT NULL
        AND "voidReason" IS NOT NULL
        AND length(btrim("voidReason")) > 0
        AND "voidedByUserId" IS NOT NULL
        AND "voidedByName" IS NOT NULL
      )
    ),
  CONSTRAINT "Payment_invoiceId_shopId_fkey"
    FOREIGN KEY ("invoiceId", "shopId")
    REFERENCES "Invoice"("id", "shopId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Payment_shopId_fkey"
    FOREIGN KEY ("shopId")
    REFERENCES "Shop"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "Payment_invoiceId_createdAt_id_idx"
  ON "Payment"("invoiceId", "createdAt", "id");

CREATE INDEX "Payment_shopId_createdAt_id_idx"
  ON "Payment"("shopId", "createdAt", "id");

CREATE FUNCTION "enforce_payment_active_on_insert"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."voidedAt" IS NOT NULL
    OR NEW."voidReason" IS NOT NULL
    OR NEW."voidedByUserId" IS NOT NULL
    OR NEW."voidedByName" IS NOT NULL
  THEN
    RAISE EXCEPTION 'Payments must be created in the active state.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "Payment_require_active_on_insert"
BEFORE INSERT ON "Payment"
FOR EACH ROW
EXECUTE FUNCTION "enforce_payment_active_on_insert"();

CREATE FUNCTION "enforce_payment_immutability"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD."id" IS DISTINCT FROM NEW."id"
    OR OLD."invoiceId" IS DISTINCT FROM NEW."invoiceId"
    OR OLD."shopId" IS DISTINCT FROM NEW."shopId"
    OR OLD."amount" IS DISTINCT FROM NEW."amount"
    OR OLD."method" IS DISTINCT FROM NEW."method"
    OR OLD."reference" IS DISTINCT FROM NEW."reference"
    OR OLD."notes" IS DISTINCT FROM NEW."notes"
    OR OLD."receivedAt" IS DISTINCT FROM NEW."receivedAt"
    OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt"
    OR OLD."recordedByUserId" IS DISTINCT FROM NEW."recordedByUserId"
    OR OLD."recordedByName" IS DISTINCT FROM NEW."recordedByName"
  THEN
    RAISE EXCEPTION 'Original payment fields are immutable.'
      USING ERRCODE = '23514';
  END IF;

  IF OLD."voidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Voided payment audit information is immutable.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW."voidedAt" IS NULL
    OR NEW."voidReason" IS NULL
    OR length(btrim(NEW."voidReason")) = 0
    OR NEW."voidedByUserId" IS NULL
    OR NEW."voidedByName" IS NULL
  THEN
    RAISE EXCEPTION 'Payment updates must make a complete void transition.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "Payment_enforce_immutability"
BEFORE UPDATE ON "Payment"
FOR EACH ROW
EXECUTE FUNCTION "enforce_payment_immutability"();

CREATE FUNCTION "preserve_payment_history"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Payment records cannot be deleted or truncated; void the payment instead.'
    USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER "Payment_prevent_delete"
BEFORE DELETE ON "Payment"
FOR EACH ROW
EXECUTE FUNCTION "preserve_payment_history"();

CREATE TRIGGER "Payment_prevent_truncate"
BEFORE TRUNCATE ON "Payment"
FOR EACH STATEMENT
EXECUTE FUNCTION "preserve_payment_history"();
