import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import { Prisma, ShopRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ShopsService } from './shops.service';

describe('ShopsService', () => {
  let service: ShopsService;
  let transaction: {
    user: { findFirst: jest.Mock };
    shop: { create: jest.Mock };
    shopMember: {
      create: jest.Mock;
      findFirst: jest.Mock;
      findUnique: jest.Mock;
    };
  };
  let prisma: {
    $transaction: jest.Mock;
    shopMember: { findMany: jest.Mock; findFirst: jest.Mock };
  };

  const shopRecord = {
    id: 'shop_alpha',
    name: 'Alpha Repair',
    slug: 'alpha-repair',
    email: null,
    phone: null,
    address: null,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  beforeEach(() => {
    transaction = {
      user: { findFirst: jest.fn() },
      shop: { create: jest.fn() },
      shopMember: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
      },
    };
    prisma = {
      $transaction: jest.fn(async (callback) => callback(transaction)),
      shopMember: { findMany: jest.fn(), findFirst: jest.fn() },
    };
    service = new ShopsService(prisma as unknown as PrismaService);
  });

  it('creates a shop and assigns its authenticated creator as OWNER in one transaction', async () => {
    transaction.user.findFirst.mockResolvedValue({ id: 'user_owner' });
    transaction.shop.create.mockResolvedValue(shopRecord);
    transaction.shopMember.create.mockResolvedValue({
      shopId: shopRecord.id,
      userId: 'user_owner',
      role: ShopRole.OWNER,
    });

    const result = await service.create('user_owner', {
      name: 'Alpha Repair',
    });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(transaction.shop.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: 'Alpha Repair',
          slug: 'alpha-repair',
        }),
      }),
    );
    expect(transaction.shopMember.create).toHaveBeenCalledWith({
      data: {
        shopId: shopRecord.id,
        userId: 'user_owner',
        role: ShopRole.OWNER,
      },
    });
    expect(result.role).toBe(ShopRole.OWNER);
    expect(result).not.toHaveProperty('passwordHash');
  });

  it('maps a duplicate shop slug constraint to HTTP conflict', async () => {
    transaction.user.findFirst.mockResolvedValue({ id: 'user_owner' });
    transaction.shop.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '6.19.3',
        meta: { target: ['slug'] },
      }),
    );

    await expect(
      service.create('user_owner', {
        name: 'Alpha Repair',
        slug: 'alpha-repair',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.shopMember.create).not.toHaveBeenCalled();
  });

  it('lists only shops associated with the authenticated user memberships', async () => {
    prisma.shopMember.findMany.mockResolvedValue([
      { role: ShopRole.OWNER, shop: shopRecord },
    ]);

    const result = await service.findAllForUser('user_owner');

    expect(prisma.shopMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'user_owner',
          user: { isActive: true },
          shop: { isActive: true },
        },
      }),
    );
    expect(result).toEqual([{ ...shopRecord, role: ShopRole.OWNER }]);
  });

  it('returns 404 when the user is not a member of the requested shop', async () => {
    prisma.shopMember.findFirst.mockResolvedValue(null);

    await expect(
      service.findOneForUser('user_other', shopRecord.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.shopMember.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          shopId: shopRecord.id,
          userId: 'user_other',
          user: { isActive: true },
          shop: { isActive: true },
        },
      }),
    );
  });

  it('does not reveal a shop across membership boundaries', async () => {
    prisma.shopMember.findFirst.mockResolvedValue(null);

    await expect(
      service.findOneForUser('user_alpha', 'shop_bravo'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.shopMember.findFirst.mock.calls[0][0].where).toMatchObject({
      shopId: 'shop_bravo',
      userId: 'user_alpha',
    });
  });

  it('rejects member additions from users who are not owners', async () => {
    transaction.shopMember.findFirst.mockResolvedValue({
      role: ShopRole.MANAGER,
    });

    await expect(
      service.addMember('user_manager', shopRecord.id, {
        email: 'staff@example.test',
        role: ShopRole.TECHNICIAN,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(transaction.user.findFirst).not.toHaveBeenCalled();
    expect(transaction.shopMember.create).not.toHaveBeenCalled();
  });

  it('does not allow owners to grant OWNER through member addition', async () => {
    await expect(
      service.addMember('user_owner', shopRecord.id, {
        email: 'other-owner@example.test',
        role: ShopRole.OWNER,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects duplicate memberships before attempting a second insert', async () => {
    transaction.shopMember.findFirst.mockResolvedValue({ role: ShopRole.OWNER });
    transaction.user.findFirst.mockResolvedValue({
      id: 'user_staff',
      name: 'Staff Member',
      email: 'staff@example.test',
    });
    transaction.shopMember.findUnique.mockResolvedValue({ id: 'membership_1' });

    await expect(
      service.addMember('user_owner', shopRecord.id, {
        email: 'staff@example.test',
        role: ShopRole.TECHNICIAN,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.shopMember.create).not.toHaveBeenCalled();
  });

  it('maps a concurrent duplicate membership constraint to HTTP conflict', async () => {
    transaction.shopMember.findFirst.mockResolvedValue({ role: ShopRole.OWNER });
    transaction.user.findFirst.mockResolvedValue({
      id: 'user_staff',
      name: 'Staff Member',
      email: 'staff@example.test',
    });
    transaction.shopMember.findUnique.mockResolvedValue(null);
    transaction.shopMember.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '6.19.3',
        meta: { target: ['shopId', 'userId'] },
      }),
    );

    await expect(
      service.addMember('user_owner', shopRecord.id, {
        email: 'staff@example.test',
        role: ShopRole.TECHNICIAN,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
