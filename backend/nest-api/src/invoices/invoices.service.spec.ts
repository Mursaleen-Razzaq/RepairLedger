import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import {
  EstimateItemType,
  EstimateStatus,
  Prisma,
  ShopRole,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { InvoicesService } from './invoices.service';

describe('InvoicesService', () => {
  let service: InvoicesService;
  let tx: any;
  let prisma: any;
  const approvedEstimate = {
    id: 'estimate_1',
    shopId: 'shop_1',
    repairTicketId: 'repair_1',
    revision: 3,
    status: EstimateStatus.APPROVED,
    currencyCode: 'PKR',
    subtotal: new Prisma.Decimal('1000.00'),
    discount: new Prisma.Decimal('100.00'),
    tax: new Prisma.Decimal('50.00'),
    total: new Prisma.Decimal('950.00'),
    items: [
      {
        type: EstimateItemType.PART,
        description: 'Screen replacement',
        quantity: new Prisma.Decimal('1'),
        unitPrice: new Prisma.Decimal('800.00'),
        total: new Prisma.Decimal('800.00'),
      },
      {
        type: EstimateItemType.LABOR,
        description: 'Repair labor',
        quantity: new Prisma.Decimal('1.25'),
        unitPrice: new Prisma.Decimal('160.00'),
        total: new Prisma.Decimal('200.00'),
      },
    ],
  };

  beforeEach(() => {
    tx = {
      shopMember: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'member_1', role: 'OWNER' }),
      },
      estimate: { findFirst: jest.fn().mockResolvedValue(approvedEstimate) },
      invoice: {
        create: jest
          .fn()
          .mockImplementation(async (args: any) => ({
            id: 'invoice_1',
            ...args.data,
          })),
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
      },
      payment: {
        groupBy: jest.fn().mockResolvedValue([]),
      },
    };
    prisma = {
      $transaction: jest.fn(
        async (callback: (transaction: unknown) => unknown) => callback(tx),
      ),
    };
    service = new InvoicesService(prisma as PrismaService);
  });

  it('creates an invoice from an approved estimate using a complete financial snapshot', async () => {
    await service.createFromEstimate('user_1', 'shop_1', 'estimate_1');

    expect(tx.estimate.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'estimate_1', shopId: 'shop_1' },
      }),
    );
    const create = tx.invoice.create.mock.calls[0][0];
    expect(create.data).toEqual(
      expect.objectContaining({
        shopId: 'shop_1',
        repairTicketId: 'repair_1',
        estimateId: 'estimate_1',
        estimateRevision: 3,
        currencyCode: 'PKR',
        subtotal: new Prisma.Decimal('1000.00'),
        discount: new Prisma.Decimal('100.00'),
        tax: new Prisma.Decimal('50.00'),
        total: new Prisma.Decimal('950.00'),
      }),
    );
    expect(create.data.invoiceNumber).toMatch(/^INV-[0-9A-F-]{36}$/);
    expect(create.data.items.create).toEqual(
      approvedEstimate.items.map(
        ({ type, description, quantity, unitPrice, total }) => ({
          type,
          description,
          quantity,
          unitPrice,
          total,
        }),
      ),
    );
    expect(create.data).not.toHaveProperty('status');
    expect(tx.estimate.update).toBeUndefined();
    expect(tx.estimate.updateMany).toBeUndefined();
  });

  it.each([ShopRole.RECEPTIONIST, ShopRole.TECHNICIAN])(
    'denies invoice creation to %s',
    async (role) => {
      tx.shopMember.findFirst.mockResolvedValueOnce({
        id: 'member_1',
        role,
      });

      await expect(
        service.createFromEstimate('user_1', 'shop_1', 'estimate_1'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(tx.estimate.findFirst).not.toHaveBeenCalled();
      expect(tx.invoice.create).not.toHaveBeenCalled();
    },
  );

  it.each([
    EstimateStatus.DRAFT,
    EstimateStatus.SENT,
    EstimateStatus.REJECTED,
    EstimateStatus.EXPIRED,
  ])('rejects invoice creation from a %s estimate', async (status) => {
    tx.estimate.findFirst.mockResolvedValueOnce({
      ...approvedEstimate,
      status,
    });

    await expect(
      service.createFromEstimate('user_1', 'shop_1', 'estimate_1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.invoice.create).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing or cross-shop estimate without creating an invoice', async () => {
    tx.estimate.findFirst.mockResolvedValueOnce(null);

    await expect(
      service.createFromEstimate('user_a', 'shop_a', 'estimate_b'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.estimate.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'estimate_b', shopId: 'shop_a' },
      }),
    );
    expect(tx.invoice.create).not.toHaveBeenCalled();
  });

  it('denies invoice creation when the user is not an active member of an active shop', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce(null);

    await expect(
      service.createFromEstimate('user_1', 'shop_1', 'estimate_1'),
    ).rejects.toThrow('Shop not found.');
    expect(tx.shopMember.findFirst).toHaveBeenCalledWith({
      where: {
        userId: 'user_1',
        shopId: 'shop_1',
        user: { isActive: true },
        shop: { isActive: true },
      },
      select: { id: true, role: true },
    });
    expect(tx.estimate.findFirst).not.toHaveBeenCalled();
  });

  it('denies invoice list and detail access without membership before querying invoices', async () => {
    tx.shopMember.findFirst.mockResolvedValue(null);

    await expect(service.findAll('user_1', 'shop_1', {})).rejects.toThrow(
      'Shop not found.',
    );
    await expect(
      service.findOne('user_1', 'shop_1', 'invoice_1'),
    ).rejects.toThrow('Shop not found.');

    expect(tx.shopMember.findFirst).toHaveBeenCalledTimes(2);
    expect(tx.invoice.findMany).not.toHaveBeenCalled();
    expect(tx.invoice.findFirst).not.toHaveBeenCalled();
    expect(tx.invoice.count).not.toHaveBeenCalled();
  });

  it.each(['inactive user', 'inactive shop'])(
    'rejects access when the membership query excludes an %s',
    async (_case) => {
      tx.shopMember.findFirst.mockResolvedValueOnce(null);

      await expect(service.findAll('user_1', 'shop_1', {})).rejects.toThrow(
        'Shop not found.',
      );
      expect(tx.shopMember.findFirst).toHaveBeenCalledWith({
        where: {
          userId: 'user_1',
          shopId: 'shop_1',
          user: { isActive: true },
          shop: { isActive: true },
        },
        select: { id: true, role: true },
      });
      expect(tx.invoice.findMany).not.toHaveBeenCalled();
    },
  );

  it('denies cross-shop invoice detail and scopes invoice lists to the authorized shop', async () => {
    await expect(
      service.findOne('user_a', 'shop_a', 'invoice_b'),
    ).rejects.toThrow('Invoice not found.');
    expect(tx.invoice.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'invoice_b', shopId: 'shop_a' },
      }),
    );

    await service.findAll('user_a', 'shop_a', {
      repairTicketId: 'repair_a',
      page: 2,
      limit: 5,
    });
    expect(tx.invoice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { shopId: 'shop_a', repairTicketId: 'repair_a' },
        skip: 5,
        take: 5,
      }),
    );
  });

  it('returns only invoice snapshot fields in detail and excludes related shop records', async () => {
    const detail = {
      id: 'invoice_1',
      invoiceNumber: 'INV-TEST',
      shopId: 'shop_1',
      repairTicketId: 'repair_1',
      estimateId: 'estimate_1',
      estimateRevision: 3,
      currencyCode: 'PKR',
      subtotal: new Prisma.Decimal('1000'),
      discount: new Prisma.Decimal('100'),
      tax: new Prisma.Decimal('50'),
      total: new Prisma.Decimal('950'),
      createdAt: new Date(),
      items: [
        {
          id: 'item_1',
          type: EstimateItemType.PART,
          description: 'Screen',
          quantity: new Prisma.Decimal('1'),
          unitPrice: new Prisma.Decimal('800'),
          total: new Prisma.Decimal('800'),
        },
      ],
    };
    tx.invoice.findFirst.mockResolvedValueOnce(detail);

    await expect(
      service.findOne('user_1', 'shop_1', 'invoice_1'),
    ).resolves.toEqual({
      ...detail,
      amountPaid: '0.00',
      balanceDue: '950.00',
      paymentStatus: 'UNPAID',
    });

    const query = tx.invoice.findFirst.mock.calls[0][0];
    expect(query.where).toEqual({ id: 'invoice_1', shopId: 'shop_1' });
    expect(query.select).toEqual({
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
        orderBy: { id: 'asc' },
      },
    });
    expect(query.select).not.toHaveProperty('shop');
    expect(query.select).not.toHaveProperty('estimate');
    expect(query.select).not.toHaveProperty('repairTicket');
  });

  it('adds derived payment summaries to invoice lists for authorized payment-view roles', async () => {
    tx.invoice.findMany.mockResolvedValueOnce([
      {
        id: 'invoice_1',
        total: new Prisma.Decimal('950.00'),
        currencyCode: 'PKR',
      },
    ]);
    tx.payment.groupBy.mockResolvedValueOnce([
      {
        invoiceId: 'invoice_1',
        _sum: { amount: new Prisma.Decimal('300.25') },
      },
    ]);

    const result = await service.findAll('user_1', 'shop_1', {});
    expect(result.data[0]).toMatchObject({
      amountPaid: '300.25',
      balanceDue: '649.75',
      paymentStatus: 'PARTIALLY_PAID',
    });
    expect(tx.payment.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['invoiceId'],
        where: {
          shopId: 'shop_1',
          invoiceId: { in: ['invoice_1'] },
          voidedAt: null,
        },
      }),
    );
  });

  it('does not expose payment summaries to roles without payment permissions', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce({
      id: 'member_1',
      role: 'ADMIN',
    });
    tx.invoice.findFirst.mockResolvedValueOnce({
      id: 'invoice_1',
      total: new Prisma.Decimal('950.00'),
      currencyCode: 'PKR',
    });

    const result = await service.findOne('admin_user', 'shop_1', 'invoice_1');
    expect(result).not.toHaveProperty('amountPaid');
    expect(result).not.toHaveProperty('balanceDue');
    expect(result).not.toHaveProperty('paymentStatus');
    expect(tx.payment.groupBy).not.toHaveBeenCalled();
  });

  it('prevents duplicate invoices and converts the unique estimate constraint to a conflict', async () => {
    tx.invoice.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed on the fields: (`estimateId`)',
        {
          code: 'P2002',
          clientVersion: 'test',
          meta: { target: ['estimateId'] },
        },
      ),
    );

    await expect(
      service.createFromEstimate('user_1', 'shop_1', 'estimate_1'),
    ).rejects.toThrow('An invoice already exists for this estimate.');
  });

  it('allows only one of two concurrent invoice creations for the same estimate', async () => {
    let readers = 0;
    let releaseReaders!: () => void;
    const readBarrier = new Promise<void>((resolve) => {
      releaseReaders = resolve;
    });
    tx.estimate.findFirst.mockImplementation(async () => {
      readers += 1;
      if (readers === 2) releaseReaders();
      await readBarrier;
      return approvedEstimate;
    });
    let inserted = false;
    const createdRows: any[] = [];
    tx.invoice.create.mockImplementation(async (args: any) => {
      if (inserted) {
        throw new Prisma.PrismaClientKnownRequestError(
          'Unique constraint failed on the fields: (`estimateId`)',
          {
            code: 'P2002',
            clientVersion: 'test',
            meta: { target: ['estimateId'] },
          },
        );
      }
      inserted = true;
      createdRows.push(args.data);
      return { id: 'invoice_1', ...args.data };
    });

    const results = await Promise.allSettled([
      service.createFromEstimate('user_1', 'shop_1', 'estimate_1'),
      service.createFromEstimate('user_1', 'shop_1', 'estimate_1'),
    ]);

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const rejected = results.find(
      (result) => result.status === 'rejected',
    ) as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(ConflictException);
    expect(createdRows).toHaveLength(1);
    expect(tx.invoice.create).toHaveBeenCalledTimes(2);
  });

  it('generates distinct invoice numbers and relies on a database unique constraint', async () => {
    tx.estimate.findFirst
      .mockResolvedValueOnce({ ...approvedEstimate, id: 'estimate_a' })
      .mockResolvedValueOnce({ ...approvedEstimate, id: 'estimate_b' });
    tx.invoice.create.mockImplementation(async (args: any) => args.data);

    const first = await service.createFromEstimate(
      'user_1',
      'shop_1',
      'estimate_a',
    );
    const second = await service.createFromEstimate(
      'user_1',
      'shop_1',
      'estimate_b',
    );

    expect(first.invoiceNumber).not.toBe(second.invoiceNumber);
    expect(first.invoiceNumber).toMatch(/^INV-[0-9A-F-]{36}$/);
    expect(second.invoiceNumber).toMatch(/^INV-[0-9A-F-]{36}$/);
  });
});
