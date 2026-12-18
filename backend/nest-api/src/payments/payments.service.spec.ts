import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import { PaymentMethod, Prisma, ShopRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService } from './payments.service';

describe('PaymentsService', () => {
  let service: PaymentsService;
  let tx: any;
  let prisma: any;
  const invoice = {
    id: 'invoice_1',
    total: new Prisma.Decimal('100.00'),
    currencyCode: 'PKR',
  };
  const membership = {
    role: ShopRole.OWNER,
    user: { id: 'user_1', name: 'Shop Owner' },
  };

  const paymentRecord = (data: any = {}) => ({
    id: 'payment_1',
    invoiceId: 'invoice_1',
    shopId: 'shop_1',
    amount: new Prisma.Decimal('25.00'),
    method: PaymentMethod.CASH,
    reference: null,
    notes: null,
    receivedAt: new Date('2026-12-10T10:00:00.000Z'),
    createdAt: new Date('2026-12-10T10:00:00.000Z'),
    recordedByUserId: 'user_1',
    recordedByName: 'Shop Owner',
    voidedAt: null,
    voidReason: null,
    voidedByUserId: null,
    voidedByName: null,
    ...data,
  });

  beforeEach(() => {
    tx = {
      shopMember: { findFirst: jest.fn().mockResolvedValue(membership) },
      invoice: { findFirst: jest.fn().mockResolvedValue(invoice) },
      payment: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
        create: jest
          .fn()
          .mockImplementation(async ({ data }: any) => paymentRecord(data)),
        update: jest.fn().mockImplementation(async ({ data }: any) =>
          paymentRecord({
            ...data,
            voidedAt: data.voidedAt,
          }),
        ),
      },
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'invoice_1' }]),
    };
    prisma = {
      $transaction: jest.fn(
        async (callback: (transaction: unknown) => unknown) => callback(tx),
      ),
    };
    service = new PaymentsService(prisma as PrismaService);
  });

  it('records a partial payment using Decimal and returns the updated summary and audit snapshot', async () => {
    const result = await service.create('user_1', 'shop_1', 'invoice_1', {
      amount: '25.25',
      method: PaymentMethod.CASH,
      reference: 'RCPT-1',
      notes: 'Cash received',
    });

    expect(tx.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: new Prisma.Decimal('25.25'),
          invoiceId: 'invoice_1',
          shopId: 'shop_1',
          recordedByUserId: 'user_1',
          recordedByName: 'Shop Owner',
          reference: 'RCPT-1',
          notes: 'Cash received',
        }),
      }),
    );
    expect(result.summary).toEqual({
      invoiceTotal: '100.00',
      amountPaid: '25.25',
      balanceDue: '74.75',
      paymentStatus: 'PARTIALLY_PAID',
      currencyCode: 'PKR',
    });
    expect(result.payment).toMatchObject({
      currencyCode: 'PKR',
      status: 'ACTIVE',
      recordedBy: { userId: 'user_1', name: 'Shop Owner' },
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.payment.aggregate.mock.invocationCallOrder[0],
    );
  });

  it('accepts an exact payment and reports PAID', async () => {
    tx.payment.aggregate.mockResolvedValueOnce({
      _sum: { amount: new Prisma.Decimal('0') },
    });
    const result = await service.create('user_1', 'shop_1', 'invoice_1', {
      amount: '100.00',
      method: PaymentMethod.BANK_TRANSFER,
    });
    expect(result.summary).toMatchObject({
      amountPaid: '100.00',
      balanceDue: '0.00',
      paymentStatus: 'PAID',
    });
  });

  it('rejects overpayments before creating a record', async () => {
    tx.payment.aggregate.mockResolvedValueOnce({
      _sum: { amount: new Prisma.Decimal('80.00') },
    });
    await expect(
      service.create('user_1', 'shop_1', 'invoice_1', {
        amount: '20.01',
        method: PaymentMethod.CARD,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.payment.create).not.toHaveBeenCalled();
  });

  it.each(['0', '-1.00', '1.001', '10000000000', '1e2'])(
    'rejects invalid amount %s without opening a transaction',
    async (amount) => {
      await expect(
        service.create('user_1', 'shop_1', 'invoice_1', {
          amount,
          method: PaymentMethod.CASH,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('rejects future receivedAt values', async () => {
    await expect(
      service.create('user_1', 'shop_1', 'invoice_1', {
        amount: '1.00',
        method: PaymentMethod.CASH,
        receivedAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([ShopRole.ADMIN, ShopRole.MANAGER, ShopRole.RECEPTIONIST])(
    'denies payment access to %s',
    async (role) => {
      tx.shopMember.findFirst.mockResolvedValueOnce({ ...membership, role });
      await expect(
        service.findAllForInvoice('user_1', 'shop_1', 'invoice_1', {}),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(tx.invoice.findFirst).not.toHaveBeenCalled();
    },
  );

  it('allows technicians to view history but omits internal notes and actor snapshots', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce({
      ...membership,
      role: ShopRole.TECHNICIAN,
    });
    tx.payment.findMany.mockResolvedValueOnce([
      paymentRecord({
        notes: 'PRIVATE NOTE',
        recordedByName: 'Private actor',
        recordedByUserId: 'private-user',
      }),
    ]);
    tx.payment.aggregate.mockResolvedValueOnce({
      _sum: { amount: new Prisma.Decimal('25.00') },
    });

    const result = await service.findAllForInvoice(
      'user_1',
      'shop_1',
      'invoice_1',
      {},
    );
    expect(result.summary).toMatchObject({
      amountPaid: '25.00',
      balanceDue: '75.00',
    });
    expect(result.data[0]).toMatchObject({ amount: '25.00', status: 'ACTIVE' });
    expect(result.data[0]).not.toHaveProperty('notes');
    expect(result.data[0]).not.toHaveProperty('recordedBy');
    expect(result.data[0]).not.toHaveProperty('voidReason');
  });

  it('forbids technicians from recording or voiding payments', async () => {
    tx.shopMember.findFirst.mockResolvedValue({
      ...membership,
      role: ShopRole.TECHNICIAN,
    });
    await expect(
      service.create('user_1', 'shop_1', 'invoice_1', {
        amount: '1.00',
        method: PaymentMethod.CASH,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.voidPayment('user_1', 'shop_1', 'payment_1', {
        reason: 'Correction',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('hides shops without active membership and scopes missing invoices to the requested shop', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.findAllForInvoice('user_1', 'shop_b', 'invoice_a', {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.invoice.findFirst).not.toHaveBeenCalled();

    tx.shopMember.findFirst.mockResolvedValueOnce(membership);
    tx.invoice.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.findAllForInvoice('user_1', 'shop_1', 'invoice_other_shop', {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.invoice.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'invoice_other_shop', shopId: 'shop_1' },
      }),
    );
  });

  it('returns paginated payment history and a summary excluding voided amounts', async () => {
    tx.payment.findMany.mockResolvedValueOnce([paymentRecord()]);
    tx.payment.count.mockResolvedValueOnce(25);
    tx.payment.aggregate.mockResolvedValueOnce({
      _sum: { amount: new Prisma.Decimal('25.00') },
    });

    const result = await service.findAllForInvoice(
      'user_1',
      'shop_1',
      'invoice_1',
      { page: 2, limit: 10 },
    );
    expect(result.meta).toEqual({
      page: 2,
      limit: 10,
      total: 25,
      totalPages: 3,
    });
    expect(tx.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { invoiceId: 'invoice_1', shopId: 'shop_1' },
        skip: 10,
        take: 10,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
  });

  it('voids a payment once, records the authenticated actor, and recomputes the balance', async () => {
    tx.payment.findFirst.mockResolvedValueOnce({
      id: 'payment_1',
      invoiceId: 'invoice_1',
      amount: new Prisma.Decimal('25.00'),
      voidedAt: null,
      invoice,
    });
    tx.payment.aggregate.mockResolvedValueOnce({
      _sum: { amount: new Prisma.Decimal('0') },
    });

    const result = await service.voidPayment('user_1', 'shop_1', 'payment_1', {
      reason: 'Recorded on the wrong invoice',
    });
    expect(tx.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'payment_1' },
        data: expect.objectContaining({
          voidReason: 'Recorded on the wrong invoice',
          voidedByUserId: 'user_1',
          voidedByName: 'Shop Owner',
        }),
      }),
    );
    expect(result.payment.status).toBe('VOIDED');
    expect(result.summary).toMatchObject({
      amountPaid: '0.00',
      balanceDue: '100.00',
      paymentStatus: 'UNPAID',
    });
  });

  it('rejects a second void and does not update the already voided record', async () => {
    tx.payment.findFirst.mockResolvedValueOnce({
      id: 'payment_1',
      invoiceId: 'invoice_1',
      amount: new Prisma.Decimal('25.00'),
      voidedAt: new Date(),
      invoice,
    });
    await expect(
      service.voidPayment('user_1', 'shop_1', 'payment_1', { reason: 'Again' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it('serializes concurrent payment attempts on the invoice row before summing payments', async () => {
    let paid = new Prisma.Decimal(0);
    let lockTail = Promise.resolve();
    const mockPrisma: any = {
      $transaction: jest.fn(
        async (callback: (transaction: unknown) => unknown) => {
          let releaseLock: (() => void) | undefined;
          const requestTx = {
            ...tx,
            $queryRaw: jest.fn(async () => {
              const previousLock = lockTail;
              let release!: () => void;
              lockTail = new Promise<void>((resolve) => {
                release = resolve;
              });
              await previousLock;
              releaseLock = release;
              return [{ id: 'invoice_1' }];
            }),
            payment: {
              ...tx.payment,
              aggregate: jest.fn(async () => ({ _sum: { amount: paid } })),
              create: jest.fn(async ({ data }: any) => {
                paid = paid.plus(data.amount);
                return paymentRecord({ ...data, amount: data.amount });
              }),
            },
          };
          try {
            return await callback(requestTx);
          } finally {
            releaseLock?.();
          }
        },
      ),
    };
    const concurrentService = new PaymentsService(mockPrisma as PrismaService);
    const outcomes = await Promise.allSettled([
      concurrentService.create('user_1', 'shop_1', 'invoice_1', {
        amount: '70.00',
        method: PaymentMethod.CASH,
      }),
      concurrentService.create('user_1', 'shop_1', 'invoice_1', {
        amount: '40.00',
        method: PaymentMethod.CARD,
      }),
    ]);

    expect(
      outcomes.filter((outcome) => outcome.status === 'fulfilled'),
    ).toHaveLength(1);
    const rejection = outcomes.find(
      (outcome) => outcome.status === 'rejected',
    ) as PromiseRejectedResult;
    expect(rejection.reason).toBeInstanceOf(ConflictException);
    expect(paid.toFixed(2)).toBe('70.00');
  });
});
