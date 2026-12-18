import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma, ShopRole } from '@prisma/client';

export const SHOP_PERMISSIONS = {
  SHOP_READ: 'shop:read',
  MEMBERS_MANAGE: 'shop:members:manage',
  CUSTOMERS_READ: 'customers:read',
  CUSTOMERS_WRITE: 'customers:write',
  DEVICES_READ: 'devices:read',
  DEVICES_WRITE: 'devices:write',
  REPAIRS_READ: 'repairs:read',
  REPAIRS_CREATE: 'repairs:create',
  REPAIRS_UPDATE: 'repairs:update',
  REPAIRS_STATUS_UPDATE: 'repairs:status:update',
  REPAIRS_CANCEL: 'repairs:cancel',
  REPAIRS_TRACKING_LINK: 'repairs:tracking-link',
  DIAGNOSES_READ: 'diagnoses:read',
  DIAGNOSES_MANAGE: 'diagnoses:manage',
  ESTIMATES_READ: 'estimates:read',
  ESTIMATES_MANAGE: 'estimates:manage',
  INVOICES_READ: 'invoices:read',
  INVOICES_CREATE: 'invoices:create',
  PAYMENTS_READ: 'payments:read',
  PAYMENTS_RECORD: 'payments:record',
  PAYMENTS_VOID: 'payments:void',
} as const;

export type ShopPermission =
  (typeof SHOP_PERMISSIONS)[keyof typeof SHOP_PERMISSIONS];

const OWNER_PERMISSIONS = Object.values(SHOP_PERMISSIONS);
const MANAGER_PERMISSIONS: ShopPermission[] = [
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
];

export const ROLE_PERMISSIONS: Readonly<
  Record<ShopRole, ReadonlySet<ShopPermission>>
> = {
  [ShopRole.OWNER]: new Set(OWNER_PERMISSIONS),
  [ShopRole.ADMIN]: new Set(MANAGER_PERMISSIONS),
  [ShopRole.MANAGER]: new Set(MANAGER_PERMISSIONS),
  [ShopRole.RECEPTIONIST]: new Set([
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
  ]),
  [ShopRole.TECHNICIAN]: new Set([
    SHOP_PERMISSIONS.SHOP_READ,
    SHOP_PERMISSIONS.CUSTOMERS_READ,
    SHOP_PERMISSIONS.DEVICES_READ,
    SHOP_PERMISSIONS.REPAIRS_READ,
    SHOP_PERMISSIONS.REPAIRS_STATUS_UPDATE,
    SHOP_PERMISSIONS.DIAGNOSES_READ,
    SHOP_PERMISSIONS.ESTIMATES_READ,
    SHOP_PERMISSIONS.INVOICES_READ,
    SHOP_PERMISSIONS.PAYMENTS_READ,
  ]),
};

export function hasShopPermission(
  role: ShopRole,
  permission: ShopPermission,
): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

export function assertRolePermission(
  role: ShopRole,
  permission: ShopPermission,
  message = 'You do not have permission to perform this action.',
): void {
  if (!hasShopPermission(role, permission)) {
    throw new ForbiddenException(message);
  }
}

type ShopMemberReader = Pick<Prisma.TransactionClient, 'shopMember'>;

export async function assertShopPermission(
  client: ShopMemberReader,
  userId: string,
  shopId: string,
  permission: ShopPermission,
): Promise<{ id: string; role: ShopRole }> {
  const membership = await client.shopMember.findFirst({
    where: {
      userId,
      shopId,
      user: { isActive: true },
      shop: { isActive: true },
    },
    select: { id: true, role: true },
  });

  if (!membership) {
    throw new NotFoundException('Shop not found.');
  }

  assertRolePermission(membership.role, permission);
  return membership;
}
