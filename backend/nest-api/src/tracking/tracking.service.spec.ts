import { NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingService } from './tracking.service';

describe('TrackingService', () => {
  let service: TrackingService;
  let prisma: any;
  const token = randomBytes(32).toString('base64url');
  const repair = {
    status: 'IN_PROGRESS',
    ticketNumber: 'RPR-261201-ABC123',
    device: { brand: 'Example', model: 'Phone X', type: 'MOBILE' },
    title: 'Screen repair',
    receivedAt: new Date('2030-01-01T00:00:00.000Z'),
    updatedAt: new Date('2030-01-02T00:00:00.000Z'),
    expectedAt: null,
  };

  beforeEach(() => {
    prisma = {
      repairTicket: { findUnique: jest.fn().mockResolvedValue(repair) },
    };
    service = new TrackingService(prisma as PrismaService);
  });

  it('hashes the supplied token and queries only the hash field', async () => {
    await service.lookup({ token });

    expect(prisma.repairTicket.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { trackingTokenHash: createHash('sha256').update(token).digest('hex') },
    }));
    expect(prisma.repairTicket.findUnique.mock.calls[0][0].where.trackingTokenHash).not.toBe(token);
  });

  it('returns only the allowlisted tracking response fields, even if Prisma includes extra values', async () => {
    prisma.repairTicket.findUnique.mockResolvedValueOnce({
      ...repair,
      customerId: 'private-customer-id',
      shopId: 'private-shop-id',
      problemDescription: 'private problem details',
      customer: { id: 'private-customer-id', email: 'private@example.test', phone: 'private' },
      device: { ...repair.device, serialNumber: 'private-serial' },
      diagnosis: { internalNotes: 'private diagnosis', technician: { name: 'Private staff' } },
      estimates: [{ total: '999.00' }],
      invoices: [{ invoiceNumber: 'private-invoice' }],
    });

    const result = await service.lookup({ token });

    expect(Object.keys(result)).toEqual([
      'status', 'ticketNumber', 'device', 'title', 'receivedAt', 'updatedAt', 'expectedAt',
    ]);
    expect(result.device).toEqual({ brand: 'Example', model: 'Phone X', type: 'MOBILE' });
    expect(prisma.repairTicket.findUnique.mock.calls[0][0].select).toEqual({
      status: true,
      ticketNumber: true,
      device: { select: { brand: true, model: true, type: true } },
      title: true,
      receivedAt: true,
      updatedAt: true,
      expectedAt: true,
    });
  });

  it('returns the same not-found response for malformed and unknown tokens', async () => {
    await expect(service.lookup({ token: 'legacy-cuid-publicTrackingId' }))
      .rejects.toThrow('Tracking information not found.');
    await expect(service.lookup({ token: 'A'.repeat(65) }))
      .rejects.toThrow('Tracking information not found.');
    expect(prisma.repairTicket.findUnique).not.toHaveBeenCalled();

    prisma.repairTicket.findUnique.mockResolvedValueOnce(null);
    await expect(service.lookup({ token: randomBytes(32).toString('base64url') }))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.repairTicket.findUnique).toHaveBeenCalledTimes(1);
  });

  it('does not accept the legacy publicTrackingId as a tracking token', async () => {
    await expect(service.lookup({ token: 'cmx524smx000hurok083er4mi' }))
      .rejects.toThrow('Tracking information not found.');
    expect(prisma.repairTicket.findUnique).not.toHaveBeenCalled();
  });

  it('rejects an old token after a replacement hash has been stored', async () => {
    const replacementToken = randomBytes(32).toString('base64url');
    const activeHash = createHash('sha256').update(replacementToken).digest('hex');
    prisma.repairTicket.findUnique.mockImplementation(async (args: any) =>
      args.where.trackingTokenHash === activeHash ? repair : null,
    );

    await expect(service.lookup({ token })).rejects.toThrow('Tracking information not found.');
    await expect(service.lookup({ token: replacementToken })).resolves.toMatchObject({
      ticketNumber: repair.ticketNumber,
    });
  });
});
