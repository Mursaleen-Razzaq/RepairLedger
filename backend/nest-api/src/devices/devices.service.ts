import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { assertShopPermission, SHOP_PERMISSIONS } from '../auth/rbac/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { CreateDeviceDto } from './dto/create-device.dto';
import { ListDevicesDto } from './dto/list-devices.dto';
import { UpdateDeviceDto } from './dto/update-device.dto';

const DEVICE_SELECT = {
  id: true,
  customerId: true,
  type: true,
  brand: true,
  model: true,
  serialNumber: true,
  color: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class DevicesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, shopId: string, dto: CreateDeviceDto) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        await assertShopPermission(
          transaction,
          userId,
          shopId,
          SHOP_PERMISSIONS.DEVICES_WRITE,
        );
        await this.assertActiveCustomer(transaction, shopId, dto.customerId);

        return transaction.device.create({
          data: {
            shopId,
            customerId: dto.customerId,
            type: dto.type,
            brand: this.optionalText(dto.brand),
            model: this.optionalText(dto.model),
            serialNumber: this.optionalText(dto.serialNumber),
            color: this.optionalText(dto.color),
            description: this.optionalText(dto.description),
          },
          select: DEVICE_SELECT,
        });
      });
    } catch (error) {
      if (this.isForeignKeyError(error)) {
        throw new NotFoundException('Shop or customer not found.');
      }
      throw error;
    }
  }

  async findAll(userId: string, shopId: string, query: ListDevicesDto) {
    return this.prisma.$transaction(async (transaction) => {
      await assertShopPermission(
        transaction,
        userId,
        shopId,
        SHOP_PERMISSIONS.DEVICES_READ,
      );
      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const search = query.search?.trim();
      const where: Prisma.DeviceWhereInput = {
        shopId,
        isActive: true,
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(search
          ? {
              OR: [
                { brand: { contains: search, mode: 'insensitive' } },
                { model: { contains: search, mode: 'insensitive' } },
                { serialNumber: { contains: search, mode: 'insensitive' } },
                { color: { contains: search, mode: 'insensitive' } },
                { description: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [data, total] = await Promise.all([
        transaction.device.findMany({
          where,
          select: DEVICE_SELECT,
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        transaction.device.count({ where }),
      ]);
      return {
        data,
        meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
      };
    });
  }

  async findOne(userId: string, shopId: string, deviceId: string) {
    return this.prisma.$transaction(async (transaction) => {
      await assertShopPermission(
        transaction,
        userId,
        shopId,
        SHOP_PERMISSIONS.DEVICES_READ,
      );
      const device = await transaction.device.findFirst({
        where: { id: deviceId, shopId, isActive: true },
        select: DEVICE_SELECT,
      });
      if (!device) throw new NotFoundException('Device not found.');
      return device;
    });
  }

  async update(
    userId: string,
    shopId: string,
    deviceId: string,
    dto: UpdateDeviceDto,
  ) {
    const data: Prisma.DeviceUncheckedUpdateManyInput = {};
    if (dto.type !== undefined) data.type = dto.type;
    if (dto.brand !== undefined) data.brand = this.optionalText(dto.brand);
    if (dto.model !== undefined) data.model = this.optionalText(dto.model);
    if (dto.serialNumber !== undefined)
      data.serialNumber = this.optionalText(dto.serialNumber);
    if (dto.color !== undefined) data.color = this.optionalText(dto.color);
    if (dto.description !== undefined)
      data.description = this.optionalText(dto.description);
    if (dto.customerId !== undefined) data.customerId = dto.customerId;
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('At least one device field is required.');
    }

    return this.prisma.$transaction(async (transaction) => {
      await assertShopPermission(
        transaction,
        userId,
        shopId,
        SHOP_PERMISSIONS.DEVICES_WRITE,
      );
      if (dto.customerId !== undefined) {
        await this.assertActiveCustomer(transaction, shopId, dto.customerId);
      }
      const result = await transaction.device.updateMany({
        where: { id: deviceId, shopId, isActive: true },
        data,
      });
      if (result.count === 0) throw new NotFoundException('Device not found.');
      const device = await transaction.device.findFirst({
        where: { id: deviceId, shopId, isActive: true },
        select: DEVICE_SELECT,
      });
      if (!device) throw new NotFoundException('Device not found.');
      return device;
    });
  }

  async remove(userId: string, shopId: string, deviceId: string) {
    return this.prisma.$transaction(async (transaction) => {
      await assertShopPermission(
        transaction,
        userId,
        shopId,
        SHOP_PERMISSIONS.DEVICES_WRITE,
      );
      const result = await transaction.device.updateMany({
        where: { id: deviceId, shopId, isActive: true },
        data: { isActive: false },
      });
      if (result.count === 0) throw new NotFoundException('Device not found.');
      const device = await transaction.device.findFirst({
        where: { id: deviceId, shopId, isActive: false },
        select: DEVICE_SELECT,
      });
      if (!device) throw new NotFoundException('Device not found.');
      return device;
    });
  }

  private async assertActiveCustomer(
    transaction: Prisma.TransactionClient,
    shopId: string,
    customerId: string,
  ) {
    const customer = await transaction.customer.findFirst({
      where: { id: customerId, shopId, isActive: true },
      select: { id: true },
    });
    if (customer) return;
    const inactiveCustomer = await transaction.customer.findFirst({
      where: { id: customerId, shopId, isActive: false },
      select: { id: true },
    });
    if (inactiveCustomer) {
      throw new BadRequestException('Customer is inactive.');
    }
    throw new NotFoundException('Customer not found.');
  }

  private optionalText(value: string | null | undefined) {
    return value?.trim() || null;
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
