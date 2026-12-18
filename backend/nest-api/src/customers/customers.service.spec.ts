import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { PrismaService } from '../prisma/prisma.service';
import { CustomersService } from './customers.service';

describe('CustomersService', () => {
  let service: CustomersService;
  let tx: any;
  let prisma: any;

  const customer = {
    id: 'customer_1',
    name: 'A Customer',
    email: 'a@example.test',
    phone: '555-0100',
    address: null,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  beforeEach(() => {
    tx = {
      shopMember: {
        findFirst: jest.fn().mockResolvedValue({ id: 'member_1', role: 'OWNER' }),
      },
      customer: {
        create: jest.fn().mockResolvedValue(customer),
        findMany: jest.fn().mockResolvedValue([customer]),
        count: jest.fn().mockResolvedValue(1),
        findFirst: jest.fn().mockResolvedValue(customer),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma = {
      $transaction: jest.fn(async (callback: (transaction: unknown) => unknown) =>
        callback(tx),
      ),
    };
    service = new CustomersService(prisma as PrismaService);
  });

  it('creates a shop-scoped customer after verifying membership', async () => {
    await service.create('user_1', 'shop_1', {
      name: 'A Customer',
      email: ' A@Example.Test ',
      phone: '555-0100',
    });

    expect(tx.shopMember.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: 'user_1', shopId: 'shop_1' }) }),
    );
    expect(tx.customer.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ shopId: 'shop_1', email: 'a@example.test' }),
        select: expect.not.objectContaining({ shopId: true, notes: true }),
      }),
    );
  });

  it('lists only active customers in the requested shop with pagination and search', async () => {
    const result = await service.findAll('user_1', 'shop_1', {
      page: 2,
      limit: 5,
      search: 'Sam',
    });

    expect(tx.customer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          shopId: 'shop_1',
          isActive: true,
          OR: expect.arrayContaining([
            { name: { contains: 'Sam', mode: 'insensitive' } },
          ]),
        }),
        skip: 5,
        take: 5,
      }),
    );
    expect(result.meta).toEqual({ page: 2, limit: 5, total: 1, totalPages: 1 });
  });

  it('updates only allowed fields using both customer and shop IDs', async () => {
    await service.update('user_1', 'shop_1', 'customer_1', { name: ' Updated ' });

    expect(tx.customer.updateMany).toHaveBeenCalledWith({
      where: { id: 'customer_1', shopId: 'shop_1', isActive: true },
      data: { name: 'Updated' },
    });
  });

  it('keeps customer writes from technicians', async () => {
    tx.shopMember.findFirst.mockResolvedValueOnce({
      id: 'member_1',
      role: 'TECHNICIAN',
    });

    await expect(
      service.update('tech_1', 'shop_1', 'customer_1', { name: 'Changed' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.customer.updateMany).not.toHaveBeenCalled();
  });

  it('soft-deletes without deleting customer or repair history', async () => {
    await service.remove('user_1', 'shop_1', 'customer_1');

    expect(tx.customer.updateMany).toHaveBeenCalledWith({
      where: { id: 'customer_1', shopId: 'shop_1', isActive: true },
      data: { isActive: false },
    });
    expect(tx.customer).not.toHaveProperty('delete');
  });

  it('hides cross-shop customer IDs and denies nonmembers', async () => {
    tx.customer.findFirst.mockResolvedValueOnce(null);
    await expect(service.findOne('user_1', 'shop_2', 'customer_1')).rejects.toBeInstanceOf(NotFoundException);
    tx.shopMember.findFirst.mockResolvedValueOnce(null);
    await expect(service.findAll('user_1', 'shop_private', {})).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.customer.findMany).not.toHaveBeenCalled();
  });
});
