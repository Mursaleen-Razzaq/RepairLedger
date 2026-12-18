import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';
import {
  assertShopPermission,
  assertRolePermission,
  SHOP_PERMISSIONS,
  type ShopPermission,
} from './permissions';
import { REQUIRED_SHOP_PERMISSIONS } from './require-permissions.decorator';

@Injectable()
export class ShopAuthorizationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const permissions = this.reflector.getAllAndOverride<ShopPermission[]>(
      REQUIRED_SHOP_PERMISSIONS,
      [context.getHandler(), context.getClass()],
    );
    if (!permissions?.length) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user?.id) {
      throw new UnauthorizedException('A valid authenticated user is required.');
    }

    const shopId = request.params.shopId;
    if (typeof shopId !== 'string' || shopId.length === 0) {
      if (
        permissions.every(
          (permission) => permission === SHOP_PERMISSIONS.SHOP_READ,
        )
      ) {
        return true;
      }
      throw new NotFoundException('Shop not found.');
    }

    const membership = await assertShopPermission(
      this.prisma,
      request.user.id,
      shopId,
      permissions[0],
    );
    for (const permission of permissions.slice(1)) {
      assertRolePermission(membership.role, permission);
    }
    return true;
  }
}
