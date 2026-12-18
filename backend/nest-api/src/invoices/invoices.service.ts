import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EstimateStatus, Prisma, ShopRole } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { assertShopPermission, SHOP_PERMISSIONS } from '../auth/rbac/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { ListInvoicesDto } from './dto/list-invoices.dto';

const INVOICE_SELECT = {
  id: true,
  invoiceNumber: true,
  shopId: true,
  repairTicketId: true,
  estimateId: true,
  estimateRevision: true,
  currencyCode: true,
  subtotal: true,
  discount: true,
  tax: true,
  total: true,
  createdAt: true,
  items: {
    select: {
      id: true,
      type: true,
      description: true,
      quantity: true,
      unitPrice: true,
      total: true,
    },
    orderBy: { id: 'asc' as const },
  },
} as const;

@Injectable()
export class InvoicesService {
  constructor(private readonly prisma: PrismaService) {}

  async createFromEstimate(userId: string, shopId: string, estimateId: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await assertShopPermission(
          tx,
          userId,
          shopId,
          SHOP_PERMISSIONS.INVOICES_CREATE,
        );
        const estimate = await tx.estimate.findFirst({
          where: { id: estimateId, shopId },
          select: {
            id: true,
            shopId: true,
            repairTicketId: true,
            revision: true,
            status: true,
            currencyCode: true,
            subtotal: true,
            discount: true,
            tax: true,
            total: true,
            items: {
              select: {
                type: true,
                description: true,
                quantity: true,
                unitPrice: true,
                total: true,
              },
              orderBy: { createdAt: 'asc' },
            },
          },
        });
        if (!estimate) throw new NotFoundException('Estimate not found.');
        if (estimate.status !== EstimateStatus.APPROVED) {
          throw new ConflictException(
            'Only APPROVED estimates can be invoiced.',
          );
        }

        return tx.invoice.create({
          data: {
            invoiceNumber: `INV-${randomUUID().toUpperCase()}`,
            shopId: estimate.shopId,
            repairTicketId: estimate.repairTicketId,
            estimateId: estimate.id,
            estimateRevision: estimate.revision,
            currencyCode: 'PKR',
            subtotal: estimate.subtotal,
            discount: estimate.discount,
            tax: estimate.tax,
            total: estimate.total,
            items: {
              create: estimate.items.map((item) => ({
                type: item.type,
                description: item.description,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                total: item.total,
              })),
            },
          },
          select: INVOICE_SELECT,
        });
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException(
          'An invoice already exists for this estimate.',
        );
      }
      throw error;
    }
  }

  async findAll(userId: string, shopId: string, query: ListInvoicesDto) {
    return this.prisma.$transaction(async (tx) => {
      const { role } = await assertShopPermission(
        tx,
        userId,
        shopId,
        SHOP_PERMISSIONS.INVOICES_READ,
      );
      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const where: Prisma.InvoiceWhereInput = {
        shopId,
        ...(query.repairTicketId
          ? { repairTicketId: query.repairTicketId }
          : {}),
      };
      const [data, total] = await Promise.all([
        tx.invoice.findMany({
          where,
          select: INVOICE_SELECT,
          orderBy: [{ createdAt: 'desc' }, { invoiceNumber: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        tx.invoice.count({ where }),
      ]);
      const invoices = await this.withPaymentSummaries(tx, shopId, role, data);
      return {
        data: invoices,
        meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
      };
    });
  }

  async findOne(userId: string, shopId: string, invoiceId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { role } = await assertShopPermission(
        tx,
        userId,
        shopId,
        SHOP_PERMISSIONS.INVOICES_READ,
      );
      const invoice = await tx.invoice.findFirst({
        where: { id: invoiceId, shopId },
        select: INVOICE_SELECT,
      });
      if (!invoice) throw new NotFoundException('Invoice not found.');
      const [withSummary] = await this.withPaymentSummaries(tx, shopId, role, [
        invoice,
      ]);
      return withSummary;
    });
  }

  private async withPaymentSummaries<
    T extends { id: string; total: Prisma.Decimal; currencyCode: string },
  >(
    tx: Prisma.TransactionClient,
    shopId: string,
    role: ShopRole,
    invoices: T[],
  ) {
    if (
      invoices.length === 0 ||
      (role !== ShopRole.OWNER && role !== ShopRole.TECHNICIAN)
    )
      return invoices;

    const totals = await tx.payment.groupBy({
      by: ['invoiceId'],
      where: {
        shopId,
        invoiceId: { in: invoices.map((invoice) => invoice.id) },
        voidedAt: null,
      },
      _sum: { amount: true },
    });
    const amountsPaid = new Map(
      totals.map((row) => [
        row.invoiceId,
        row._sum.amount ?? new Prisma.Decimal(0),
      ]),
    );

    return invoices.map((invoice) => {
      const amountPaid = amountsPaid.get(invoice.id) ?? new Prisma.Decimal(0);
      const balanceDue = invoice.total.minus(amountPaid);
      const paymentStatus = amountPaid.isZero()
        ? 'UNPAID'
        : balanceDue.isZero()
          ? 'PAID'
          : 'PARTIALLY_PAID';
      return {
        ...invoice,
        amountPaid: amountPaid.toFixed(2),
        balanceDue: balanceDue.toFixed(2),
        paymentStatus,
      };
    });
  }

  private isUniqueConstraintError(
    error: unknown,
  ): error is Prisma.PrismaClientKnownRequestError {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }
}
