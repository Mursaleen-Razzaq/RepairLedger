import {
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { jest } from '@jest/globals';
import { ShopRole } from '@prisma/client';
import { ShopAuthorizationGuard } from './shop-authorization.guard';
import { SHOP_PERMISSIONS } from './permissions';

describe('ShopAuthorizationGuard', () => {
  const handler = () => undefined;
  const controller = class {};
  let guard: ShopAuthorizationGuard;
  let reflector: { getAllAndOverride: jest.Mock };
  let prisma: { shopMember: { findFirst: jest.Mock } };
  let context: ExecutionContext;

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() };
    prisma = {
      shopMember: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'membership_1', role: ShopRole.OWNER }),
      },
    };
    const request = { user: { id: 'user_1' }, params: { shopId: 'shop_1' } };
    context = {
      getHandler: () => handler,
      getClass: () => controller,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    guard = new ShopAuthorizationGuard(reflector as never, prisma as never);
  });

  it('resolves permissions against the active membership for the requested shop', async () => {
    reflector.getAllAndOverride.mockReturnValue([
      SHOP_PERMISSIONS.CUSTOMERS_WRITE,
    ]);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(prisma.shopMember.findFirst).toHaveBeenCalledWith({
      where: {
        userId: 'user_1',
        shopId: 'shop_1',
        user: { isActive: true },
        shop: { isActive: true },
      },
      select: { id: true, role: true },
    });
  });

  it('denies a member whose role lacks the required permission', async () => {
    reflector.getAllAndOverride.mockReturnValue([
      SHOP_PERMISSIONS.CUSTOMERS_WRITE,
    ]);
    prisma.shopMember.findFirst.mockResolvedValue({
      id: 'membership_1',
      role: ShopRole.TECHNICIAN,
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('hides shops with no active membership', async () => {
    reflector.getAllAndOverride.mockReturnValue([SHOP_PERMISSIONS.SHOP_READ]);
    prisma.shopMember.findFirst.mockResolvedValue(null);

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('does not impose shop-member authorization without permission metadata', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(prisma.shopMember.findFirst).not.toHaveBeenCalled();
  });

  it('allows the authenticated user to list only their own shops', async () => {
    reflector.getAllAndOverride.mockReturnValue([SHOP_PERMISSIONS.SHOP_READ]);
    const request = context
      .switchToHttp()
      .getRequest<{ params: Record<string, string> }>();
    delete request.params.shopId;

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(prisma.shopMember.findFirst).not.toHaveBeenCalled();
  });
});
