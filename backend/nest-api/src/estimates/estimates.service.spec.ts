import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import {
  EstimateItemType,
  EstimateStatus,
  Prisma,
  RepairStatus,
  ShopRole,
} from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EstimatesService } from './estimates.service';

describe('EstimatesService', () => {
  let service: EstimatesService;
  let tx: any;
  let prisma: any;
  const estimate = {
    id: 'estimate_1', shopId: 'shop_1', repairTicketId: 'repair_1', revision: 1,
    status: EstimateStatus.DRAFT, currencyCode: 'PKR',
    subtotal: new Prisma.Decimal('501.01'), tax: new Prisma.Decimal('20'),
    discount: new Prisma.Decimal('1'), total: new Prisma.Decimal('520.01'),
    items: [], approvalEvents: [], repairTicket: { id: 'repair_1' },
  };

  beforeEach(() => {
    tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ now: new Date('2030-01-01T00:00:00.000Z') }]),
      shopMember: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'member_1',
          role: ShopRole.OWNER,
        }),
      },
      repairTicket: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'repair_1',
          status: RepairStatus.DIAGNOSING,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      diagnosis: { findFirst: jest.fn().mockResolvedValue({ id: 'diagnosis_1' }) },
      estimate: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(estimate),
        create: jest.fn().mockResolvedValue(estimate),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(1),
      },
      estimateItem: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      estimateApprovalEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma = {
      $transaction: jest.fn(async (callback: (transaction: unknown) => unknown) => callback(tx)),
    };
    service = new EstimatesService(prisma as PrismaService);
  });

  it('uses Decimal arithmetic and rounds each line half-up to currency precision', () => {
    const result = (service as any).calculate([
      { type: EstimateItemType.LABOR, description: 'Fractional labor', quantity: '0.005', unitPrice: '1.50' },
      { type: EstimateItemType.PART, description: 'Part', quantity: '2', unitPrice: '250.50' },
    ], '20.00', '1.00');
    expect(result.items[0].total.toFixed(2)).toBe('0.01');
    expect(result.subtotal.toFixed(2)).toBe('501.01');
    expect(result.total.toFixed(2)).toBe('520.01');
    expect(result.subtotal).toBeInstanceOf(Prisma.Decimal);
    const fractionalLabor = (service as any).calculate([
      { type: EstimateItemType.LABOR, description: 'Labor', quantity: '1.25', unitPrice: '80.00' },
    ], '0', '0');
    expect(fractionalLabor.items[0].quantity.toString()).toBe('1.25');
    expect(fractionalLabor.total.toFixed(2)).toBe('100.00');
  });

  it('deducts fixed discount before adding tax and computes all totals on the server', async () => {
    await service.create('user_1', 'shop_1', 'repair_1', {
      items: [{ type: EstimateItemType.PART, description: 'Part', quantity: '2', unitPrice: '50.00' }],
      discount: '15.00', tax: '8.00',
      total: '999.99',
    } as any);

    const data = tx.estimate.create.mock.calls[0][0].data;
    expect(data.subtotal.toFixed(2)).toBe('100.00');
    expect(data.discount.toFixed(2)).toBe('15.00');
    expect(data.tax.toFixed(2)).toBe('8.00');
    expect(data.total.toFixed(2)).toBe('93.00');
  });

  it('rejects fractional part quantities, negative amounts, and discounts over subtotal', () => {
    const calculate = (items: any[], tax = '0', discount = '0') =>
      (service as any).calculate(items, tax, discount);
    expect(() => calculate([
      { type: EstimateItemType.PART, description: 'Part', quantity: '1.5', unitPrice: '2.00' },
    ])).toThrow(BadRequestException);
    expect(() => calculate([
      { type: EstimateItemType.OTHER, description: 'Other', quantity: '1', unitPrice: '-2.00' },
    ])).toThrow(BadRequestException);
    expect(() => calculate([
      { type: EstimateItemType.LABOR, description: 'Labor', quantity: '-1', unitPrice: '2.00' },
    ])).toThrow(BadRequestException);
    expect(() => calculate([
      { type: EstimateItemType.LABOR, description: 'Labor', quantity: '1', unitPrice: '2.00' },
    ], '-0.01', '0')).toThrow(BadRequestException);
    expect(() => calculate([
      { type: EstimateItemType.LABOR, description: 'Labor', quantity: '1', unitPrice: '2.00' },
    ], '0', '-0.01')).toThrow(BadRequestException);
    expect(() => calculate([
      { type: EstimateItemType.PART, description: 'Part', quantity: '1', unitPrice: '2.00' },
    ], '0', '2.01')).toThrow(BadRequestException);
  });

  it('creates revision one with backend totals and a shop-member history event', async () => {
    await service.create('user_1', 'shop_1', 'repair_1', {
      items: [{ type: EstimateItemType.PART, description: 'Part', quantity: '2', unitPrice: '250.50' }],
      tax: '20.00', discount: '1.00', notes: 'Customer-facing note',
    });
    expect(tx.estimate.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        shopId: 'shop_1', repairTicketId: 'repair_1', revision: 1, currencyCode: 'PKR',
        subtotal: new Prisma.Decimal('501.00'), total: new Prisma.Decimal('520.00'),
        items: { create: expect.arrayContaining([expect.objectContaining({ type: EstimateItemType.PART })]) },
      }),
    }));
    expect(tx.estimateApprovalEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'CREATED', actorType: 'SHOP_MEMBER', shopMemberId: 'member_1' }),
    }));
  });

  it('allows a revision after rejection but blocks a new revision after approval or draft', async () => {
    tx.estimate.findFirst.mockResolvedValueOnce({ revision: 1, status: EstimateStatus.REJECTED });
    await service.create('user_1', 'shop_1', 'repair_1', { items: [] });
    expect(tx.estimate.create.mock.calls[0][0].data.revision).toBe(2);
    tx.estimate.findFirst.mockResolvedValueOnce({ revision: 2, status: EstimateStatus.APPROVED });
    await expect(service.create('user_1', 'shop_1', 'repair_1', { items: [] }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('creates revision two after an expired revision and leaves revision one unchanged', async () => {
    tx.estimate.findFirst.mockResolvedValueOnce({ revision: 1, status: EstimateStatus.EXPIRED });

    await service.create('user_1', 'shop_1', 'repair_1', { items: [] });

    expect(tx.estimate.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ repairTicketId: 'repair_1', revision: 2 }),
    }));
    expect(tx.estimate.updateMany).not.toHaveBeenCalled();
    expect(tx.estimateApprovalEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ estimateId: 'estimate_1', action: 'CREATED' }),
    }));
  });


