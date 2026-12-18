import { ShopRole } from '@prisma/client';
import { NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import {
  assertShopPermission,
  hasShopPermission,
  ROLE_PERMISSIONS,
  SHOP_PERMISSIONS,
} from './permissions';

describe('shop role permissions', () => {
  const expectedPermissions: Record<ShopRole, readonly string[]> = {
    [ShopRole.OWNER]: Object.values(SHOP_PERMISSIONS),
    [ShopRole.ADMIN]: [
      SHOP_PERMISSIONS.SHOP_READ,
      SHOP_PERMISSIONS.CUSTOMERS_READ,
      SHOP_PERMISSIONS.CUSTOMERS_WRITE,
      SHOP_PERMISSIONS.DEVICES_READ,
      SHOP_PERMISSIONS.DEVICES_WRITE,
      SHOP_PERMISSIONS.REPAIRS_READ,
      SHOP_PERMISSIONS.REPAIRS_CREATE,
      SHOP_PERMISSIONS.REPAIRS_UPDATE,
      SHOP_PERMISSIONS.REPAIRS_STATUS_UPDATE,
      SHOP_PERMISSIONS.REPAIRS_CANCEL,
      SHOP_PERMISSIONS.REPAIRS_TRACKING_LINK,
      SHOP_PERMISSIONS.DIAGNOSES_READ,
      SHOP_PERMISSIONS.DIAGNOSES_MANAGE,
      SHOP_PERMISSIONS.ESTIMATES_READ,
      SHOP_PERMISSIONS.ESTIMATES_MANAGE,
      SHOP_PERMISSIONS.INVOICES_READ,
      SHOP_PERMISSIONS.INVOICES_CREATE,
    ],
    [ShopRole.MANAGER]: [
      SHOP_PERMISSIONS.SHOP_READ,
      SHOP_PERMISSIONS.CUSTOMERS_READ,
      SHOP_PERMISSIONS.CUSTOMERS_WRITE,
      SHOP_PERMISSIONS.DEVICES_READ,
      SHOP_PERMISSIONS.DEVICES_WRITE,
      SHOP_PERMISSIONS.REPAIRS_READ,
      SHOP_PERMISSIONS.REPAIRS_CREATE,
      SHOP_PERMISSIONS.REPAIRS_UPDATE,
      SHOP_PERMISSIONS.REPAIRS_STATUS_UPDATE,
      SHOP_PERMISSIONS.REPAIRS_CANCEL,
      SHOP_PERMISSIONS.REPAIRS_TRACKING_LINK,
      SHOP_PERMISSIONS.DIAGNOSES_READ,
      SHOP_PERMISSIONS.DIAGNOSES_MANAGE,
      SHOP_PERMISSIONS.ESTIMATES_READ,
      SHOP_PERMISSIONS.ESTIMATES_MANAGE,
      SHOP_PERMISSIONS.INVOICES_READ,
      SHOP_PERMISSIONS.INVOICES_CREATE,
    ],
    [ShopRole.RECEPTIONIST]: [
      SHOP_PERMISSIONS.SHOP_READ,
      SHOP_PERMISSIONS.CUSTOMERS_READ,
      SHOP_PERMISSIONS.CUSTOMERS_WRITE,
      SHOP_PERMISSIONS.DEVICES_READ,
      SHOP_PERMISSIONS.DEVICES_WRITE,
      SHOP_PERMISSIONS.REPAIRS_READ,
      SHOP_PERMISSIONS.REPAIRS_CREATE,
      SHOP_PERMISSIONS.DIAGNOSES_READ,
      SHOP_PERMISSIONS.ESTIMATES_READ,
      SHOP_PERMISSIONS.INVOICES_READ,
    ],
    [ShopRole.TECHNICIAN]: [
      SHOP_PERMISSIONS.SHOP_READ,
      SHOP_PERMISSIONS.CUSTOMERS_READ,
      SHOP_PERMISSIONS.DEVICES_READ,
      SHOP_PERMISSIONS.REPAIRS_READ,
      SHOP_PERMISSIONS.REPAIRS_STATUS_UPDATE,
      SHOP_PERMISSIONS.DIAGNOSES_READ,
      SHOP_PERMISSIONS.ESTIMATES_READ,
      SHOP_PERMISSIONS.INVOICES_READ,
      SHOP_PERMISSIONS.PAYMENTS_READ,
    ],
  };

  it.each(Object.values(ShopRole))('defines the complete %s permission set', (role) => {
    expect([...ROLE_PERMISSIONS[role]].sort()).toEqual(
      [...expectedPermissions[role]].sort(),
    );
  });

  it('rejects inactive or missing memberships before granting a service permission', async () => {
    const shopMember = { findFirst: jest.fn().mockResolvedValue(null) };

    await expect(
      assertShopPermission(
        { shopMember } as never,
        'user_1',
        'shop_1',
        SHOP_PERMISSIONS.CUSTOMERS_READ,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(shopMember.findFirst).toHaveBeenCalledWith({
      where: {
        userId: 'user_1',
        shopId: 'shop_1',
        user: { isActive: true },
        shop: { isActive: true },
      },
      select: { id: true, role: true },
    });
  });

  it.each([
    [ShopRole.OWNER, SHOP_PERMISSIONS.MEMBERS_MANAGE, true],
    [ShopRole.ADMIN, SHOP_PERMISSIONS.MEMBERS_MANAGE, false],
    [ShopRole.MANAGER, SHOP_PERMISSIONS.MEMBERS_MANAGE, false],
    [ShopRole.RECEPTIONIST, SHOP_PERMISSIONS.MEMBERS_MANAGE, false],
    [ShopRole.TECHNICIAN, SHOP_PERMISSIONS.MEMBERS_MANAGE, false],
    [ShopRole.RECEPTIONIST, SHOP_PERMISSIONS.CUSTOMERS_WRITE, true],
    [ShopRole.TECHNICIAN, SHOP_PERMISSIONS.CUSTOMERS_WRITE, false],
    [ShopRole.RECEPTIONIST, SHOP_PERMISSIONS.REPAIRS_CREATE, true],
    [ShopRole.RECEPTIONIST, SHOP_PERMISSIONS.REPAIRS_STATUS_UPDATE, false],
    [ShopRole.TECHNICIAN, SHOP_PERMISSIONS.REPAIRS_STATUS_UPDATE, true],
    [ShopRole.TECHNICIAN, SHOP_PERMISSIONS.ESTIMATES_MANAGE, false],
    [ShopRole.RECEPTIONIST, SHOP_PERMISSIONS.INVOICES_CREATE, false],
    [ShopRole.TECHNICIAN, SHOP_PERMISSIONS.PAYMENTS_READ, true],
    [ShopRole.TECHNICIAN, SHOP_PERMISSIONS.PAYMENTS_RECORD, false],
    [ShopRole.ADMIN, SHOP_PERMISSIONS.PAYMENTS_READ, false],
    [ShopRole.OWNER, SHOP_PERMISSIONS.PAYMENTS_VOID, true],
  ])('evaluates %s permission %s as %s', (role, permission, expected) => {
    expect(hasShopPermission(role, permission)).toBe(expected);
  });
});
