import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import { Prisma, RepairStatus, ShopRole } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RepairsService } from './repairs.service';

describe('RepairsService', () => {
  let service: RepairsService;
  let tx: any;
  let prisma: any;
  const repair = {
    id: 'repair_1', ticketNumber: 'RPR-261201-ABC123', status: RepairStatus.RECEIVED,
    customer: { id: 'customer_1', name: 'Customer' },
    device: { id: 'device_1', type: 'MOBILE', brand: 'Acme', model: 'X1', serialNumber: null },
    diagnosis: null,
  };

  beforeEach(() => {
    tx = {
      shopMember: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'member_1',
          role: 'OWNER',
        }),
      },
      device: { findFirst: jest.fn().mockResolvedValue({
        id: 'device_1', customerId: 'customer_1', isActive: true, customer: { isActive: true },
      }) },
      repairTicket: {
        create: jest.fn().mockResolvedValue(repair),
        findMany: jest.fn().mockResolvedValue([repair]),
        count: jest.fn().mockResolvedValue(1),
        findFirst: jest.fn().mockResolvedValue(repair),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      diagnosis: {
        findFirst: jest.fn().mockResolvedValue({ id: 'diagnosis_1' }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    prisma = { $transaction: jest.fn(async (callback: (transaction: unknown) => unknown) => callback(tx)) };
    service = new RepairsService(prisma as PrismaService);
  });

  it('creates shop-owned repair tickets from an active device and derives its customer', async () => {
    const created = await service.create('user_1', 'shop_1', {
      deviceId: 'device_1', title: 'Screen repair', problemDescription: 'Cracked screen',
    });
    expect(created).not.toHaveProperty('trackingToken');
    expect(tx.repairTicket.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        shopId: 'shop_1', customerId: 'customer_1', deviceId: 'device_1',
        ticketNumber: expect.stringMatching(/^RPR-\d{6}-[A-F0-9]{6}$/),
      }),
    }));
  });

  it('issues a 256-bit tracking token and persists only its SHA-256 hash', async () => {
    tx.repairTicket.findFirst.mockResolvedValueOnce({ id: 'repair_1', trackingTokenHash: null });

    const result = await service.issueTrackingLink('user_1', 'shop_1', 'repair_1');

    expect(result.trackingToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(result.trackingToken, 'base64url')).toHaveLength(32);
    expect(result.trackingUrl).toBe(`/track#${result.trackingToken}`);
    const savedHash = createHash('sha256').update(result.trackingToken).digest('hex');
    expect(tx.repairTicket.updateMany).toHaveBeenCalledWith({
      where: { id: 'repair_1', shopId: 'shop_1', trackingTokenHash: null },
      data: { trackingTokenHash: savedHash },
    });
    expect(tx.repairTicket.updateMany.mock.calls[0][0].data).not.toHaveProperty('trackingToken');
    expect(Object.keys(result)).toEqual(['trackingToken', 'trackingUrl']);
  });

  it('replaces the previous token hash when a tracking link is reissued', async () => {
    const previousHash = 'old-hash';
    tx.repairTicket.findFirst
      .mockResolvedValueOnce({ id: 'repair_1', trackingTokenHash: null })
      .mockResolvedValueOnce({ id: 'repair_1', trackingTokenHash: previousHash });

    const first = await service.issueTrackingLink('user_1', 'shop_1', 'repair_1');
    const second = await service.issueTrackingLink('user_1', 'shop_1', 'repair_1');

    expect(second.trackingToken).not.toBe(first.trackingToken);
    expect(tx.repairTicket.updateMany.mock.calls[1][0]).toEqual({
      where: { id: 'repair_1', shopId: 'shop_1', trackingTokenHash: previousHash },
      data: { trackingTokenHash: createHash('sha256').update(second.trackingToken).digest('hex') },
    });
  });

  it('denies tracking-link issuance to a user without active shop membership', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce(null);

    await expect(service.issueTrackingLink('user_1', 'shop_1', 'repair_1'))
      .rejects.toThrow('Shop not found.');
    expect(tx.shopMember.findFirst).toHaveBeenCalledWith({
      where: { userId: 'user_1', shopId: 'shop_1', user: { isActive: true }, shop: { isActive: true } },
      select: { id: true, role: true },
    });
    expect(tx.repairTicket.findFirst).not.toHaveBeenCalled();
    expect(tx.repairTicket.updateMany).not.toHaveBeenCalled();
  });

  it('denies tracking-link issuance for a repair outside the requested shop', async () => {
    tx.repairTicket.findFirst.mockResolvedValueOnce(null);

    await expect(service.issueTrackingLink('user_1', 'shop_1', 'repair_from_shop_2'))
      .rejects.toThrow('Repair ticket not found.');
    expect(tx.repairTicket.findFirst).toHaveBeenCalledWith({
      where: { id: 'repair_from_shop_2', shopId: 'shop_1' },
      select: { id: true, trackingTokenHash: true },
    });
    expect(tx.repairTicket.updateMany).not.toHaveBeenCalled();
  });

  it('retries a unique tracking-hash collision without exposing the failed token', async () => {
    tx.repairTicket.findFirst.mockResolvedValue({ id: 'repair_1', trackingTokenHash: null });
    tx.repairTicket.updateMany.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`trackingTokenHash`)',
      { code: 'P2002', clientVersion: 'test', meta: { target: ['trackingTokenHash'] } },
    ));

    const result = await service.issueTrackingLink('user_1', 'shop_1', 'repair_1');

    expect(tx.repairTicket.updateMany).toHaveBeenCalledTimes(2);
    expect(result.trackingToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(tx.repairTicket.updateMany.mock.calls[1][0].data.trackingTokenHash)
      .toBe(createHash('sha256').update(result.trackingToken).digest('hex'));
  });

  it('rejects inactive and foreign-shop devices', async () => {
    tx.device.findFirst.mockResolvedValueOnce({ isActive: false, customer: { isActive: true } });
    await expect(service.create('user_1', 'shop_1', {
      deviceId: 'device_1', title: 'Repair', problemDescription: 'Issue',
    })).rejects.toBeInstanceOf(BadRequestException);
    tx.device.findFirst.mockResolvedValueOnce(null);
    await expect(service.create('user_1', 'shop_1', {
      deviceId: 'foreign', title: 'Repair', problemDescription: 'Issue',
    })).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.device.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'foreign', shopId: 'shop_1' },
    }));
  });

  it('rejects a nonexistent device ID', async () => {
    tx.device.findFirst.mockResolvedValueOnce(null);

    await expect(service.create('user_1', 'shop_1', {
      deviceId: 'missing_device', title: 'Repair', problemDescription: 'Issue',
    })).rejects.toBeInstanceOf(NotFoundException);

    expect(tx.device.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'missing_device', shopId: 'shop_1' },
    }));
    expect(tx.repairTicket.create).not.toHaveBeenCalled();
  });

  it('creates a valid repair and trims its text fields', async () => {
    await service.create('user_1', 'shop_1', {
      deviceId: 'device_1', title: ' Screen repair ',
      problemDescription: ' Cracked screen ', expectedAt: '2030-05-20T12:00:00.000Z',
    });

    expect(tx.repairTicket.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        title: 'Screen repair', problemDescription: 'Cracked screen',
        expectedAt: new Date('2030-05-20T12:00:00.000Z'),
      }),
    }));
  });

  it('updates valid repair fields and trims text', async () => {
    await service.update('user_1', 'shop_1', 'repair_1', {
      title: ' Updated title ', problemDescription: ' Updated description ',
    });

    expect(tx.repairTicket.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'repair_1', shopId: 'shop_1' },
      data: { title: 'Updated title', problemDescription: 'Updated description' },
    }));
  });

  it('lists shop-scoped repairs with pagination, search and filters', async () => {
    const result = await service.findAll('user_1', 'shop_1', {
      page: 2, limit: 5, search: 'Acme', status: RepairStatus.RECEIVED,
      customerId: 'customer_1', deviceId: 'device_1',
    });

    expect(tx.repairTicket.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        shopId: 'shop_1', status: RepairStatus.RECEIVED,
        customerId: 'customer_1', deviceId: 'device_1',
        OR: expect.arrayContaining([{ device: { brand: { contains: 'Acme', mode: 'insensitive' } } }]),
      }), skip: 5, take: 5,
    }));
    expect(result.meta).toEqual({ page: 2, limit: 5, total: 1, totalPages: 1 });
    const diagnosisSelect = tx.repairTicket.findMany.mock.calls[0][0].select.diagnosis.select;
    expect(diagnosisSelect).toEqual({ technician: { select: { id: true, name: true } } });
    expect(diagnosisSelect).not.toHaveProperty('internalNotes');
  });

  it('limits technician repair lists to repairs assigned to the caller', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce({
      id: 'member_tech',
      role: ShopRole.TECHNICIAN,
    });

    await service.findAll('tech_1', 'shop_1', {});

    expect(tx.repairTicket.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          shopId: 'shop_1',
          diagnosis: { is: { technicianId: 'tech_1' } },
        }),
      }),
    );
    expect(tx.repairTicket.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          diagnosis: { is: { technicianId: 'tech_1' } },
        }),
      }),
    );
  });

  it('keeps internal diagnosis notes out of repair detail selections', async () => {
    await service.findOne('user_1', 'shop_1', 'repair_1');

    const diagnosisSelect = tx.repairTicket.findFirst.mock.calls[0][0].select.diagnosis.select;
    expect(diagnosisSelect).toEqual({ technician: { select: { id: true, name: true } } });
    expect(diagnosisSelect).not.toHaveProperty('internalNotes');
  });

  it('assigns only a qualified active shop member to an existing diagnosis', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce({
      id: 'membership',
      role: ShopRole.OWNER,
    });
    await service.update('user_1', 'shop_1', 'repair_1', { technicianId: 'tech_1' });
    expect(tx.shopMember.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ shopId: 'shop_1', userId: 'tech_1', user: { isActive: true } }),
    }));
    expect(tx.diagnosis.update).toHaveBeenCalledWith({ where: { id: 'diagnosis_1' }, data: { technicianId: 'tech_1' } });

    tx.shopMember.findFirst
      .mockResolvedValueOnce({ id: 'member_1', role: ShopRole.OWNER })
      .mockResolvedValueOnce(null);
    await expect(service.update('user_1', 'shop_1', 'repair_1', { technicianId: 'outsider' }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('enforces status transitions and cancels without deleting repair history', async () => {
    await service.updateStatus('user_1', 'shop_1', 'repair_1', RepairStatus.DIAGNOSING);
    expect(tx.repairTicket.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'repair_1', shopId: 'shop_1', status: RepairStatus.RECEIVED },
      data: { status: RepairStatus.DIAGNOSING },
    }));
    await expect(service.updateStatus('user_1', 'shop_1', 'repair_1', RepairStatus.COMPLETED))
      .rejects.toBeInstanceOf(BadRequestException);
    await service.cancel('user_1', 'shop_1', 'repair_1');
    expect(tx.repairTicket).not.toHaveProperty('delete');
  });

  it.each([
    [RepairStatus.DIAGNOSING, RepairStatus.WAITING_FOR_PARTS],
    [RepairStatus.DIAGNOSING, RepairStatus.IN_PROGRESS],
    [RepairStatus.WAITING_FOR_PARTS, RepairStatus.IN_PROGRESS],
    [RepairStatus.IN_PROGRESS, RepairStatus.REPAIRED],
    [RepairStatus.REPAIRED, RepairStatus.READY_FOR_PICKUP],
  ])('allows an assigned technician to transition %s to %s', async (from, to) => {
    tx.shopMember.findFirst.mockResolvedValueOnce({
      id: 'member_tech',
      role: ShopRole.TECHNICIAN,
    });
    tx.repairTicket.findFirst
      .mockResolvedValueOnce({ status: from })
      .mockResolvedValueOnce({ ...repair, status: to });

    await service.updateStatus('tech_1', 'shop_1', 'repair_1', to);

    expect(tx.repairTicket.findFirst.mock.calls[0][0].where).toEqual({
      id: 'repair_1',
      shopId: 'shop_1',
      diagnosis: { is: { technicianId: 'tech_1' } },
    });
    expect(tx.repairTicket.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'repair_1',
          shopId: 'shop_1',
          status: from,
          diagnosis: { is: { technicianId: 'tech_1' } },
        },
        data: { status: to },
      }),
    );
  });

  it.each([
    [RepairStatus.DIAGNOSING, RepairStatus.APPROVED],
    [RepairStatus.IN_PROGRESS, RepairStatus.CANCELLED],
    [RepairStatus.READY_FOR_PICKUP, RepairStatus.COMPLETED],
  ])('denies a technician transition from %s to %s', async (from, to) => {
    tx.shopMember.findFirst.mockResolvedValueOnce({
      id: 'member_tech',
      role: ShopRole.TECHNICIAN,
    });
    tx.repairTicket.findFirst.mockResolvedValueOnce({ status: from });

    await expect(
      service.updateStatus('tech_1', 'shop_1', 'repair_1', to),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.repairTicket.updateMany).not.toHaveBeenCalled();
  });

  it('hides repairs assigned to another technician and denies receptionist status changes', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce({
      id: 'member_tech',
      role: ShopRole.TECHNICIAN,
    });
    tx.repairTicket.findFirst.mockResolvedValueOnce(null);

    await expect(
      service.updateStatus(
        'tech_1',
        'shop_1',
        'repair_assigned_elsewhere',
        RepairStatus.IN_PROGRESS,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.repairTicket.updateMany).not.toHaveBeenCalled();

    tx.shopMember.findFirst.mockResolvedValueOnce({
      id: 'member_receptionist',
      role: ShopRole.RECEPTIONIST,
    });
    await expect(
      service.updateStatus(
        'receptionist_1',
        'shop_1',
        'repair_1',
        RepairStatus.DIAGNOSING,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.repairTicket.findFirst).toHaveBeenCalledTimes(1);
  });

  it('denies technicians from unrestricted repair updates and cancellation', async () => {
    tx.shopMember.findFirst.mockResolvedValue({
      id: 'member_tech',
      role: ShopRole.TECHNICIAN,
    });

    await expect(
      service.update('tech_1', 'shop_1', 'repair_1', { title: 'Changed' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.cancel('tech_1', 'shop_1', 'repair_1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.repairTicket.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    [RepairStatus.CANCELLED, RepairStatus.IN_PROGRESS],
    [RepairStatus.CANCELLED, RepairStatus.RECEIVED],
    [RepairStatus.COMPLETED, RepairStatus.RECEIVED],
    [RepairStatus.COMPLETED, RepairStatus.CANCELLED],
  ])('rejects terminal transition %s → %s', async (currentStatus, nextStatus) => {
    tx.repairTicket.findFirst.mockResolvedValue({ status: currentStatus });

    await expect(service.updateStatus('user_1', 'shop_1', 'repair_1', nextStatus))
      .rejects.toBeInstanceOf(BadRequestException);

    expect(tx.repairTicket.updateMany).not.toHaveBeenCalled();
  });

  it('allows RECEIVED → DIAGNOSING', async () => {
    tx.repairTicket.findFirst
      .mockResolvedValueOnce({ status: RepairStatus.RECEIVED })
      .mockResolvedValueOnce({ ...repair, status: RepairStatus.DIAGNOSING });

    const updated = await service.updateStatus(
      'user_1', 'shop_1', 'repair_1', RepairStatus.DIAGNOSING,
    );

    expect(updated.status).toBe(RepairStatus.DIAGNOSING);
    expect(tx.repairTicket.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'repair_1', shopId: 'shop_1', status: RepairStatus.RECEIVED },
      data: { status: RepairStatus.DIAGNOSING },
    }));
  });

  it('allows WAITING_FOR_APPROVAL → DIAGNOSING for an approved rejection/expiry workflow', async () => {
    tx.repairTicket.findFirst
      .mockResolvedValueOnce({ status: RepairStatus.WAITING_FOR_APPROVAL })
      .mockResolvedValueOnce({ ...repair, status: RepairStatus.DIAGNOSING });

    const updated = await service.updateStatus(
      'user_1',
      'shop_1',
      'repair_1',
      RepairStatus.DIAGNOSING,
    );

    expect(updated.status).toBe(RepairStatus.DIAGNOSING);
    expect(tx.repairTicket.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: 'repair_1',
        shopId: 'shop_1',
        status: RepairStatus.WAITING_FOR_APPROVAL,
      },
      data: { status: RepairStatus.DIAGNOSING },
    }));
  });

  it('allows only one concurrent update from the same starting status', async () => {
    let currentStatus = RepairStatus.RECEIVED;
    let reads = 0;
    let releaseReads: (() => void) | undefined;
    const bothRead = new Promise<void>((resolve) => { releaseReads = resolve; });

    tx.repairTicket.updateMany.mockImplementation(async (args: any) => {
      if (args.where.status !== currentStatus) return { count: 0 };
      currentStatus = args.data.status;
      return { count: 1 };
    });
    tx.repairTicket.findFirst.mockImplementation(async () => {
      reads += 1;
      const observedStatus = currentStatus;
      if (reads <= 2) {
        if (reads === 2) releaseReads?.();
        await bothRead;
      }
      return { ...repair, status: observedStatus };
    });

    const results = await Promise.allSettled([
      service.updateStatus('user_1', 'shop_1', 'repair_1', RepairStatus.DIAGNOSING),
      service.updateStatus('user_1', 'shop_1', 'repair_1', RepairStatus.CANCELLED),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(ConflictException);
    expect([RepairStatus.DIAGNOSING, RepairStatus.CANCELLED]).toContain(currentStatus);
  });

  it('rejects nonmembers and hides cross-shop repair identifiers', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce(null);
    await expect(service.findAll('user_1', 'private', {})).rejects.toBeInstanceOf(NotFoundException);
    tx.repairTicket.findFirst.mockResolvedValueOnce(null);
    await expect(service.findOne('user_1', 'shop_2', 'repair_1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('does not expose a Shop B repair to a Shop A member', async () => {
    tx.repairTicket.findFirst.mockResolvedValueOnce(null);

    await expect(service.findOne('user_a', 'shop_a', 'repair_b'))
      .rejects.toBeInstanceOf(NotFoundException);

    expect(tx.repairTicket.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'repair_b', shopId: 'shop_a' },
    }));
  });

  it('does not let a Shop A member edit a Shop B repair', async () => {
    tx.repairTicket.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(service.update('user_a', 'shop_a', 'repair_b', { title: 'Changed' }))
      .rejects.toBeInstanceOf(NotFoundException);

    expect(tx.repairTicket.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'repair_b', shopId: 'shop_a' },
    }));
  });

  it('does not let a Shop A member change the status of a Shop B repair', async () => {
    tx.repairTicket.findFirst.mockResolvedValueOnce(null);

    await expect(service.updateStatus(
      'user_a', 'shop_a', 'repair_b', RepairStatus.DIAGNOSING,
    )).rejects.toBeInstanceOf(NotFoundException);

    expect(tx.repairTicket.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'repair_b', shopId: 'shop_a' },
    }));
    expect(tx.repairTicket.updateMany).not.toHaveBeenCalled();
  });

  it('does not let a Shop A member cancel a Shop B repair', async () => {
    tx.repairTicket.findFirst.mockResolvedValueOnce(null);

    await expect(service.cancel('user_a', 'shop_a', 'repair_b'))
      .rejects.toBeInstanceOf(NotFoundException);

    expect(tx.repairTicket.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'repair_b', shopId: 'shop_a' },
    }));
    expect(tx.repairTicket.updateMany).not.toHaveBeenCalled();
  });

  it('blocks repair access when the user has no active membership in the requested shop', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce(null);

    await expect(service.findAll('user_a', 'shop_b', {}))
      .rejects.toBeInstanceOf(NotFoundException);

    expect(tx.shopMember.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: 'user_a', shopId: 'shop_b',
        user: { isActive: true }, shop: { isActive: true },
      },
    }));
    expect(tx.repairTicket.findMany).not.toHaveBeenCalled();
    expect(tx.repairTicket.count).not.toHaveBeenCalled();
  });

  it('allows an active member to access repairs in their own shop', async () => {
    const result = await service.findOne('user_a', 'shop_a', 'repair_a');

    expect(result).toBe(repair);
    expect(tx.shopMember.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: 'user_a', shopId: 'shop_a' }),
    }));
    expect(tx.repairTicket.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'repair_a', shopId: 'shop_a' },
    }));
  });
});
