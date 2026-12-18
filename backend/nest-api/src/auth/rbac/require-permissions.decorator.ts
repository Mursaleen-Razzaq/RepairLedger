import { SetMetadata } from '@nestjs/common';
import type { ShopPermission } from './permissions';

export const REQUIRED_SHOP_PERMISSIONS = 'requiredShopPermissions';

export const RequirePermissions = (...permissions: ShopPermission[]) =>
  SetMetadata(REQUIRED_SHOP_PERMISSIONS, permissions);