it('blocks sending when another estimate is already awaiting customer approval', async () => {
  tx.estimate.findFirst
    .mockResolvedValueOnce({
      id: 'estimate_2',
      repairTicketId: 'repair_1',
      status: EstimateStatus.DRAFT,
    })
    .mockResolvedValueOnce({
      id: 'estimate_1',
    });

  await expect(
    service.send('user_1', 'shop_1', 'estimate_2'),
  ).rejects.toThrow(
    'Another estimate is already awaiting customer approval.',
  );

  expect(tx.estimate.updateMany).not.toHaveBeenCalled();
  expect(tx.estimateApprovalEvent.create).not.toHaveBeenCalled();
});

  it('requires an active diagnosis before sending and stores only a token hash', async () => {
    tx.diagnosis.findFirst.mockResolvedValueOnce(null);
    tx.estimate.findFirst.mockReset()
      .mockResolvedValueOnce({ id: 'estimate_1', repairTicketId: 'repair_1', status: EstimateStatus.DRAFT })
      .mockResolvedValueOnce(null);
    await expect(service.send('user_1', 'shop_1', 'estimate_1')).rejects.toBeInstanceOf(ConflictException);

    tx.estimate.findFirst.mockReset()
      .mockResolvedValueOnce({ id: 'estimate_1', repairTicketId: 'repair_1', status: EstimateStatus.DRAFT })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(estimate);
    const response = await service.send('user_1', 'shop_1', 'estimate_1');
    const token = response.approvalUrl.split('/').pop()!;
    const updateData = tx.estimate.updateMany.mock.calls[0][0].data;
    expect(updateData.approvalTokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(updateData.approvalTokenHash).not.toBe(token);
    expect(updateData.tokenExpiresAt.getTime() - updateData.sentAt.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
    expect(response.approvalUrl).toContain(token);
    expect(tx.estimateApprovalEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ estimateId: 'estimate_1', action: 'SENT', actorType: 'SHOP_MEMBER' }),
    }));
  });

  it('changes DIAGNOSING to WAITING_FOR_APPROVAL when sending succeeds', async () => {
    tx.repairTicket.findFirst.mockResolvedValueOnce({
      id: 'repair_1',
      status: RepairStatus.DIAGNOSING,
    });
    tx.estimate.findFirst
      .mockReset()
      .mockResolvedValueOnce({
        id: 'estimate_1',
        repairTicketId: 'repair_1',
        status: EstimateStatus.DRAFT,
      })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(estimate);

    await service.send('user_1', 'shop_1', 'estimate_1');

    expect(tx.repairTicket.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'repair_1',
        shopId: 'shop_1',
        status: RepairStatus.DIAGNOSING,
      },
      data: { status: RepairStatus.WAITING_FOR_APPROVAL },
    });
  });

  it.each([
    RepairStatus.RECEIVED,
    RepairStatus.WAITING_FOR_APPROVAL,
    RepairStatus.APPROVED,
    RepairStatus.CANCELLED,
  ])('rejects sending from incompatible repair status %s', async (status) => {
    tx.repairTicket.findFirst.mockResolvedValueOnce({
      id: 'repair_1',
      status,
    });
    tx.estimate.findFirst
      .mockReset()
      .mockResolvedValueOnce({
        id: 'estimate_1',
        repairTicketId: 'repair_1',
        status: EstimateStatus.DRAFT,
      });

    await expect(
      service.send('user_1', 'shop_1', 'estimate_1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.estimate.updateMany).not.toHaveBeenCalled();
  });

  it('rolls back estimate sending when the repair transition loses a concurrency race', async () => {
    tx.repairTicket.findFirst.mockResolvedValueOnce({
      id: 'repair_1',
      status: RepairStatus.DIAGNOSING,
    });
    tx.repairTicket.updateMany.mockResolvedValueOnce({ count: 0 });
    tx.estimate.findFirst
      .mockReset()
      .mockResolvedValueOnce({
        id: 'estimate_1',
        repairTicketId: 'repair_1',
        status: EstimateStatus.DRAFT,
      })
      .mockResolvedValueOnce(null);

    await expect(
      service.send('user_1', 'shop_1', 'estimate_1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('updates drafts only and filters estimates by shop', async () => {
    tx.estimate.findFirst.mockResolvedValueOnce({
      id: 'estimate_1', status: EstimateStatus.SENT,
      tax: new Prisma.Decimal('0'), discount: new Prisma.Decimal('0'), items: [],
    });
    await expect(service.update('user_1', 'shop_1', 'estimate_1', { notes: 'x' }))
      .rejects.toBeInstanceOf(ConflictException);
    await service.findAll('user_1', 'shop_1', { status: EstimateStatus.DRAFT, page: 2, limit: 4 });
    expect(tx.estimate.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { shopId: 'shop_1', status: EstimateStatus.DRAFT }, skip: 4, take: 4,
    }));
  });

  it('records an UPDATED audit event for a successful draft update', async () => {
    tx.estimate.findFirst
      .mockResolvedValueOnce({
        id: 'estimate_1', status: EstimateStatus.DRAFT,
        tax: new Prisma.Decimal('0'), discount: new Prisma.Decimal('0'), items: [],
      })
      .mockResolvedValueOnce({ ...estimate, notes: 'Updated note' });

    await service.update('user_1', 'shop_1', 'estimate_1', { notes: 'Updated note' });

    expect(tx.estimateApprovalEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        estimateId: 'estimate_1', action: 'UPDATED', actorType: 'SHOP_MEMBER',
        shopMemberId: 'member_1',
      }),
    }));
  });

  it.each([
    EstimateStatus.SENT, EstimateStatus.APPROVED, EstimateStatus.REJECTED, EstimateStatus.EXPIRED,
  ])('keeps %s estimates immutable and prevents resending them', async (status) => {
    tx.estimate.findFirst.mockResolvedValue({
      id: 'estimate_1', repairTicketId: 'repair_1', status,
      tax: new Prisma.Decimal('0'), discount: new Prisma.Decimal('0'), items: [],
    });

    await expect(service.update('user_1', 'shop_1', 'estimate_1', { notes: 'change' }))
      .rejects.toBeInstanceOf(ConflictException);
    await expect(service.send('user_1', 'shop_1', 'estimate_1'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.estimate.updateMany).not.toHaveBeenCalled();
  });

  it('scopes estimate reads to the requested shop', async () => {
    tx.estimate.findFirst.mockResolvedValueOnce(null);

    await expect(service.findOne('user_a', 'shop_a', 'estimate_b'))
      .rejects.toThrow('Estimate not found.');
    expect(tx.estimate.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'estimate_b', shopId: 'shop_a' },
    }));
  });

  it('denies cross-shop estimate detail, edit, and send requests without exposing or changing the estimate', async () => {
    tx.estimate.findFirst.mockResolvedValue(null);

    await expect(service.findOne('user_a', 'shop_a', 'estimate_b')).rejects.toThrow('Estimate not found.');
    await expect(service.update('user_a', 'shop_a', 'estimate_b', { notes: 'tamper' })).rejects.toThrow('Estimate not found.');
    await expect(service.send('user_a', 'shop_a', 'estimate_b')).rejects.toThrow('Estimate not found.');

    expect(tx.estimate.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'estimate_b', shopId: 'shop_a' },
    }));
    expect(tx.estimate.updateMany).not.toHaveBeenCalled();
    expect(tx.estimateApprovalEvent.create).not.toHaveBeenCalled();
  });

  it('denies estimate creation against another shop repair and estimate history lookup', async () => {
    tx.repairTicket.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    await expect(service.create('user_a', 'shop_a', 'repair_b', { items: [] }))
      .rejects.toThrow('Repair ticket not found.');
    await expect(service.findForRepair('user_a', 'shop_a', 'repair_b'))
      .rejects.toThrow('Repair ticket not found.');

    expect(tx.repairTicket.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'repair_b', shopId: 'shop_a' },
    }));
    expect(tx.estimate.create).not.toHaveBeenCalled();
    expect(tx.estimate.findMany).not.toHaveBeenCalled();
  });

  it('allows every active shop role to read its shop estimates', async () => {
    for (const role of Object.values(ShopRole)) {
      tx.shopMember.findFirst.mockResolvedValueOnce({ id: `member_${role}`, role });
      tx.estimate.findMany.mockResolvedValueOnce([]);
      tx.estimate.count.mockResolvedValueOnce(0);

      await expect(service.findAll('user_1', 'shop_1', {})).resolves.toEqual({
        data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      });
    }

    expect(tx.shopMember.findFirst).toHaveBeenCalledTimes(Object.values(ShopRole).length);
    for (const [args] of tx.shopMember.findFirst.mock.calls) {
      expect(args.where).toEqual({
        userId: 'user_1', shopId: 'shop_1', user: { isActive: true }, shop: { isActive: true },
      });
    }
  });

  it.each([ShopRole.RECEPTIONIST, ShopRole.TECHNICIAN])(
    'keeps estimate mutations from %s',
    async (role) => {
      tx.shopMember.findFirst.mockResolvedValue({
        id: `member_${role}`,
        role,
      });

      await expect(
        service.create('user_1', 'shop_1', 'repair_1', { items: [] }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.update('user_1', 'shop_1', 'estimate_1', { notes: 'Changed' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.send('user_1', 'shop_1', 'estimate_1'),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(tx.repairTicket.findFirst).not.toHaveBeenCalled();
      expect(tx.estimate.updateMany).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['no membership', null],
    ['inactive user', null],
    ['inactive shop', null],
  ])('denies estimate access for %s without querying estimate data', async (_case, membership) => {
    tx.shopMember.findFirst.mockResolvedValueOnce(membership);

    await expect(service.findAll('user_1', 'shop_1', {})).rejects.toThrow('Shop not found.');
    expect(tx.shopMember.findFirst).toHaveBeenCalledWith({
      where: { userId: 'user_1', shopId: 'shop_1', user: { isActive: true }, shop: { isActive: true } },
      select: { id: true, role: true },
    });
    expect(tx.estimate.findMany).not.toHaveBeenCalled();
    expect(tx.estimate.count).not.toHaveBeenCalled();
  });

  it('limits public estimate fields and nested customer/device data to the public projection', async () => {
    tx.estimate.findUnique
      .mockResolvedValueOnce({
        id: 'estimate_1', status: EstimateStatus.SENT, tokenUsedAt: null,
        tokenExpiresAt: new Date('2030-01-08T00:00:00.000Z'),
      })
      .mockResolvedValueOnce({ ...estimate, diagnosis: { internalNotes: 'private' }, shop: { taxId: 'private' } });

    await service.findPublic('J'.repeat(43));

    const publicSelect = tx.estimate.findUnique.mock.calls[1][0].select;
    expect(publicSelect).toEqual(expect.objectContaining({
      id: true, revision: true, status: true, currencyCode: true, subtotal: true,
      tax: true, discount: true, total: true, notes: true,
      items: expect.objectContaining({ select: expect.objectContaining({ description: true, total: true }) }),
      repairTicket: expect.objectContaining({
        select: expect.objectContaining({
          ticketNumber: true, title: true,
          customer: { select: { name: true } },
          device: { select: { type: true, brand: true, model: true } },
        }),
      }),
    }));
    expect(publicSelect).not.toHaveProperty('diagnosis');
    expect(publicSelect).not.toHaveProperty('shop');
    expect(publicSelect).not.toHaveProperty('approvalEvents');
    expect(publicSelect.repairTicket.select).not.toHaveProperty('diagnosis');
    expect(publicSelect.repairTicket.select.customer.select).not.toHaveProperty('email');
    expect(publicSelect.repairTicket.select.device.select).not.toHaveProperty('serialNumber');
  });

  it('looks up a public link only by its own token hash and reveals no other estimate when missing', async () => {
    const token = 'K'.repeat(43);
    tx.estimate.findUnique.mockResolvedValueOnce(null);

    await expect(service.findPublic(token)).rejects.toThrow('Approval link not found.');

    expect(tx.estimate.findUnique).toHaveBeenCalledTimes(1);
    expect(tx.estimate.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { approvalTokenHash: createHash('sha256').update(token).digest('hex') },
    }));
    expect(tx.estimate.findUnique.mock.calls[0][0].where.approvalTokenHash).not.toBe(token);
  });

  it('allows a valid unexpired token to approve and records one customer event', async () => {
    const token = 'A'.repeat(43);
    tx.estimate.findUnique.mockResolvedValueOnce({
      id: 'estimate_1', shopId: 'shop_1', repairTicketId: 'repair_1',
      status: EstimateStatus.SENT, tokenUsedAt: null,
      tokenExpiresAt: new Date('2030-01-08T00:00:00.000Z'),
    }).mockResolvedValueOnce({ ...estimate, status: EstimateStatus.APPROVED });
    await service.respondPublic(token, 'APPROVED');
    expect(tx.estimate.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: EstimateStatus.SENT, tokenUsedAt: null,
        tokenExpiresAt: { gt: new Date('2030-01-01T00:00:00.000Z') } }),
      data: expect.objectContaining({ status: EstimateStatus.APPROVED }),
    }));
    expect(tx.repairTicket.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'repair_1',
        shopId: 'shop_1',
        status: RepairStatus.WAITING_FOR_APPROVAL,
      },
      data: { status: RepairStatus.APPROVED },
    });
    expect(tx.estimateApprovalEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'APPROVED', actorType: 'CUSTOMER_LINK' }),
    }));
    expect(tx.estimate.findUnique.mock.calls[1][0].select).not.toHaveProperty('approvalTokenHash');
  });

  it('allows a valid unexpired token to reject and records the reason', async () => {
    tx.estimate.findUnique.mockResolvedValueOnce({
      id: 'estimate_1', shopId: 'shop_1', repairTicketId: 'repair_1',
      status: EstimateStatus.SENT, tokenUsedAt: null,
      tokenExpiresAt: new Date('2030-01-08T00:00:00.000Z'),
    }).mockResolvedValueOnce({ ...estimate, status: EstimateStatus.REJECTED });
    const result = await service.respondPublic('B'.repeat(43), 'REJECTED', '  Too costly  ');
    expect(result.response).toEqual({ status: 'REJECTED', reason: 'Too costly' });
    expect(tx.repairTicket.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'repair_1',
        shopId: 'shop_1',
        status: RepairStatus.WAITING_FOR_APPROVAL,
      },
      data: { status: RepairStatus.DIAGNOSING },
    });
    expect(tx.estimateApprovalEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'REJECTED', rejectionReason: 'Too costly' }),
    }));
  });

  it.each(['APPROVED', 'REJECTED'] as const)(
    'rolls back %s when the repair is not WAITING_FOR_APPROVAL',
    async (action) => {
      tx.estimate.findUnique.mockResolvedValueOnce({
        id: 'estimate_1',
        shopId: 'shop_1',
        repairTicketId: 'repair_1',
        status: EstimateStatus.SENT,
        tokenUsedAt: null,
        tokenExpiresAt: new Date('2030-01-08T00:00:00.000Z'),
      });
      tx.repairTicket.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        service.respondPublic(
          'L'.repeat(43),
          action,
          action === 'REJECTED' ? 'Valid rejection reason' : undefined,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(tx.estimateApprovalEvent.create).not.toHaveBeenCalled();
    },
  );

  it('does not allow an approval token to be used more than once', async () => {
    tx.estimate.findUnique
      .mockResolvedValueOnce({
        id: 'estimate_1', status: EstimateStatus.SENT, tokenUsedAt: null,
        tokenExpiresAt: new Date('2030-01-08T00:00:00.000Z'),
      })
      .mockResolvedValueOnce({ status: EstimateStatus.APPROVED });
    tx.estimate.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(service.respondPublic('E'.repeat(43), 'APPROVED'))
      .rejects.toThrow('Estimate approval link has already been used.');
    expect(tx.estimateApprovalEvent.create).not.toHaveBeenCalled();
  });

  const runConcurrentResponses = async (actions: Array<'APPROVED' | 'REJECTED'>) => {
    const token = 'F'.repeat(43);
    const expiresAt = new Date('2030-01-08T00:00:00.000Z');
    const now = new Date('2030-01-01T00:00:00.000Z');
    let state = { status: EstimateStatus.SENT as EstimateStatus, tokenUsedAt: null as Date | null };
    const events: string[] = [];
    let lookupReads = 0;
    let updateAttempts = 0;
    let releaseLookups!: () => void;
    let releaseUpdates!: () => void;
    const lookupBarrier = new Promise<void>((resolve) => { releaseLookups = resolve; });
    const updateBarrier = new Promise<void>((resolve) => { releaseUpdates = resolve; });

    tx.$queryRaw.mockResolvedValue([{ now }]);
    tx.estimate.findUnique.mockImplementation(async (_args: any) => {
      lookupReads += 1;
      if (lookupReads <= actions.length) {
        if (lookupReads === actions.length) releaseLookups();
        await lookupBarrier;
        return { id: 'estimate_1', ...state, tokenExpiresAt: expiresAt };
      }
      if (state.tokenUsedAt) return { status: state.status };
      return { ...estimate, status: state.status };
    });
    tx.estimate.updateMany.mockImplementation(async (args: any) => {
      updateAttempts += 1;
      if (updateAttempts === actions.length) releaseUpdates();
      await updateBarrier;
      if (state.status !== EstimateStatus.SENT || state.tokenUsedAt !== null || args.data.status === undefined) {
        return { count: 0 };
      }
      state = { status: args.data.status, tokenUsedAt: args.data.tokenUsedAt };
      return { count: 1 };
    });
    tx.estimateApprovalEvent.create.mockImplementation(async (args: any) => {
      events.push(args.data.action);
      return {};
    });

    const results = await Promise.allSettled(actions.map((action) =>
      service.respondPublic(token, action, action === 'REJECTED' ? 'No thanks' : undefined),
    ));
    const successes = results.filter((result) => result.status === 'fulfilled') as PromiseFulfilledResult<any>[];
    const failures = results.filter((result) => result.status === 'rejected') as PromiseRejectedResult[];
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(actions.length - 1);
    for (const failure of failures) {
      expect(failure.reason).toBeInstanceOf(ConflictException);
      expect(failure.reason.message).toBe('Estimate approval link has already been used.');
    }
    expect(state.status).toBe(successes[0].value.response.status);
    expect([EstimateStatus.APPROVED, EstimateStatus.REJECTED]).toContain(state.status);
    expect(state.tokenUsedAt).toEqual(now);
    expect(events).toEqual([state.status]);
    expect(events).not.toContain(state.status === EstimateStatus.APPROVED ? 'REJECTED' : 'APPROVED');

    // The consumed token is unavailable on a later attempt and cannot change the committed result.
    await expect(service.respondPublic(token, state.status === EstimateStatus.APPROVED ? 'REJECTED' : 'APPROVED', 'Retry'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(state.status).toBe(successes[0].value.response.status);
    expect(events).toHaveLength(1);
  };

  it('allows exactly one of concurrent approval and rejection', async () => {
    await runConcurrentResponses(['APPROVED', 'REJECTED']);
  });

  it('allows only one of two concurrent approvals and writes one APPROVED event', async () => {
    await runConcurrentResponses(['APPROVED', 'APPROVED']);
  });

  it('allows only one of two concurrent rejections and writes one REJECTED event', async () => {
    await runConcurrentResponses(['REJECTED', 'REJECTED']);
  });

  it.each(['GET', 'APPROVED', 'REJECTED'] as const)(
    'expires an elapsed token on public %s and writes one EXPIRED event', async (operation) => {
      tx.estimate.findUnique.mockResolvedValueOnce({
        id: 'estimate_1', shopId: 'shop_1', repairTicketId: 'repair_1',
        status: EstimateStatus.SENT, tokenUsedAt: null,
        tokenExpiresAt: new Date('2030-01-01T00:00:00.000Z'),
      });
      const call = operation === 'GET'
        ? service.findPublic('C'.repeat(43))
        : service.respondPublic('C'.repeat(43), operation);
      await expect(call).rejects.toThrow('Estimate approval link has expired.');
      expect(tx.estimate.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ status: EstimateStatus.SENT,
          tokenExpiresAt: { lte: new Date('2030-01-01T00:00:00.000Z') } }),
        data: { status: EstimateStatus.EXPIRED },
      }));
      expect(tx.estimateApprovalEvent.create).toHaveBeenCalledTimes(1);
      expect(tx.estimateApprovalEvent.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ action: 'EXPIRED', actorType: 'SYSTEM' }),
      }));
      expect(tx.repairTicket.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'repair_1',
          shopId: 'shop_1',
          status: RepairStatus.WAITING_FOR_APPROVAL,
        },
        data: { status: RepairStatus.DIAGNOSING },
      });
    },
  );

  it('expiry does not overwrite a repair that changed independently', async () => {
    tx.estimate.findUnique.mockResolvedValueOnce({
      id: 'estimate_1',
      shopId: 'shop_1',
      repairTicketId: 'repair_1',
      status: EstimateStatus.SENT,
      tokenUsedAt: null,
      tokenExpiresAt: new Date('2029-12-31T00:00:00.000Z'),
    });
    tx.repairTicket.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      service.findPublic('M'.repeat(43)),
    ).rejects.toThrow('Estimate approval link has expired.');

    expect(tx.estimate.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: EstimateStatus.EXPIRED },
    }));
    expect(tx.repairTicket.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'repair_1',
        shopId: 'shop_1',
        status: RepairStatus.WAITING_FOR_APPROVAL,
      },
      data: { status: RepairStatus.DIAGNOSING },
    });
  });

  it('does not expose approval data when a public link has expired', async () => {
    tx.estimate.findUnique.mockResolvedValueOnce({
      id: 'estimate_1', status: EstimateStatus.SENT, tokenUsedAt: null,
      tokenExpiresAt: new Date('2029-12-31T23:59:59.999Z'),
    });

    await expect(service.findPublic('G'.repeat(43)))
      .rejects.toThrow('Estimate approval link has expired.');

    expect(tx.estimate.findUnique).toHaveBeenCalledTimes(1);
    expect(tx.estimate.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: EstimateStatus.EXPIRED },
    }));
  });

  it.each(['APPROVED', 'REJECTED'] as const)(
    'does not %s an expired estimate or create a customer response event', async (action) => {
      tx.estimate.findUnique.mockResolvedValueOnce({
        id: 'estimate_1', status: EstimateStatus.SENT, tokenUsedAt: null,
        tokenExpiresAt: new Date('2029-12-31T23:59:59.999Z'),
      });

      const response = action === 'APPROVED'
        ? service.respondPublic('H'.repeat(43), action)
        : service.respondPublic('H'.repeat(43), action, 'Valid rejection reason');
      await expect(response).rejects.toThrow('Estimate approval link has expired.');

      expect(tx.estimate.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.estimate.updateMany.mock.calls[0][0].data).toEqual({ status: EstimateStatus.EXPIRED });
      expect(tx.estimateApprovalEvent.create).toHaveBeenCalledTimes(1);
      expect(tx.estimateApprovalEvent.create.mock.calls[0][0].data).toEqual({
        estimateId: 'estimate_1', action: 'EXPIRED', actorType: 'SYSTEM',
      });
    },
  );

  it.each([
    ['just before expiry', '2030-01-01T00:00:00.001Z', true],
    ['exactly at expiry', '2030-01-01T00:00:00.000Z', false],
    ['just after expiry', '2029-12-31T23:59:59.999Z', false],
  ] as const)('applies the documented expiry boundary %s', async (_label, expiresAt, usable) => {
    tx.estimate.findUnique.mockResolvedValueOnce({
      id: 'estimate_1', status: EstimateStatus.SENT, tokenUsedAt: null,
      tokenExpiresAt: new Date(expiresAt),
    });
    if (usable) tx.estimate.findUnique.mockResolvedValueOnce({ ...estimate, status: EstimateStatus.SENT });

    const result = service.findPublic('I'.repeat(43));
    if (usable) {
      await expect(result).resolves.toBeDefined();
      expect(tx.estimate.findUnique).toHaveBeenCalledTimes(2);
      expect(tx.estimateApprovalEvent.create).not.toHaveBeenCalled();
    } else {
      await expect(result).rejects.toThrow('Estimate approval link has expired.');
      expect(tx.estimate.findUnique).toHaveBeenCalledTimes(1);
      expect(tx.estimateApprovalEvent.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ action: 'EXPIRED', actorType: 'SYSTEM' }),
      }));
    }
  });

  it('does not add a duplicate expiry event when another request already expired the estimate', async () => {
    tx.estimate.findUnique.mockResolvedValueOnce({
      id: 'estimate_1', status: EstimateStatus.SENT, tokenUsedAt: null,
      tokenExpiresAt: new Date('2030-01-01T00:00:00.000Z'),
    });
    tx.estimate.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.findPublic('D'.repeat(43))).rejects.toThrow('Estimate approval link has expired.');
    expect(tx.estimateApprovalEvent.create).not.toHaveBeenCalled();
  });

  it('rejects malformed tokens without querying estimate records', async () => {
    await expect(service.findPublic('invalid')).rejects.toThrow('Approval link not found.');
    expect(tx.estimate.findUnique).not.toHaveBeenCalled();
  });
});
