import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import { Prisma, RepairStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DiagnosesService } from './diagnoses.service';

describe('DiagnosesService', () => {
  let service: DiagnosesService;
  let tx: any;
  let prisma: any;
  const diagnosis = {
    id: 'diagnosis_1', repairTicketId: 'repair_1', findings: 'Findings',
    recommendedFix: null, internalNotes: 'Private notes', technician: null,
  };

  beforeEach(() => {
    tx = {
      shopMember: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'membership_1',
          role: 'OWNER',
        }),
      },
      repairTicket: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'repair_1',
          status: RepairStatus.RECEIVED,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      diagnosis: {
        create: jest.fn().mockResolvedValue(diagnosis),
        findFirst: jest.fn().mockResolvedValue(diagnosis),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma = { $transaction: jest.fn(async (callback: (transaction: unknown) => unknown) => callback(tx)) };
    service = new DiagnosesService(prisma as PrismaService);
  });

  it('creates a diagnosis for a shop-scoped repair without assigning a technician', async () => {
    await service.create('user_1', 'shop_1', 'repair_1', {
      findings: ' Findings ', recommendedFix: ' Fix ', internalNotes: ' Private ',
    });
    expect(tx.diagnosis.create).toHaveBeenCalledWith(expect.objectContaining({
      data: {
        shopId: 'shop_1', repairTicketId: 'repair_1', findings: 'Findings',
        recommendedFix: 'Fix', internalNotes: 'Private',
      },
      select: expect.objectContaining({ technician: expect.any(Object) }),
    }));
    expect(tx.diagnosis.create.mock.calls[0][0].data).not.toHaveProperty('technicianId');
  });

  it('changes RECEIVED to DIAGNOSING when the first diagnosis is created', async () => {
    await service.create('user_1', 'shop_1', 'repair_1', {
      findings: 'Initial findings',
    });

    expect(tx.repairTicket.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'repair_1',
        shopId: 'shop_1',
        status: RepairStatus.RECEIVED,
      },
      data: { status: RepairStatus.DIAGNOSING },
    });
  });

  it('leaves an already DIAGNOSING repair unchanged', async () => {
    tx.repairTicket.findFirst.mockResolvedValueOnce({
      id: 'repair_1',
      status: RepairStatus.DIAGNOSING,
    });

    await service.create('user_1', 'shop_1', 'repair_1', {
      findings: 'Additional findings',
    });

    expect(tx.repairTicket.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a concurrent status change instead of leaving a partial diagnosis update', async () => {
    tx.repairTicket.updateMany.mockResolvedValueOnce({ count: 0 });
    tx.repairTicket.findFirst
      .mockResolvedValueOnce({
        id: 'repair_1',
        status: RepairStatus.RECEIVED,
      })
      .mockResolvedValueOnce({ status: RepairStatus.CANCELLED });

    await expect(
      service.create('user_1', 'shop_1', 'repair_1', {
        findings: 'Initial findings',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.diagnosis.create).not.toHaveBeenCalled();
  });

  it('does not leave the repair transitioned when diagnosis creation fails', async () => {
    tx.diagnosis.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed',
        { code: 'P2002', clientVersion: 'test' },
      ),
    );

    await expect(
      service.create('user_1', 'shop_1', 'repair_1', {
        findings: 'Duplicate findings',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.repairTicket.updateMany).toHaveBeenCalled();
  });

  it('returns 404 for a missing repair or diagnosis and hides cross-shop records', async () => {
    tx.repairTicket.findFirst.mockResolvedValueOnce(null);
    await expect(service.create('user_1', 'shop_1', 'bad', { findings: 'x' }))
      .rejects.toBeInstanceOf(NotFoundException);
    tx.diagnosis.findFirst.mockResolvedValueOnce(null);
    await expect(service.findOne('user_1', 'shop_2', 'repair_1'))
      .rejects.toBeInstanceOf(NotFoundException);
    tx.shopMember.findFirst.mockResolvedValueOnce(null);
    await expect(service.findOne('outsider', 'shop_1', 'repair_1'))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('saves diagnosis findings and recommended fix for an authorized shop member', async () => {
    await service.create('member_a', 'shop_a', 'repair_1', {
      findings: 'Screen is cracked', recommendedFix: 'Replace screen',
    });

    expect(tx.shopMember.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: 'member_a', shopId: 'shop_a' }),
    }));
    expect(tx.repairTicket.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'repair_1', shopId: 'shop_a' },
    }));
    expect(tx.diagnosis.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        shopId: 'shop_a', repairTicketId: 'repair_1',
        findings: 'Screen is cracked', recommendedFix: 'Replace screen',
      }),
    }));
  });

  it('retrieves diagnosis for an authorized member of the owning shop', async () => {
    const result = await service.findOne('member_a', 'shop_a', 'repair_1');

    expect(result).toBe(diagnosis);
    expect(tx.diagnosis.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { repairTicketId: 'repair_1', shopId: 'shop_a', archivedAt: null },
    }));
  });

  it('redacts internal notes for receptionists in the database projection and response', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce({
      id: 'membership_1',
      role: 'RECEPTIONIST',
    });
    const limitedDiagnosis = { ...diagnosis };
    delete (limitedDiagnosis as Partial<typeof diagnosis>).internalNotes;
    tx.diagnosis.findFirst.mockResolvedValueOnce(limitedDiagnosis);

    const result = await service.findOne('receptionist_1', 'shop_1', 'repair_1');

    expect(result).not.toHaveProperty('internalNotes');
    expect(tx.diagnosis.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.not.objectContaining({ internalNotes: true }),
      }),
    );
  });

  it('limits technicians to assigned diagnoses and never selects internal notes', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce({
      id: 'membership_1',
      role: 'TECHNICIAN',
    });
    const limitedDiagnosis = { ...diagnosis };
    delete (limitedDiagnosis as Partial<typeof diagnosis>).internalNotes;
    tx.diagnosis.findFirst.mockResolvedValueOnce(limitedDiagnosis);

    const result = await service.findOne('tech_1', 'shop_1', 'repair_1');

    expect(result).not.toHaveProperty('internalNotes');
    expect(tx.diagnosis.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ technicianId: 'tech_1' }),
        select: expect.not.objectContaining({ internalNotes: true }),
      }),
    );
  });

  it('hides diagnoses assigned to another technician', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce({
      id: 'membership_1',
      role: 'TECHNICIAN',
    });
    tx.diagnosis.findFirst.mockResolvedValueOnce(null);

    await expect(
      service.findOne('tech_1', 'shop_1', 'repair_assigned_elsewhere'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.diagnosis.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          repairTicketId: 'repair_assigned_elsewhere',
          shopId: 'shop_1',
          technicianId: 'tech_1',
        }),
      }),
    );
  });

  it('denies diagnosis changes from receptionists and technicians', async () => {
    for (const role of ['RECEPTIONIST', 'TECHNICIAN']) {
      tx.shopMember.findFirst.mockResolvedValueOnce({
        id: 'membership_1',
        role,
      });

      await expect(
        service.update('member_1', 'shop_1', 'repair_1', {
          findings: 'Changed',
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }

    expect(tx.diagnosis.updateMany).not.toHaveBeenCalled();
  });

  it('updates only diagnosis content and preserves technician assignment', async () => {
    await service.update('user_1', 'shop_1', 'repair_1', {
      findings: 'Updated', recommendedFix: null, internalNotes: 'Updated private',
    });
    expect(tx.diagnosis.updateMany).toHaveBeenCalledWith({
      where: { repairTicketId: 'repair_1', shopId: 'shop_1', archivedAt: null },
      data: { findings: 'Updated', recommendedFix: null, internalNotes: 'Updated private' },
    });
    expect(tx.diagnosis.updateMany.mock.calls[0][0].data).not.toHaveProperty('technicianId');
  });

  it('trims diagnosis update text and saves findings, recommended fix, and internal notes', async () => {
    await service.update('member_a', 'shop_a', 'repair_1', {
      findings: ' Updated findings ', recommendedFix: ' Updated fix ',
      internalNotes: ' Updated private note ',
    });

    expect(tx.diagnosis.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { repairTicketId: 'repair_1', shopId: 'shop_a', archivedAt: null },
      data: {
        findings: 'Updated findings', recommendedFix: 'Updated fix',
        internalNotes: 'Updated private note',
      },
    }));
  });

  it('does not allow a Shop A member to view or update a Shop B diagnosis', async () => {
    tx.diagnosis.findFirst.mockResolvedValueOnce(null);
    await expect(service.findOne('member_a', 'shop_a', 'repair_b'))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(tx.diagnosis.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { repairTicketId: 'repair_b', shopId: 'shop_a', archivedAt: null },
    }));

    tx.diagnosis.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.update('member_a', 'shop_a', 'repair_b', { findings: 'Changed' }))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(tx.diagnosis.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { repairTicketId: 'repair_b', shopId: 'shop_a', archivedAt: null },
    }));
  });

  it('rejects diagnosis creation when the repair is outside the requested shop', async () => {
    tx.repairTicket.findFirst.mockResolvedValueOnce(null);

    await expect(service.create('member_a', 'shop_a', 'repair_b', { findings: 'Findings' }))
      .rejects.toBeInstanceOf(NotFoundException);

    expect(tx.repairTicket.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'repair_b', shopId: 'shop_a' },
    }));
    expect(tx.diagnosis.create).not.toHaveBeenCalled();
  });

  it('converts duplicate diagnosis creation into a conflict', async () => {
    tx.diagnosis.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed', { code: 'P2002', clientVersion: 'test' },
    ));

    await expect(service.create('user_1', 'shop_1', 'repair_1', { findings: 'Findings' }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('archives diagnosis without deleting the record or repair history', async () => {
    const archivedAt = new Date();
    tx.diagnosis.findFirst.mockResolvedValueOnce({ id: 'diagnosis_1', repairTicketId: 'repair_1', archivedAt });
    await service.archive('user_1', 'shop_1', 'repair_1');
    expect(tx.diagnosis.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { repairTicketId: 'repair_1', shopId: 'shop_1', archivedAt: null },
      data: { archivedAt: expect.any(Date) },
    }));
    expect(tx.diagnosis).not.toHaveProperty('delete');
  });

  it('returns not found when there is no active diagnosis to update or archive', async () => {
    tx.diagnosis.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.update('user_1', 'shop_1', 'repair_1', { findings: 'Changed' }))
      .rejects.toBeInstanceOf(NotFoundException);
    await expect(service.archive('user_1', 'shop_1', 'repair_1'))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('does not return archived diagnoses and excludes them from updates', async () => {
    tx.diagnosis.findFirst.mockResolvedValueOnce(null);
    await expect(service.findOne('user_1', 'shop_1', 'repair_1'))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(tx.diagnosis.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { repairTicketId: 'repair_1', shopId: 'shop_1', archivedAt: null },
    }));

    tx.diagnosis.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.update('user_1', 'shop_1', 'repair_1', { findings: 'Changed' }))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(tx.diagnosis.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { repairTicketId: 'repair_1', shopId: 'shop_1', archivedAt: null },
    }));
  });
});
