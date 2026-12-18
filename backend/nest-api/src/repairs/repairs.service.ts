import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, RepairStatus, ShopRole } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { assertShopPermission, SHOP_PERMISSIONS } from '../auth/rbac/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { CreateRepairDto } from './dto/create-repair.dto';
import { ListRepairsDto } from './dto/list-repairs.dto';
import { UpdateRepairDto } from './dto/update-repair.dto';

const REPAIR_SELECT = {
  id: true,
  ticketNumber: true,
  publicTrackingId: true,
  title: true,
  problemDescription: true,
  status: true,
  receivedAt: true,
  expectedAt: true,
  completedAt: true,
  estimatedCost: true,
  finalCost: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { id: true, name: true } },
  device: {
    select: {
      id: true,
      type: true,
      brand: true,
      model: true,
      serialNumber: true,
    },
  },
  diagnosis: {
    where: { archivedAt: null },
    select: {
      technician: { select: { id: true, name: true } },
    },
  },
} as const;

const TRANSITIONS: Record<RepairStatus, readonly RepairStatus[]> = {
  RECEIVED: [RepairStatus.DIAGNOSING, RepairStatus.CANCELLED],
  DIAGNOSING: [
    RepairStatus.WAITING_FOR_APPROVAL,
    RepairStatus.WAITING_FOR_PARTS,
    RepairStatus.IN_PROGRESS,
    RepairStatus.CANCELLED,
  ],
  WAITING_FOR_APPROVAL: [
    RepairStatus.APPROVED,
    RepairStatus.DIAGNOSING,
    RepairStatus.CANCELLED,
  ],
  APPROVED: [
    RepairStatus.WAITING_FOR_PARTS,
    RepairStatus.IN_PROGRESS,
    RepairStatus.CANCELLED,
  ],
  WAITING_FOR_PARTS: [RepairStatus.IN_PROGRESS, RepairStatus.CANCELLED],
  IN_PROGRESS: [
    RepairStatus.WAITING_FOR_PARTS,
    RepairStatus.REPAIRED,
    RepairStatus.CANCELLED,
  ],
  REPAIRED: [RepairStatus.READY_FOR_PICKUP, RepairStatus.IN_PROGRESS],
  READY_FOR_PICKUP: [RepairStatus.COMPLETED, RepairStatus.IN_PROGRESS],
  COMPLETED: [],
  CANCELLED: [],
};

const ASSIGNABLE_ROLES: ShopRole[] = [
  ShopRole.OWNER,
  ShopRole.ADMIN,
  ShopRole.MANAGER,
  ShopRole.TECHNICIAN,
];

const TECHNICIAN_TRANSITIONS: Partial<
  Record<RepairStatus, readonly RepairStatus[]>
> = {
  [RepairStatus.DIAGNOSING]: [
    RepairStatus.WAITING_FOR_PARTS,
    RepairStatus.IN_PROGRESS,
  ],
  [RepairStatus.WAITING_FOR_PARTS]: [RepairStatus.IN_PROGRESS],
  [RepairStatus.IN_PROGRESS]: [RepairStatus.REPAIRED],
  [RepairStatus.REPAIRED]: [RepairStatus.READY_FOR_PICKUP],
};

