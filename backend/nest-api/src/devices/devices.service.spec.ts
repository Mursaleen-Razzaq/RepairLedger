import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import { PrismaService } from '../prisma/prisma.service';
import { DevicesService } from './devices.service';

describe('DevicesService', () => {
  let service: DevicesService;
  let tx: any;
  let prisma: any;
  const device = {
    id: 'device_1', customerId: 'customer_1', type: 'MOBILE', brand: 'Acme',
    model: null, serialNumber: null, color: null, description: null,
    isActive: true, createdAt: new Date(), updatedAt: new Date(),
  };

  beforeEach(() => {
    tx = {
      shopMember: {
        findFirst: jest.fn().mockResolvedValue({ id: 'member_1', role: 'OWNER' }),
      },
      customer: { findFirst: jest.fn().mockResolvedValue({ id: 'customer_1' }) },
      device: {
        create: jest.fn().mockResolvedValue(device),
        findMany: jest.fn().mockResolvedValue([device]),
        count: jest.fn().mockResolvedValue(1),
        findFirst: jest.fn().mockResolvedValue(device),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma = {
      $transaction: jest.fn(async (callback: (transaction: unknown) => unknown) => callback(tx)),
    };
    service = new DevicesService(prisma as PrismaService);
  });

  it('creates a device using route ownership and an active same-shop customer', async () => {
    await service.create('user_1', 'shop_1', {
      customerId: 'customer_1', type: 'MOBILE' as any, brand: ' Acme ',
    });
    expect(tx.device.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ shopId: 'shop_1', customerId: 'customer_1', brand: 'Acme' }),
    }));
  });

  it('lists shop-scoped active devices with pagination, search, and customer filter', async () => {
    const result = await service.findAll('user_1', 'shop_1', {
      page: 2, limit: 5, search: 'acme', customerId: 'customer_1',
    });
    expect(tx.device.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        shopId: 'shop_1', isActive: true, customerId: 'customer_1',
        OR: expect.arrayContaining([{ brand: { contains: 'acme', mode: 'insensitive' } }]),
      }), skip: 5, take: 5,
    }));
    expect(result.meta).toEqual({ page: 2, limit: 5, total: 1, totalPages: 1 });
  });

  it('updates allowed fields and never accepts shop ownership as data', async () => {
    await service.update('user_1', 'shop_1', 'device_1', { brand: 'Updated' });
    expect(tx.device.updateMany).toHaveBeenCalledWith({
      where: { id: 'device_1', shopId: 'shop_1', isActive: true }, data: { brand: 'Updated' },
    });
  });

  it('keeps device writes from technicians', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce({
      id: 'member_1',
      role: 'TECHNICIAN',
    });

    await expect(
      service.update('tech_1', 'shop_1', 'device_1', { brand: 'Changed' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.device.updateMany).not.toHaveBeenCalled();
  });

  it('soft deletes while preserving repair relations', async () => {
    await service.remove('user_1', 'shop_1', 'device_1');
    expect(tx.device.updateMany).toHaveBeenCalledWith({
      where: { id: 'device_1', shopId: 'shop_1', isActive: true }, data: { isActive: false },
    });
    expect(tx.device).not.toHaveProperty('delete');
  });

  it('rejects inactive and cross-shop customers and nonmembers', async () => {
    tx.customer.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'customer_1' });
    await expect(service.create('user_1', 'shop_1', {
      customerId: 'customer_1', type: 'MOBILE' as any,
    })).rejects.toBeInstanceOf(BadRequestException);

    tx.customer.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    await expect(service.create('user_1', 'shop_1', {
      customerId: 'foreign', type: 'MOBILE' as any,
    })).rejects.toBeInstanceOf(NotFoundException);

    tx.shopMember.findFirst.mockResolvedValueOnce(null);
    await expect(service.findAll('user_1', 'private', {})).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.device.findMany).not.toHaveBeenCalled();
  });

  it('hides cross-shop device IDs on detail access', async () => {
    tx.device.findFirst.mockResolvedValueOnce(null);
    await expect(service.findOne('user_1', 'shop_2', 'device_1')).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.device.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'device_1', shopId: 'shop_2', isActive: true },
    }));
  });
});
