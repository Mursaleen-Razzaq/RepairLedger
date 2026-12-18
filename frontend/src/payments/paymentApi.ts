import { ApiError, type ApiRequestOptions } from "../lib/api";

export type PaymentMethod =
  "CASH" | "CARD" | "BANK_TRANSFER" | "MOBILE_WALLET" | "OTHER";

export type InvoicePaymentStatus = "UNPAID" | "PARTIALLY_PAID" | "PAID";

export type PaymentRecordStatus = "ACTIVE" | "VOIDED";

export interface PaymentActor {
  userId: string;
  name: string;
}

export interface PaymentRecord {
  id: string;
  invoiceId: string;
  amount: string;
  currencyCode: string;
  method: PaymentMethod;
  reference: string | null;
  receivedAt: string;
  createdAt: string;
  status: PaymentRecordStatus;
  voidedAt: string | null;
  notes?: string | null;
  recordedBy?: PaymentActor;
  voidReason?: string | null;
  voidedBy?: PaymentActor | null;
}

export interface PaymentSummary {
  invoiceTotal: string;
  amountPaid: string;
  balanceDue: string;
  paymentStatus: InvoicePaymentStatus;
  currencyCode: string;
}

export interface PaymentPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaymentHistoryResponse {
  data: PaymentRecord[];
  summary: PaymentSummary;
  meta: PaymentPaginationMeta;
}

export interface PaymentListQuery {
  page?: number;
  limit?: number;
}

export interface RecordPaymentRequest {
  amount: string;
  method: PaymentMethod;
  reference?: string | null;
  notes?: string | null;
  receivedAt?: string;
}

export interface VoidPaymentRequest {
  reason: string;
}

export interface PaymentMutationResponse {
  payment: PaymentRecord;
  summary: PaymentSummary;
}

export type PaymentApiRequest = <T>(
  path: string,
  options?: Omit<ApiRequestOptions, "token">,
) => Promise<T>;

const PAYMENT_METHODS: readonly PaymentMethod[] = [
  "CASH",
  "CARD",
  "BANK_TRANSFER",
  "MOBILE_WALLET",
  "OTHER",
];
const INVOICE_PAYMENT_STATUSES: readonly InvoicePaymentStatus[] = [
  "UNPAID",
  "PARTIALLY_PAID",
  "PAID",
];
const PAYMENT_RECORD_STATUSES: readonly PaymentRecordStatus[] = [
  "ACTIVE",
  "VOIDED",
];

