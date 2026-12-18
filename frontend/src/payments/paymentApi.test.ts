
import { describe, expect, it } from "vitest";
import { ApiError, type ApiRequestOptions } from "../lib/api";
import {
  listInvoicePayments,
  recordInvoicePayment,
  voidPayment,
  type PaymentApiRequest,
  type PaymentHistoryResponse,
  type PaymentMutationResponse,
  type PaymentRecord,
  type PaymentSummary,
} from "./paymentApi";

const ownerPayment: PaymentRecord = {
  id: "payment-1",
  invoiceId: "invoice-1",
  amount: "40.00",
  currencyCode: "PKR",
  method: "CASH",
  reference: "cash-desk-1",
  receivedAt: "2026-12-11T10:00:00.000Z",
  createdAt: "2026-12-11T10:00:00.000Z",
  status: "ACTIVE",
  voidedAt: null,
  notes: "Internal note",
  recordedBy: { userId: "owner-1", name: "Shop owner" },
  voidReason: null,
  voidedBy: null,
};

const technicianPayment: PaymentRecord = {
  id: "payment-1",
  invoiceId: "invoice-1",
  amount: "40.00",
  currencyCode: "PKR",
  method: "CASH",
  reference: "cash-desk-1",
  receivedAt: "2026-12-11T10:00:00.000Z",
  createdAt: "2026-12-11T10:00:00.000Z",
  status: "ACTIVE",
  voidedAt: null,
};

const summary: PaymentSummary = {
  invoiceTotal: "100.00",
  amountPaid: "40.00",
  balanceDue: "60.00",
  paymentStatus: "PARTIALLY_PAID",
  currencyCode: "PKR",
};

function mockRequest(response: unknown, failure?: Error) {
  const calls: Array<{
    path: string;
    options?: Omit<ApiRequestOptions, "token">;
  }> = [];

  const request: PaymentApiRequest = async <T>(
    path: string,
    options?: Omit<ApiRequestOptions, "token">,
  ): Promise<T> => {
    calls.push({ path, options });

    if (failure) {
      throw failure;
    }

    return response as T;
  };

  return { request, calls };
}

describe("paymentApi", () => {
  it("requests paginated payment history with URL-encoded path parameters", async () => {
    const response: PaymentHistoryResponse = {
      data: [ownerPayment],
      summary,
      meta: { page: 3, limit: 7, total: 15, totalPages: 3 },
    };

    const { request, calls } = mockRequest(response);

    const result = await listInvoicePayments(
      request,
      "shop/1",
      "invoice?1",
      {
        page: 3,
        limit: 7,
      },
    );

    expect(calls).toEqual([
      {
        path: "/shops/shop%2F1/invoices/invoice%3F1/payments?page=3&limit=7",
        options: undefined,
      },
    ]);

    expect(result).toMatchObject({ summary, meta: response.meta });
    expect(result.data[0].notes).toBe("Internal note");
    expect(result.data[0].recordedBy).toEqual({
      userId: "owner-1",
      name: "Shop owner",
    });
  });

  it("supports TECHNICIAN history without OWNER-only fields", async () => {
    const { request } = mockRequest({
      data: [technicianPayment],
      summary,
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });

    const result = await listInvoicePayments(
      request,
      "shop-1",
      "invoice-1",
    );

    expect(result.data[0]).toMatchObject({
      amount: "40.00",
      method: "CASH",
      status: "ACTIVE",
    });

    expect(result.data[0]).not.toHaveProperty("notes");
    expect(result.data[0]).not.toHaveProperty("recordedBy");
    expect(result.data[0]).not.toHaveProperty("voidReason");
    expect(result.data[0]).not.toHaveProperty("voidedBy");
  });

  it("posts record-payment fields unchanged and preserves decimal strings", async () => {
    const response: PaymentMutationResponse = {
      payment: ownerPayment,
      summary,
    };

    const { request, calls } = mockRequest(response);

    const input = {
      amount: "9999999999.99",
      method: "BANK_TRANSFER" as const,
      reference: "  bank ref  ",
      notes: "  transfer details  ",
      receivedAt: "2026-12-11T10:00:00.000Z",
    };

    const result = await recordInvoicePayment(
      request,
      "shop/1",
      "invoice?1",
      input,
    );

    expect(calls).toEqual([
      {
        path: "/shops/shop%2F1/invoices/invoice%3F1/payments",
        options: { method: "POST", body: input },
      },
    ]);

    expect(typeof (calls[0].options?.body as typeof input).amount).toBe(
      "string",
    );
    expect(result.payment.amount).toBe("40.00");
    expect(result.summary.balanceDue).toBe("60.00");
  });

  it("posts a required void reason to the encoded payment path", async () => {
    const response: PaymentMutationResponse = {
      payment: {
        ...ownerPayment,
        status: "VOIDED",
        voidedAt: "2026-12-11T11:00:00.000Z",
      },
      summary: {
        ...summary,
        amountPaid: "0.00",
        balanceDue: "100.00",
        paymentStatus: "UNPAID",
      },
    };

    const { request, calls } = mockRequest(response);
    const input = { reason: "Incorrect invoice" };

    const result = await voidPayment(
      request,
      "shop/1",
      "payment/1",
      input,
    );

    expect(calls).toEqual([
      {
        path: "/shops/shop%2F1/payments/payment%2F1/void",
        options: { method: "POST", body: input },
      },
    ]);

    expect(result.payment.status).toBe("VOIDED");
    expect(result.summary.paymentStatus).toBe("UNPAID");
  });

  it("propagates API errors without changing their status or message", async () => {
    const failure = new ApiError(
      "Payment exceeds the invoice balance due.",
      409,
    );

    const { request } = mockRequest(undefined, failure);

    await expect(
      listInvoicePayments(request, "shop-1", "invoice-1"),
    ).rejects.toBe(failure);

    await expect(
      recordInvoicePayment(request, "shop-1", "invoice-1", {
        amount: "1.00",
        method: "CASH",
      }),
    ).rejects.toBe(failure);
  });
});
