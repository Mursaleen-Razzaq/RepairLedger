import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, ShopRole } from '@prisma/client';
import {
  assertRolePermission,
  assertShopPermission,
  hasShopPermission,
  SHOP_PERMISSIONS,
} from '../auth/rbac/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { AddShopMemberDto } from './dto/add-shop-member.dto';
import { CreateShopDto } from './dto/create-shop.dto';

const SHOP_SELECT = {
  id: true,
  name: true,
  slug: true,
  email: true,
  phone: true,
  address: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class ShopsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateShopDto) {
    const slug = dto.slug?.trim() || this.slugFromName(dto.name);

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const activeUser = await transaction.user.findFirst({
          where: { id: userId, isActive: true },
          select: { id: true },
        });

        if (!activeUser) {
          throw new UnauthorizedException('The authenticated account is unavailable.');
        }

        const shop = await transaction.shop.create({
          data: {
            name: dto.name.trim(),
            slug,
            email: dto.email?.trim().toLowerCase() || null,
            phone: dto.phone?.trim() || null,
            address: dto.address?.trim() || null,
          },
          select: SHOP_SELECT,
        });

        await transaction.shopMember.create({
          data: {
            shopId: shop.id,
            userId,
            role: ShopRole.OWNER,
          },
        });

        return { ...shop, role: ShopRole.OWNER };
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException('A shop with this slug already exists.');
      }

      throw error;
    }
  }

  async findAllForUser(userId: string) {
    const memberships = await this.prisma.shopMember.findMany({
      where: {
        userId,
        user: { isActive: true },
        shop: { isActive: true },
      },
      select: {
        role: true,
        shop: { select: SHOP_SELECT },
      },
      orderBy: { createdAt: 'asc' },
    });

    return memberships
      .filter(({ role }) => hasShopPermission(role, SHOP_PERMISSIONS.SHOP_READ))
      .map(({ role, shop }) => ({ ...shop, role }));
  }

  async findOneForUser(userId: string, shopId: string) {
    const membership = await this.prisma.shopMember.findFirst({
      where: {
        shopId,
        userId,
        user: { isActive: true },
        shop: { isActive: true },
      },
      select: {
        role: true,
        shop: { select: SHOP_SELECT },
      },
    });

    if (!membership) {
      throw new NotFoundException('Shop not found.');
    }
    assertRolePermission(membership.role, SHOP_PERMISSIONS.SHOP_READ);

    return { ...membership.shop, role: membership.role };
  }

  async addMember(
    ownerId: string,
    shopId: string,
    dto: AddShopMemberDto,
  ) {
    if (dto.role === ShopRole.OWNER) {
      throw new BadRequestException(
        'OWNER membership cannot be granted through member addition.',
      );
    }

    try {
      return await this.prisma.$transaction(async (transaction) => {
        await assertShopPermission(
          transaction,
          ownerId,
          shopId,
          SHOP_PERMISSIONS.MEMBERS_MANAGE,
        );

        const user = await transaction.user.findFirst({
          where: {
            email: dto.email.trim().toLowerCase(),
            isActive: true,
          },
          select: { id: true, name: true, email: true },
        });

        if (!user) {
          throw new NotFoundException('Active user not found.');
        }

        const existingMembership = await transaction.shopMember.findUnique({
          where: {
            shopId_userId: { shopId, userId: user.id },
          },
          select: { id: true },
        });

        if (existingMembership) {
          throw new ConflictException('This user is already a shop member.');
        }

        const membership = await transaction.shopMember.create({
          data: {
            shopId,
            userId: user.id,
            role: dto.role,
          },
          select: {
            role: true,
            createdAt: true,
            user: { select: { id: true, name: true, email: true } },
          },
        });

        return membership;
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException('This user is already a shop member.');
      }

      if (this.isForeignKeyError(error)) {
        throw new NotFoundException('Shop or active user not found.');
      }

      throw error;
    }
  }

  private slugFromName(name: string): string {
    const slug = name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 100)
      .replace(/-+$/g, '');

    return slug || 'shop';
  }

  private isUniqueConstraintError(
    error: unknown,
  ): error is Prisma.PrismaClientKnownRequestError {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }

  private isForeignKeyError(
    error: unknown,
  ): error is Prisma.PrismaClientKnownRequestError {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2003'
    );
  }
}