@Injectable()
export class RepairsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, shopId: string, dto: CreateRepairDto) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          await assertShopPermission(
            tx,
            userId,
            shopId,
            SHOP_PERMISSIONS.REPAIRS_CREATE,
          );
          const device = await tx.device.findFirst({
            where: { id: dto.deviceId, shopId },
            select: {
              id: true,
              customerId: true,
              isActive: true,
              customer: { select: { isActive: true } },
            },
          });
          if (!device) throw new NotFoundException('Device not found.');
          if (!device.isActive) throw new BadRequestException('Device is inactive.');
          if (!device.customer.isActive) {
            throw new BadRequestException('The device customer is inactive.');
          }
          return tx.repairTicket.create({
            data: {
              shopId,
              customerId: device.customerId,
              deviceId: device.id,
              ticketNumber: this.makeTicketNumber(),
              title: dto.title.trim(),
              problemDescription: dto.problemDescription.trim(),
              ...(dto.expectedAt ? { expectedAt: new Date(dto.expectedAt) } : {}),
            },
            select: REPAIR_SELECT,
          });
        });
      } catch (error) {
        if (!this.isUniqueConstraintError(error)) throw error;
      }
    }
    throw new ConflictException('Could not generate a unique repair ticket number.');
  }

  async issueTrackingLink(userId: string, shopId: string, repairId: string) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const trackingToken = randomBytes(32).toString('base64url');
      const trackingTokenHash = createHash('sha256').update(trackingToken).digest('hex');
      try {
        return await this.prisma.$transaction(async (tx) => {
          await assertShopPermission(
            tx,
            userId,
            shopId,
            SHOP_PERMISSIONS.REPAIRS_TRACKING_LINK,
          );
          const repair = await tx.repairTicket.findFirst({
            where: { id: repairId, shopId },
            select: { id: true, trackingTokenHash: true },
          });
          if (!repair) throw new NotFoundException('Repair ticket not found.');

          const updated = await tx.repairTicket.updateMany({
            where: { id: repair.id, shopId, trackingTokenHash: repair.trackingTokenHash },
            data: { trackingTokenHash },
          });
          if (updated.count === 0) {
            throw new ConflictException('The tracking link changed. Please retry the request.');
          }

          return {
            trackingToken,
            trackingUrl: `/track#${trackingToken}`,
          };
        });
      } catch (error) {
        if (!this.isUniqueConstraintError(error)) throw error;
      }
    }
    throw new ConflictException('Unable to issue a tracking link. Please retry the request.');
  }

  async findAll(userId: string, shopId: string, query: ListRepairsDto) {
    return this.prisma.$transaction(async (tx) => {
      const membership = await assertShopPermission(
        tx,
        userId,
        shopId,
        SHOP_PERMISSIONS.REPAIRS_READ,
      );
      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const search = query.search?.trim();
      const where: Prisma.RepairTicketWhereInput = {
        shopId,
        ...(membership.role === ShopRole.TECHNICIAN
          ? { diagnosis: { is: { technicianId: userId } } }
          : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.deviceId ? { deviceId: query.deviceId } : {}),
        ...(search
          ? {
              OR: [
                { ticketNumber: { contains: search, mode: 'insensitive' } },
                { title: { contains: search, mode: 'insensitive' } },
                { problemDescription: { contains: search, mode: 'insensitive' } },
                { customer: { name: { contains: search, mode: 'insensitive' } } },
                { device: { brand: { contains: search, mode: 'insensitive' } } },
                { device: { model: { contains: search, mode: 'insensitive' } } },
                { device: { serialNumber: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };
      const [data, total] = await Promise.all([
        tx.repairTicket.findMany({
          where,
          select: REPAIR_SELECT,
          orderBy: [{ receivedAt: 'desc' }, { id: 'asc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        tx.repairTicket.count({ where }),
      ]);
      return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
    });
  }

  async findOne(userId: string, shopId: string, repairId: string) {
    return this.prisma.$transaction(async (tx) => {
      const membership = await assertShopPermission(
        tx,
        userId,
        shopId,
        SHOP_PERMISSIONS.REPAIRS_READ,
      );
      const repair = await tx.repairTicket.findFirst({
        where: {
          id: repairId,
          shopId,
          ...(membership.role === ShopRole.TECHNICIAN
            ? { diagnosis: { is: { technicianId: userId } } }
            : {}),
        },
        select: REPAIR_SELECT,
      });
      if (!repair) throw new NotFoundException('Repair ticket not found.');
      return repair;
    });
  }

  async update(userId: string, shopId: string, repairId: string, dto: UpdateRepairDto) {
    const data: Prisma.RepairTicketUpdateManyMutationInput = {};
    if (dto.title !== undefined) data.title = dto.title.trim();
    if (dto.problemDescription !== undefined) data.problemDescription = dto.problemDescription.trim();
    if (dto.expectedAt !== undefined) data.expectedAt = dto.expectedAt ? new Date(dto.expectedAt) : null;
    if (Object.keys(data).length === 0 && dto.technicianId === undefined) {
      throw new BadRequestException('At least one repair field is required.');
    }

    return this.prisma.$transaction(async (tx) => {
      await assertShopPermission(
        tx,
        userId,
        shopId,
        SHOP_PERMISSIONS.REPAIRS_UPDATE,
      );
      if (dto.technicianId !== undefined) {
        const repairExists = await tx.repairTicket.findFirst({
          where: { id: repairId, shopId },
          select: { id: true },
        });
        if (!repairExists) throw new NotFoundException('Repair ticket not found.');
        if (dto.technicianId !== null) {
          const membership = await tx.shopMember.findFirst({
            where: {
              shopId,
              userId: dto.technicianId,
              role: { in: ASSIGNABLE_ROLES },
              user: { isActive: true },
              shop: { isActive: true },
            },
            select: { id: true },
          });
          if (!membership) {
            throw new BadRequestException('Technician must be an active member with an assignable shop role.');
          }
        }
        const diagnosis = await tx.diagnosis.findFirst({
          where: { repairTicketId: repairId, shopId, archivedAt: null },
          select: { id: true },
        });
        if (!diagnosis) {
          throw new BadRequestException('Create a diagnosis before assigning a technician.');
        }
        await tx.diagnosis.update({
          where: { id: diagnosis.id },
          data: { technicianId: dto.technicianId },
        });
      }
      if (Object.keys(data).length > 0) {
        const result = await tx.repairTicket.updateMany({
          where: { id: repairId, shopId },
          data,
        });
        if (result.count === 0) throw new NotFoundException('Repair ticket not found.');
      }
      const repair = await tx.repairTicket.findFirst({
        where: { id: repairId, shopId },
        select: REPAIR_SELECT,
      });
      if (!repair) throw new NotFoundException('Repair ticket not found.');
      return repair;
    });
  }

  async updateStatus(userId: string, shopId: string, repairId: string, nextStatus: RepairStatus) {
    return this.prisma.$transaction(async (tx) => {
      return this.transitionStatus(
        tx,
        userId,
        shopId,
        repairId,
        nextStatus,
        SHOP_PERMISSIONS.REPAIRS_STATUS_UPDATE,
      );
    });
  }

  async cancel(userId: string, shopId: string, repairId: string) {
    return this.prisma.$transaction(async (tx) =>
      this.transitionStatus(
        tx,
        userId,
        shopId,
        repairId,
        RepairStatus.CANCELLED,
        SHOP_PERMISSIONS.REPAIRS_CANCEL,
      ),
    );
  }

  private async transitionStatus(
    tx: Prisma.TransactionClient,
    userId: string,
    shopId: string,
    repairId: string,
    nextStatus: RepairStatus,
    permission: (typeof SHOP_PERMISSIONS)[keyof typeof SHOP_PERMISSIONS],
  ) {
    const membership = await assertShopPermission(
      tx,
      userId,
      shopId,
      permission,
    );
    const technician = membership.role === ShopRole.TECHNICIAN;
    const assignedRepairFilter = technician
      ? { diagnosis: { is: { technicianId: userId } } }
      : {};
    const current = await tx.repairTicket.findFirst({
      where: { id: repairId, shopId, ...assignedRepairFilter },
      select: { status: true },
    });
    if (!current) throw new NotFoundException('Repair ticket not found.');

    if (
      technician &&
      !TECHNICIAN_TRANSITIONS[current.status]?.includes(nextStatus)
    ) {
      throw new BadRequestException(
        `Technicians cannot transition repairs from ${current.status} to ${nextStatus}.`,
      );
    }
    if (!TRANSITIONS[current.status].includes(nextStatus)) {
      throw new BadRequestException(
        `Cannot transition repair from ${current.status} to ${nextStatus}.`,
      );
    }

    const result = await tx.repairTicket.updateMany({
      where: {
        id: repairId,
        shopId,
        status: current.status,
        ...assignedRepairFilter,
      },
      data: {
        status: nextStatus,
        ...(nextStatus === RepairStatus.COMPLETED
          ? { completedAt: new Date() }
          : {}),
      },
    });
    if (result.count === 0) {
      throw new ConflictException(
        'Repair status changed concurrently. Retry the request.',
      );
    }
    const repair = await tx.repairTicket.findFirst({
      where: { id: repairId, shopId, ...assignedRepairFilter },
      select: REPAIR_SELECT,
    });
    if (!repair) throw new NotFoundException('Repair ticket not found.');
    return repair;
  }

  private makeTicketNumber() {
    const date = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    return `RPR-${date}-${randomBytes(3).toString('hex').toUpperCase()}`;
  }

  private isUniqueConstraintError(error: unknown): error is Prisma.PrismaClientKnownRequestError {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }
}
