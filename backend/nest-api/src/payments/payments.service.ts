import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PaymentMethod, Prisma, ShopRole } from '@prisma/client';
import {
  assertRolePermission,
  SHOP_PERMISSIONS,
} from '../auth/rbac/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { ListPaymentsDto } from './dto/list-payments.dto';
import { VoidPaymentDto } from './dto/void-payment.dto';

const PAYMENT_SELECT = {
  id: true,
  invoiceId: true,
  shopId: true,
  amount: true,
  method: true,
  reference: true,
  notes: true,
  receivedAt: true,
  createdAt: true,
  recordedByUserId: true,
  recordedByName: true,
  voidedAt: true,
  voidReason: true,
  voidedByUserId: true,
  voidedByName: true,
} as const;

const MAX_PAYMENT_AMOUNT = new Prisma.Decimal('9999999999.99');
const AMOUNT_PATTERN = /^(?=.*[1-9])(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/;

type InvoiceAmounts = {
  total: Prisma.Decimal;
  amountPaid: Prisma.Decimal;
  balanceDue: Prisma.Decimal;
  paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
  currencyCode: string;
};

@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAllForInvoice(
    userId: string,
    shopId: string,
    invoiceId: string,
    query: ListPaymentsDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const membership = await this.assertPaymentMembership(tx, userId, shopId);
      const invoice = await tx.invoice.findFirst({
        where: { id: invoiceId, shopId },
        select: { id: true, total: true, currencyCode: true },
      });
      if (!invoice) throw new NotFoundException('Invoice not found.');

      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const where = { invoiceId, shopId };
      const [payments, total, aggregate] = await Promise.all([
        tx.payment.findMany({
          where,
          select: PAYMENT_SELECT,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        tx.payment.count({ where }),
        tx.payment.aggregate({
          where: { ...where, voidedAt: null },
          _sum: { amount: true },
        }),
      ]);
      const summary = this.summary(
        invoice.total,
        aggregate._sum.amount ?? new Prisma.Decimal(0),
        invoice.currencyCode,
      );

      return {
        data: payments.map((payment) =>
          this.presentPayment(payment, membership.role, invoice.currencyCode),
        ),
        summary: this.presentSummary(summary),
        meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
      };
    });
  }

  async create(
    userId: string,
    shopId: string,
    invoiceId: string,
    dto: CreatePaymentDto,
  ) {
    const amount = this.parseAmount(dto.amount);
    const receivedAt = dto.receivedAt ? new Date(dto.receivedAt) : undefined;
    if (
      receivedAt &&
      (!Number.isFinite(receivedAt.getTime()) ||
        receivedAt.getTime() > Date.now())
    ) {
      throw new BadRequestException(
        'receivedAt must be a valid date-time that is not in the future.',
      );
    }

    return this.prisma.$transaction(
      async (tx) => {
        const membership = await this.assertPaymentMembership(
          tx,
          userId,
          shopId,
        );
        this.assertPaymentPermission(
          membership.role,
          SHOP_PERMISSIONS.PAYMENTS_RECORD,
        );

        const lockedInvoice = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "Invoice"
        WHERE "id" = ${invoiceId} AND "shopId" = ${shopId}
        FOR UPDATE
      `;
        if (lockedInvoice.length === 0)
          throw new NotFoundException('Invoice not found.');

        const invoice = await tx.invoice.findFirst({
          where: { id: invoiceId, shopId },
          select: { id: true, total: true, currencyCode: true },
        });
        if (!invoice) throw new NotFoundException('Invoice not found.');

        const aggregate = await tx.payment.aggregate({
          where: { invoiceId, shopId, voidedAt: null },
          _sum: { amount: true },
        });
        const amountPaid = aggregate._sum.amount ?? new Prisma.Decimal(0);
        const balanceDue = invoice.total.minus(amountPaid);
        if (amount.gt(balanceDue)) {
          throw new ConflictException(
            'Payment exceeds the invoice balance due.',
          );
        }

        const payment = await tx.payment.create({
          data: {
            invoiceId,
            shopId,
            amount,
            method: dto.method as PaymentMethod,
            reference: dto.reference ?? null,
            notes: dto.notes ?? null,
            ...(receivedAt ? { receivedAt } : {}),
            recordedByUserId: userId,
            recordedByName: membership.user.name,
          },
          select: PAYMENT_SELECT,
        });
        const summary = this.summary(
          invoice.total,
          amountPaid.plus(amount),
          invoice.currencyCode,
        );

        return {
          payment: this.presentPayment(
            payment,
            membership.role,
            invoice.currencyCode,
          ),
          summary: this.presentSummary(summary),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async voidPayment(
    userId: string,
    shopId: string,
    paymentId: string,
    dto: VoidPaymentDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const membership = await this.assertPaymentMembership(tx, userId, shopId);
      this.assertPaymentPermission(
        membership.role,
        SHOP_PERMISSIONS.PAYMENTS_VOID,
      );

      const lockedPayment = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "Payment"
        WHERE "id" = ${paymentId} AND "shopId" = ${shopId}
        FOR UPDATE
      `;
      if (lockedPayment.length === 0)
        throw new NotFoundException('Payment not found.');

      const existing = await tx.payment.findFirst({
        where: { id: paymentId, shopId },
        select: {
          id: true,
          invoiceId: true,
          amount: true,
          voidedAt: true,
          invoice: { select: { total: true, currencyCode: true } },
        },
      });
      if (!existing) throw new NotFoundException('Payment not found.');
      if (existing.voidedAt)
        throw new ConflictException('Payment has already been voided.');

      const voidReason = dto.reason.trim();
      if (!voidReason)
        throw new BadRequestException('A void reason is required.');
      const voidedAt = new Date();
      const updated = await tx.payment.update({
        where: { id: paymentId },
        data: {
          voidedAt,
          voidReason,
          voidedByUserId: userId,
          voidedByName: membership.user.name,
        },
        select: PAYMENT_SELECT,
      });
      const aggregate = await tx.payment.aggregate({
        where: { invoiceId: existing.invoiceId, shopId, voidedAt: null },
        _sum: { amount: true },
      });
      const summary = this.summary(
        existing.invoice.total,
        aggregate._sum.amount ?? new Prisma.Decimal(0),
        existing.invoice.currencyCode,
      );

      return {
        payment: this.presentPayment(
          updated,
          membership.role,
          existing.invoice.currencyCode,
        ),
        summary: this.presentSummary(summary),
      };
    });
  }

  private async assertPaymentMembership(
    tx: Prisma.TransactionClient,
    userId: string,
    shopId: string,
  ) {
    const membership = await tx.shopMember.findFirst({
      where: {
        userId,
        shopId,
        user: { isActive: true },
        shop: { isActive: true },
      },
      select: { role: true, user: { select: { id: true, name: true } } },
    });
    if (!membership) throw new NotFoundException('Shop not found.');
    assertRolePermission(
      membership.role,
      SHOP_PERMISSIONS.PAYMENTS_READ,
      'You do not have permission to access shop payments.',
    );
    return membership;
  }

  private assertPaymentPermission(
    role: ShopRole,
    permission:
      | typeof SHOP_PERMISSIONS.PAYMENTS_RECORD
      | typeof SHOP_PERMISSIONS.PAYMENTS_VOID,
  ) {
    assertRolePermission(
      role,
      permission,
      'Only a shop owner can record or void payments.',
    );
  }

  private parseAmount(value: string) {
    if (typeof value !== 'string' || !AMOUNT_PATTERN.test(value)) {
      throw new BadRequestException(
        'Amount must be a decimal string with at most two decimal places.',
      );
    }
    const amount = new Prisma.Decimal(value);
    if (!amount.gt(0) || amount.gt(MAX_PAYMENT_AMOUNT)) {
      throw new BadRequestException(
        'Amount must be greater than zero and within the supported currency range.',
      );
    }
    return amount;
  }

  private summary(
    total: Prisma.Decimal,
    amountPaid: Prisma.Decimal,
    currencyCode: string,
  ): InvoiceAmounts {
    const balanceDue = total.minus(amountPaid);
    const paymentStatus = amountPaid.isZero()
      ? 'UNPAID'
      : balanceDue.isZero()
        ? 'PAID'
        : 'PARTIALLY_PAID';
    return { total, amountPaid, balanceDue, paymentStatus, currencyCode };
  }

  private presentSummary(summary: InvoiceAmounts) {
    return {
      invoiceTotal: summary.total.toFixed(2),
      amountPaid: summary.amountPaid.toFixed(2),
      balanceDue: summary.balanceDue.toFixed(2),
      paymentStatus: summary.paymentStatus,
      currencyCode: summary.currencyCode,
    };
  }

  private presentPayment(
    payment: Prisma.PaymentGetPayload<{ select: typeof PAYMENT_SELECT }>,
    role: ShopRole,
    currencyCode: string,
  ) {
    const base = {
      id: payment.id,
      invoiceId: payment.invoiceId,
      amount: payment.amount.toFixed(2),
      currencyCode,
      method: payment.method,
      reference: payment.reference,
      receivedAt: payment.receivedAt,
      createdAt: payment.createdAt,
      status: payment.voidedAt ? 'VOIDED' : 'ACTIVE',
      voidedAt: payment.voidedAt,
    };
    if (role === ShopRole.TECHNICIAN) return base;
    return {
      ...base,
      notes: payment.notes,
      recordedBy: {
        userId: payment.recordedByUserId,
        name: payment.recordedByName,
      },
      voidReason: payment.voidReason,
      voidedBy: payment.voidedByUserId
        ? { userId: payment.voidedByUserId, name: payment.voidedByName }
        : null,
    };
  }
}
