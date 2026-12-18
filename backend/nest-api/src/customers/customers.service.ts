import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  assertShopPermission,
  SHOP_PERMISSIONS,
} from '../auth/rbac/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { ListCustomersDto } from './dto/list-customers.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';

const CUSTOMER_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  address: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, shopId: string, dto: CreateCustomerDto) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        await assertShopPermission(
          transaction,
          userId,
          shopId,
          SHOP_PERMISSIONS.CUSTOMERS_WRITE,
        );

        return transaction.customer.create({
          data: {
            shopId,
            name: dto.name.trim(),
            email: dto.email?.trim().toLowerCase() || null,
            phone: dto.phone.trim(),
            address: dto.address?.trim() || null,
          },
          select: CUSTOMER_SELECT,
        });
      });
    } catch (error) {
      if (this.isForeignKeyError(error)) {
        throw new NotFoundException('Shop not found.');
      }

      throw error;
    }
  }

  async findAll(userId: string, shopId: string, query: ListCustomersDto) {
    return this.prisma.$transaction(async (transaction) => {
      await assertShopPermission(
        transaction,
        userId,
        shopId,
        SHOP_PERMISSIONS.CUSTOMERS_READ,
      );

      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const search = query.search?.trim();
      const where: Prisma.CustomerWhereInput = {
        shopId,
        isActive: true,
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { email: { contains: search, mode: 'insensitive' } },
                { phone: { contains: search } },
              ],
            }
          : {}),
      };

      const [data, total] = await Promise.all([
        transaction.customer.findMany({
          where,
          select: CUSTOMER_SELECT,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        transaction.customer.count({ where }),
      ]);

      return {
        data,
        meta: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      };
    });
  }

  async findOne(userId: string, shopId: string, customerId: string) {
    return this.prisma.$transaction(async (transaction) => {
      await assertShopPermission(
        transaction,
        userId,
        shopId,
        SHOP_PERMISSIONS.CUSTOMERS_READ,
      );

      const customer = await transaction.customer.findFirst({
        where: { id: customerId, shopId, isActive: true },
        select: CUSTOMER_SELECT,
      });

      if (!customer) {
        throw new NotFoundException('Customer not found.');
      }

      return customer;
    });
  }

  async update(
    userId: string,
    shopId: string,
    customerId: string,
    dto: UpdateCustomerDto,
  ) {
    const data: Prisma.CustomerUpdateManyMutationInput = {};

    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.email !== undefined) {
      data.email = dto.email?.trim().toLowerCase() || null;
    }
    if (dto.phone !== undefined) data.phone = dto.phone.trim();
    if (dto.address !== undefined) {
      data.address = dto.address?.trim() || null;
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('At least one customer field is required.');
    }

    return this.prisma.$transaction(async (transaction) => {
      await assertShopPermission(
        transaction,
        userId,
        shopId,
        SHOP_PERMISSIONS.CUSTOMERS_WRITE,
      );

      const result = await transaction.customer.updateMany({
        where: { id: customerId, shopId, isActive: true },
        data,
      });

      if (result.count === 0) {
        throw new NotFoundException('Customer not found.');
      }

      const customer = await transaction.customer.findFirst({
        where: { id: customerId, shopId, isActive: true },
        select: CUSTOMER_SELECT,
      });

      if (!customer) {
        throw new NotFoundException('Customer not found.');
      }

      return customer;
    });
  }

  async remove(userId: string, shopId: string, customerId: string) {
    return this.prisma.$transaction(async (transaction) => {
      await assertShopPermission(
        transaction,
        userId,
        shopId,
        SHOP_PERMISSIONS.CUSTOMERS_WRITE,
      );

      const result = await transaction.customer.updateMany({
        where: { id: customerId, shopId, isActive: true },
        data: { isActive: false },
      });

      if (result.count === 0) {
        throw new NotFoundException('Customer not found.');
      }

      const customer = await transaction.customer.findFirst({
        where: { id: customerId, shopId, isActive: false },
        select: CUSTOMER_SELECT,
      });

      if (!customer) {
        throw new NotFoundException('Customer not found.');
      }

      return customer;
    });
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
