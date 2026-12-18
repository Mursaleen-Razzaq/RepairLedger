import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, RepairStatus, ShopRole } from '@prisma/client';
import { assertShopPermission, SHOP_PERMISSIONS } from '../auth/rbac/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { CreateDiagnosisDto } from './dto/create-diagnosis.dto';
import { UpdateDiagnosisDto } from './dto/update-diagnosis.dto';

const DIAGNOSIS_SELECT = {
  id: true,
  repairTicketId: true,
  findings: true,
  recommendedFix: true,
  internalNotes: true,
  createdAt: true,
  updatedAt: true,
  technician: { select: { id: true, name: true } },
} as const;

const LIMITED_DIAGNOSIS_SELECT = {
  id: true,
  repairTicketId: true,
  findings: true,
  recommendedFix: true,
  createdAt: true,
  updatedAt: true,
  technician: { select: { id: true, name: true } },
} as const;

@Injectable()
export class DiagnosesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, shopId: string, repairId: string, dto: CreateDiagnosisDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await assertShopPermission(
          tx,
          userId,
          shopId,
          SHOP_PERMISSIONS.DIAGNOSES_MANAGE,
        );
        const repair = await tx.repairTicket.findFirst({
          where: { id: repairId, shopId },
          select: { id: true, status: true },
        });
        if (!repair) throw new NotFoundException('Repair ticket not found.');

        if (repair.status === RepairStatus.RECEIVED) {
          const transitioned = await tx.repairTicket.updateMany({
            where: {
              id: repair.id,
              shopId,
              status: RepairStatus.RECEIVED,
            },
            data: { status: RepairStatus.DIAGNOSING },
          });
          if (transitioned.count === 0) {
            const current = await tx.repairTicket.findFirst({
              where: { id: repair.id, shopId },
              select: { status: true },
            });
            if (current?.status !== RepairStatus.DIAGNOSING) {
              throw new ConflictException(
                'The repair status changed concurrently. Retry the request.',
              );
            }
          }
        }

        return tx.diagnosis.create({
          data: {
            shopId,
            repairTicketId: repair.id,
            findings: dto.findings.trim(),
            recommendedFix: this.optionalText(dto.recommendedFix),
            internalNotes: this.optionalText(dto.internalNotes),
          },
          select: DIAGNOSIS_SELECT,
        });
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException('A diagnosis already exists for this repair.');
      }
      throw error;
    }
  }

  async findOne(userId: string, shopId: string, repairId: string) {
    return this.prisma.$transaction(async (tx) => {
      const membership = await assertShopPermission(
        tx,
        userId,
        shopId,
        SHOP_PERMISSIONS.DIAGNOSES_READ,
      );
      const canViewInternalNotes =
        membership.role === ShopRole.OWNER ||
        membership.role === ShopRole.ADMIN ||
        membership.role === ShopRole.MANAGER;
      const diagnosis = await tx.diagnosis.findFirst({
        where: {
          repairTicketId: repairId,
          shopId,
          archivedAt: null,
          ...(membership.role === ShopRole.TECHNICIAN
            ? { technicianId: userId }
            : {}),
        },
        select: canViewInternalNotes
          ? DIAGNOSIS_SELECT
          : LIMITED_DIAGNOSIS_SELECT,
      });
      if (!diagnosis) throw new NotFoundException('Diagnosis not found.');
      return diagnosis;
    });
  }

  async update(userId: string, shopId: string, repairId: string, dto: UpdateDiagnosisDto) {
    const data: Prisma.DiagnosisUpdateManyMutationInput = {};
    if (dto.findings !== undefined) data.findings = dto.findings.trim();
    if (dto.recommendedFix !== undefined) data.recommendedFix = this.optionalText(dto.recommendedFix);
    if (dto.internalNotes !== undefined) data.internalNotes = this.optionalText(dto.internalNotes);
    if (Object.keys(data).length === 0) {
      throw new ConflictException('At least one diagnosis field is required.');
    }

    return this.prisma.$transaction(async (tx) => {
      await assertShopPermission(
        tx,
        userId,
        shopId,
        SHOP_PERMISSIONS.DIAGNOSES_MANAGE,
      );
      const result = await tx.diagnosis.updateMany({
        where: { repairTicketId: repairId, shopId, archivedAt: null },
        data,
      });
      if (result.count === 0) throw new NotFoundException('Diagnosis not found.');
      const diagnosis = await tx.diagnosis.findFirst({
        where: { repairTicketId: repairId, shopId, archivedAt: null },
        select: DIAGNOSIS_SELECT,
      });
      if (!diagnosis) throw new NotFoundException('Diagnosis not found.');
      return diagnosis;
    });
  }

  async archive(userId: string, shopId: string, repairId: string) {
    return this.prisma.$transaction(async (tx) => {
      await assertShopPermission(
        tx,
        userId,
        shopId,
        SHOP_PERMISSIONS.DIAGNOSES_MANAGE,
      );
      const archivedAt = new Date();
      const result = await tx.diagnosis.updateMany({
        where: { repairTicketId: repairId, shopId, archivedAt: null },
        data: { archivedAt },
      });
      if (result.count === 0) throw new NotFoundException('Diagnosis not found.');
      const diagnosis = await tx.diagnosis.findFirst({
        where: { repairTicketId: repairId, shopId, archivedAt },
        select: { id: true, repairTicketId: true, archivedAt: true },
      });
      if (!diagnosis) throw new NotFoundException('Diagnosis not found.');
      return diagnosis;
    });
  }

  private optionalText(value: string | null | undefined) {
    return value?.trim() || null;
  }

  private isUniqueConstraintError(
    error: unknown,
  ): error is Prisma.PrismaClientKnownRequestError {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }
}