function invalidResponse(message: string): never {
  throw new ApiError(message, 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseActor(value: unknown, field: string): PaymentActor {
  if (
    !isRecord(value) ||
    typeof value.userId !== "string" ||
    typeof value.name !== "string"
  ) {
    return invalidResponse(`The server returned an invalid payment ${field}.`);
  }
  return { userId: value.userId, name: value.name };
}

function parsePaymentRecord(value: unknown): PaymentRecord {
  if (!isRecord(value)) {
    return invalidResponse("The server returned an invalid payment record.");
  }

  if (
    typeof value.id !== "string" ||
    typeof value.invoiceId !== "string" ||
    typeof value.amount !== "string" ||
    typeof value.currencyCode !== "string" ||
    typeof value.method !== "string" ||
    !PAYMENT_METHODS.includes(value.method as PaymentMethod) ||
    (typeof value.reference !== "string" && value.reference !== null) ||
    typeof value.receivedAt !== "string" ||
    typeof value.createdAt !== "string" ||
    typeof value.status !== "string" ||
    !PAYMENT_RECORD_STATUSES.includes(value.status as PaymentRecordStatus) ||
    (typeof value.voidedAt !== "string" && value.voidedAt !== null)
  ) {
    return invalidResponse("The server returned an invalid payment record.");
  }

  const payment: PaymentRecord = {
    id: value.id,
    invoiceId: value.invoiceId,
    amount: value.amount,
    currencyCode: value.currencyCode,
    method: value.method as PaymentMethod,
    reference: value.reference,
    receivedAt: value.receivedAt,
    createdAt: value.createdAt,
    status: value.status as PaymentRecordStatus,
    voidedAt: value.voidedAt,
  };

  if ("notes" in value) {
    if (typeof value.notes !== "string" && value.notes !== null) {
      return invalidResponse("The server returned invalid payment notes.");
    }
    payment.notes = value.notes;
  }
  if ("recordedBy" in value) {
    payment.recordedBy = parseActor(value.recordedBy, "recorded-by actor");
  }
  if ("voidReason" in value) {
    if (typeof value.voidReason !== "string" && value.voidReason !== null) {
      return invalidResponse(
        "The server returned an invalid payment void reason.",
      );
    }
    payment.voidReason = value.voidReason;
  }
  if ("voidedBy" in value) {
    payment.voidedBy =
      value.voidedBy === null
        ? null
        : parseActor(value.voidedBy, "voiding actor");
  }

  return payment;
}

function parsePaymentSummary(value: unknown): PaymentSummary {
  if (!isRecord(value)) {
    return invalidResponse("The server returned an invalid payment summary.");
  }
  if (
    typeof value.invoiceTotal !== "string" ||
    typeof value.amountPaid !== "string" ||
    typeof value.balanceDue !== "string" ||
    typeof value.paymentStatus !== "string" ||
    !INVOICE_PAYMENT_STATUSES.includes(
      value.paymentStatus as InvoicePaymentStatus,
    ) ||
    typeof value.currencyCode !== "string"
  ) {
    return invalidResponse("The server returned an invalid payment summary.");
  }
  return {
    invoiceTotal: value.invoiceTotal,
    amountPaid: value.amountPaid,
    balanceDue: value.balanceDue,
    paymentStatus: value.paymentStatus as InvoicePaymentStatus,
    currencyCode: value.currencyCode,
  };
}

function parsePaginationMeta(value: unknown): PaymentPaginationMeta {
  if (
    !isRecord(value) ||
    !Number.isInteger(value.page) ||
    !Number.isInteger(value.limit) ||
    !Number.isInteger(value.total) ||
    !Number.isInteger(value.totalPages)
  ) {
    return invalidResponse(
      "The server returned invalid payment pagination data.",
    );
  }
  return {
    page: value.page as number,
    limit: value.limit as number,
    total: value.total as number,
    totalPages: value.totalPages as number,
  };
}

function parsePaymentHistory(value: unknown): PaymentHistoryResponse {
  if (!isRecord(value) || !Array.isArray(value.data)) {
    return invalidResponse("The server returned an invalid payment history.");
  }
  return {
    data: value.data.map(parsePaymentRecord),
    summary: parsePaymentSummary(value.summary),
    meta: parsePaginationMeta(value.meta),
  };
}

function parseMutationResponse(value: unknown): PaymentMutationResponse {
  if (!isRecord(value)) {
    return invalidResponse("The server returned an invalid payment response.");
  }
  return {
    payment: parsePaymentRecord(value.payment),
    summary: parsePaymentSummary(value.summary),
  };
}

function invoicePaymentsPath(shopId: string, invoiceId: string): string {
  return `/shops/${encodeURIComponent(shopId)}/invoices/${encodeURIComponent(invoiceId)}/payments`;
}

export async function listInvoicePayments(
  request: PaymentApiRequest,
  shopId: string,
  invoiceId: string,
  query: PaymentListQuery = {},
): Promise<PaymentHistoryResponse> {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  if (!Number.isInteger(page) || page < 1) {
    throw new Error("Page must be a positive integer.");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("Page size must be between 1 and 100.");
  }

  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  const result = await request<unknown>(
    `${invoicePaymentsPath(shopId, invoiceId)}?${params.toString()}`,
  );
  return parsePaymentHistory(result);
}

export async function recordInvoicePayment(
  request: PaymentApiRequest,
  shopId: string,
  invoiceId: string,
  input: RecordPaymentRequest,
): Promise<PaymentMutationResponse> {
  const result = await request<unknown>(
    invoicePaymentsPath(shopId, invoiceId),
    {
      method: "POST",
      body: input,
    },
  );
  return parseMutationResponse(result);
}

export async function voidPayment(
  request: PaymentApiRequest,
  shopId: string,
  paymentId: string,
  input: VoidPaymentRequest,
): Promise<PaymentMutationResponse> {
  const path = `/shops/${encodeURIComponent(shopId)}/payments/${encodeURIComponent(paymentId)}/void`;
  const result = await request<unknown>(path, { method: "POST", body: input });
  return parseMutationResponse(result);
}
