import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstimateEventAction,
  EstimateStatus,
  EstimateActorType,
  EstimateItemType,
  Prisma,
  RepairStatus,
} from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { assertShopPermission, SHOP_PERMISSIONS } from '../auth/rbac/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEstimateDto } from './dto/create-estimate.dto';
import { EstimateItemDto } from './dto/estimate-item.dto';
import { ListEstimatesDto } from './dto/list-estimates.dto';
import { UpdateEstimateDto } from './dto/update-estimate.dto';

const MONEY_MAX = new Prisma.Decimal('9999999999.99');
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SHOP_ESTIMATE_SELECT = {
  id: true,
  repairTicketId: true,
  revision: true,
  status: true,
  currencyCode: true,
  subtotal: true,
  tax: true,
  discount: true,
  total: true,
  notes: true,
  sentAt: true,
  tokenExpiresAt: true,
  approvedAt: true,
  rejectedAt: true,
  createdAt: true,
  updatedAt: true,
  items: {
    select: {
      id: true,
      type: true,
      description: true,
      quantity: true,
      unitPrice: true,
      total: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' as const },
  },
  approvalEvents: {
    select: {
      action: true,
      actorType: true,
      rejectionReason: true,
      createdAt: true,
      shopMember: { select: { user: { select: { id: true, name: true } } } },
    },
    orderBy: { createdAt: 'asc' as const },
  },
  repairTicket: {
    select: {
      id: true,
      ticketNumber: true,
      title: true,
      customer: { select: { id: true, name: true } },
    },
  },
} as const;

const PUBLIC_ESTIMATE_SELECT = {
  id: true,
  revision: true,
  status: true,
  currencyCode: true,
  subtotal: true,
  tax: true,
  discount: true,
  total: true,
  notes: true,
  sentAt: true,
  tokenExpiresAt: true,
  approvedAt: true,
  rejectedAt: true,
  items: {
    select: {
      type: true,
      description: true,
      quantity: true,
      unitPrice: true,
      total: true,
    },
    orderBy: { createdAt: 'asc' as const },
  },
  repairTicket: {
    select: {
      ticketNumber: true,
      title: true,
      customer: { select: { name: true } },
      device: { select: { type: true, brand: true, model: true } },
    },
  },
} as const;

type CalculatedItem = {
  type: EstimateItemType;
  description: string;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  total: Prisma.Decimal;
};

type PublicLookup =
  | { kind: 'ok'; estimate: unknown }
  | { kind: 'expired' }
  | { kind: 'used' }
  | { kind: 'conflict' };

@Injectable()
export class EstimatesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, shopId: string, repairId: string, dto: CreateEstimateDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { id: memberId } = await assertShopPermission(
          tx,
          userId,
          shopId,
          SHOP_PERMISSIONS.ESTIMATES_MANAGE,
        );
        const repair = await tx.repairTicket.findFirst({
          where: { id: repairId, shopId },
          select: { id: true },
        });
        if (!repair) throw new NotFoundException('Repair ticket not found.');

        await this.expireDueForRepair(tx, shopId, repairId);
        const latest = await tx.estimate.findFirst({
          where: { shopId, repairTicketId: repairId },
          orderBy: { revision: 'desc' },
          select: { revision: true, status: true },
        });
        if (latest && latest.status !== EstimateStatus.REJECTED && latest.status !== EstimateStatus.EXPIRED) {
          throw new ConflictException('A new revision can only follow a rejected or expired estimate.');
        }

        const amounts = this.calculate(dto.items ?? [], dto.tax ?? '0', dto.discount ?? '0');
        const estimate = await tx.estimate.create({
          data: {
            shopId,
            repairTicketId: repair.id,
            revision: (latest?.revision ?? 0) + 1,
            currencyCode: 'PKR',
            subtotal: amounts.subtotal,
            tax: amounts.tax,
            discount: amounts.discount,
            total: amounts.total,
            notes: this.optionalText(dto.notes),
            items: { create: amounts.items },
          },
          select: SHOP_ESTIMATE_SELECT,
        });
        await tx.estimateApprovalEvent.create({
          data: {
            estimateId: estimate.id,
            action: EstimateEventAction.CREATED,
            actorType: EstimateActorType.SHOP_MEMBER,
            shopMemberId: memberId,
          },
        });
        return estimate;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException('A revision or active sent estimate already exists for this repair.');
      }
      if (this.isSerializationError(error)) {
        throw new ConflictException('The estimate changed concurrently. Retry the request.');
      }
      throw error;
    }
  }

  async findAll(userId: string, shopId: string, query: ListEstimatesDto) {
    return this.prisma.$transaction(async (tx) => {
      await assertShopPermission(
        tx,
        userId,
        shopId,
        SHOP_PERMISSIONS.ESTIMATES_READ,
      );
      await this.expireDueForShop(tx, shopId);
      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const where: Prisma.EstimateWhereInput = {
        shopId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.repairTicketId ? { repairTicketId: query.repairTicketId } : {}),
      };
      const [data, total] = await Promise.all([
        tx.estimate.findMany({
          where,
          select: SHOP_ESTIMATE_SELECT,
          orderBy: [{ createdAt: 'desc' }, { revision: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        tx.estimate.count({ where }),
      ]);
      return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
    });
  }

  async findForRepair(userId: string, shopId: string, repairId: string) {
    return this.prisma.$transaction(async (tx) => {
      await assertShopPermission(
        tx,
        userId,
        shopId,
        SHOP_PERMISSIONS.ESTIMATES_READ,
      );
      const repair = await tx.repairTicket.findFirst({
        where: { id: repairId, shopId },
        select: { id: true },
      });
      if (!repair) throw new NotFoundException('Repair ticket not found.');
      await this.expireDueForRepair(tx, shopId, repairId);
      return tx.estimate.findMany({
        where: { shopId, repairTicketId: repairId },
        select: SHOP_ESTIMATE_SELECT,
        orderBy: { revision: 'desc' },
      });
    });
  }

  async findOne(userId: string, shopId: string, estimateId: string) {
    return this.prisma.$transaction(async (tx) => {
      await assertShopPermission(
        tx,
        userId,
        shopId,
        SHOP_PERMISSIONS.ESTIMATES_READ,
      );
      const record = await tx.estimate.findFirst({
        where: { id: estimateId, shopId },
        select: { repairTicketId: true },
      });
      if (!record) throw new NotFoundException('Estimate not found.');
      await this.expireDueForRepair(tx, shopId, record.repairTicketId);
      const estimate = await tx.estimate.findFirst({
        where: { id: estimateId, shopId },
        select: SHOP_ESTIMATE_SELECT,
      });
      if (!estimate) throw new NotFoundException('Estimate not found.');
      return estimate;
    });
  }

  async update(userId: string, shopId: string, estimateId: string, dto: UpdateEstimateDto) {
    if (dto.items === undefined && dto.tax === undefined && dto.discount === undefined && dto.notes === undefined) {
      throw new BadRequestException('At least one editable estimate field is required.');
    }
    return this.prisma.$transaction(async (tx) => {
      const { id: memberId } = await assertShopPermission(
        tx,
        userId,
        shopId,
        SHOP_PERMISSIONS.ESTIMATES_MANAGE,
      );
      const current = await tx.estimate.findFirst({
        where: { id: estimateId, shopId },
        select: {
          id: true,
          status: true,
          tax: true,
          discount: true,
          items: { select: { type: true, description: true, quantity: true, unitPrice: true } },
        },
      });
      if (!current) throw new NotFoundException('Estimate not found.');
      if (current.status !== EstimateStatus.DRAFT) {
        throw new ConflictException('Only DRAFT estimates can be edited.');
      }

      const sourceItems = dto.items ?? current.items.map((item) => ({
        type: item.type,
        description: item.description,
        quantity: item.quantity.toString(),
        unitPrice: item.unitPrice.toString(),
      }));
      const amounts = this.calculate(
        sourceItems as EstimateItemDto[],
        dto.tax ?? current.tax.toString(),
        dto.discount ?? current.discount.toString(),
      );
      const updated = await tx.estimate.updateMany({
        where: { id: estimateId, shopId, status: EstimateStatus.DRAFT },
        data: {
          subtotal: amounts.subtotal,
          tax: amounts.tax,
          discount: amounts.discount,
          total: amounts.total,
          ...(dto.notes !== undefined ? { notes: this.optionalText(dto.notes) } : {}),
        },
      });
      if (updated.count === 0) throw new ConflictException('Estimate is no longer editable.');
      if (dto.items !== undefined) {
        await tx.estimateItem.deleteMany({ where: { estimateId } });
        if (amounts.items.length > 0) {
          await tx.estimateItem.createMany({ data: amounts.items.map((item) => ({ estimateId, ...item })) });
        }
      }
      await tx.estimateApprovalEvent.create({
        data: {
          estimateId,
          action: EstimateEventAction.UPDATED,
          actorType: EstimateActorType.SHOP_MEMBER,
          shopMemberId: memberId,
        },
      });
      const estimate = await tx.estimate.findFirst({
        where: { id: estimateId, shopId },
        select: SHOP_ESTIMATE_SELECT,
      });
      if (!estimate) throw new NotFoundException('Estimate not found.');
      return estimate;
    });
  }

  async send(userId: string, shopId: string, estimateId: string) {
    const approvalToken = randomBytes(32).toString('base64url');
    const approvalTokenHash = this.hashToken(approvalToken);
    try {
      const sent = await this.prisma.$transaction(async (tx) => {
        const now = await this.databaseNow(tx);
        const tokenExpiresAt = new Date(now.getTime() + TOKEN_TTL_MS);
        const { id: memberId } = await assertShopPermission(
          tx,
          userId,
          shopId,
          SHOP_PERMISSIONS.ESTIMATES_MANAGE,
        );
        const draft = await tx.estimate.findFirst({
          where: { id: estimateId, shopId },
          select: { id: true, repairTicketId: true, status: true },
        });
        if (!draft) throw new NotFoundException('Estimate not found.');
        if (draft.status !== EstimateStatus.DRAFT) {
          throw new ConflictException('Only DRAFT estimates can be sent.');
        }
        const diagnosis = await tx.diagnosis.findFirst({
          where: { repairTicketId: draft.repairTicketId, shopId, archivedAt: null },
          select: { id: true },
        });
        if (!diagnosis) {
          throw new ConflictException('An active diagnosis is required before sending an estimate.');
        }
        const repair = await tx.repairTicket.findFirst({
          where: { id: draft.repairTicketId, shopId },
          select: { id: true, status: true },
        });
        if (!repair) throw new NotFoundException('Repair ticket not found.');
        if (repair.status !== RepairStatus.DIAGNOSING) {
          throw new BadRequestException(
            'An estimate can only be sent while the repair is in DIAGNOSING status.',
          );
        }
        await this.expireDueForRepair(tx, shopId, draft.repairTicketId);
        const activeSent = await tx.estimate.findFirst({
          where: { shopId, repairTicketId: draft.repairTicketId, status: EstimateStatus.SENT },
          select: { id: true },
        });
        if (activeSent) throw new ConflictException('Another estimate is already awaiting customer approval.');
        const result = await tx.estimate.updateMany({
          where: { id: estimateId, shopId, status: EstimateStatus.DRAFT },
          data: {
            status: EstimateStatus.SENT,
            sentAt: now,
            approvalTokenHash,
            tokenExpiresAt,
            tokenUsedAt: null,
          },
        });
        if (result.count === 0) throw new ConflictException('Estimate is no longer a draft.');
        const repairTransition = await tx.repairTicket.updateMany({
          where: {
            id: repair.id,
            shopId,
            status: RepairStatus.DIAGNOSING,
          },
          data: { status: RepairStatus.WAITING_FOR_APPROVAL },
        });
        if (repairTransition.count === 0) {
          throw new ConflictException(
            'The repair status changed concurrently. Retry the request.',
          );
        }
        await tx.estimateApprovalEvent.create({
          data: {
            estimateId,
            action: EstimateEventAction.SENT,
            actorType: EstimateActorType.SHOP_MEMBER,
            shopMemberId: memberId,
          },
        });
        return {
          tokenExpiresAt,
          estimate: await tx.estimate.findFirst({
          where: { id: estimateId, shopId },
          select: SHOP_ESTIMATE_SELECT,
          }),
        };
      });
      const estimate = sent.estimate;
      if (!estimate) throw new NotFoundException('Estimate not found.');
      return { estimate, approvalUrl: `/public/estimates/${approvalToken}`, expiresAt: sent.tokenExpiresAt };
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException('Another estimate is already awaiting customer approval.');
      }
      throw error;
    }
  }

  async findPublic(token: string) {
    const result = await this.lookupPublic(token, async (tx, estimate) => ({
      kind: 'ok' as const,
      estimate: await tx.estimate.findUnique({
        where: { id: estimate.id },
        select: PUBLIC_ESTIMATE_SELECT,
      }),
    }));
    if (result.kind === 'expired') throw new GoneException('Estimate approval link has expired.');
    if (result.kind === 'used') throw new ConflictException('Estimate approval link has already been used.');
    if (result.kind === 'conflict') throw new ConflictException('Estimate is not awaiting customer approval.');
    return result.estimate;
  }

  async respondPublic(token: string, action: 'APPROVED' | 'REJECTED', reason?: string) {
    const result = await this.lookupPublic(token, async (tx, estimate) => {
      const now = await this.databaseNow(tx);
      const status = action === 'APPROVED' ? EstimateStatus.APPROVED : EstimateStatus.REJECTED;
      const updated = await tx.estimate.updateMany({
        where: {
          id: estimate.id,
          status: EstimateStatus.SENT,
          tokenUsedAt: null,
          tokenExpiresAt: { gt: now },
        },
        data: {
          status,
          tokenUsedAt: now,
          ...(action === 'APPROVED' ? { approvedAt: now } : { rejectedAt: now }),
        },
      });
      if (updated.count === 0) {
        const current = await tx.estimate.findUnique({ where: { id: estimate.id }, select: { status: true } });
        return current?.status === EstimateStatus.EXPIRED
          ? { kind: 'expired' as const }
          : { kind: 'used' as const };
      }
      const repairTransition = await tx.repairTicket.updateMany({
        where: {
          id: estimate.repairTicketId,
          shopId: estimate.shopId,
          status: RepairStatus.WAITING_FOR_APPROVAL,
        },
        data: {
          status:
            action === 'APPROVED'
              ? RepairStatus.APPROVED
              : RepairStatus.DIAGNOSING,
        },
      });
      if (repairTransition.count === 0) {
        throw new ConflictException(
          'The repair status changed concurrently. The estimate response was rolled back.',
        );
      }
      await tx.estimateApprovalEvent.create({
        data: {
          estimateId: estimate.id,
          action: action === 'APPROVED' ? EstimateEventAction.APPROVED : EstimateEventAction.REJECTED,
          actorType: EstimateActorType.CUSTOMER_LINK,
          ...(action === 'REJECTED' ? { rejectionReason: reason!.trim() } : {}),
        },
      });
      const estimateResponse = await tx.estimate.findUnique({
        where: { id: estimate.id },
        select: PUBLIC_ESTIMATE_SELECT,
      });
      return { kind: 'ok' as const, estimate: estimateResponse };
    });
    if (result.kind === 'expired') throw new GoneException('Estimate approval link has expired.');
    if (result.kind === 'used') throw new ConflictException('Estimate approval link has already been used.');
    if (result.kind === 'conflict') throw new ConflictException('Estimate is not awaiting customer approval.');
    return {
      estimate: result.estimate,
      response: { status: action, ...(action === 'REJECTED' ? { reason: reason!.trim() } : {}) },
    };
  }

  private async lookupPublic(
    token: string,
    whenUsable: (tx: Prisma.TransactionClient, estimate: { id: string; shopId: string; repairTicketId: string; status: EstimateStatus; tokenUsedAt: Date | null; tokenExpiresAt: Date | null }) => Promise<PublicLookup>,
  ): Promise<PublicLookup> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new NotFoundException('Approval link not found.');
    const approvalTokenHash = this.hashToken(token);
    const outcome = await this.prisma.$transaction(async (tx): Promise<PublicLookup> => {
      const estimate = await tx.estimate.findUnique({
        where: { approvalTokenHash },
        select: {
          id: true,
          shopId: true,
          repairTicketId: true,
          status: true,
          tokenUsedAt: true,
          tokenExpiresAt: true,
        },
      });
      if (!estimate) throw new NotFoundException('Approval link not found.');
      if (estimate.tokenUsedAt) return { kind: 'used' };
      if (estimate.status === EstimateStatus.EXPIRED) return { kind: 'expired' };
      if (estimate.status !== EstimateStatus.SENT) return { kind: 'conflict' };
      const now = await this.databaseNow(tx);
      if (!estimate.tokenExpiresAt || estimate.tokenExpiresAt <= now) {
        await this.expireEstimate(tx, estimate.id, estimate.repairTicketId, estimate.shopId, now);
        return { kind: 'expired' };
      }
      return whenUsable(tx, estimate);
    });
    return outcome;
  }

  private async expireDueForRepair(tx: Prisma.TransactionClient, shopId: string, repairTicketId: string) {
    const now = await this.databaseNow(tx);
    const due = await tx.estimate.findMany({
      where: {
        shopId,
        repairTicketId,
        status: EstimateStatus.SENT,
        tokenUsedAt: null,
        tokenExpiresAt: { lte: now },
      },
      select: { id: true, repairTicketId: true, shopId: true },
    });
    for (const estimate of due) {
      await this.expireEstimate(
        tx,
        estimate.id,
        estimate.repairTicketId,
        estimate.shopId,
        now,
      );
    }
  }

  private async expireDueForShop(tx: Prisma.TransactionClient, shopId: string) {
    const now = await this.databaseNow(tx);
    const due = await tx.estimate.findMany({
      where: {
        shopId,
        status: EstimateStatus.SENT,
        tokenUsedAt: null,
        tokenExpiresAt: { lte: now },
      },
      select: { id: true, repairTicketId: true, shopId: true },
    });
    for (const estimate of due) {
      await this.expireEstimate(
        tx,
        estimate.id,
        estimate.repairTicketId,
        estimate.shopId,
        now,
      );
    }
  }

  private async databaseNow(tx: Prisma.TransactionClient): Promise<Date> {
    const [row] = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
    return row.now;
  }

  private async expireEstimate(
    tx: Prisma.TransactionClient,
    estimateId: string,
    repairTicketId: string,
    shopId: string,
    now: Date,
  ) {
    const result = await tx.estimate.updateMany({
      where: {
        id: estimateId,
        status: EstimateStatus.SENT,
        tokenUsedAt: null,
        tokenExpiresAt: { lte: now },
      },
      data: { status: EstimateStatus.EXPIRED },
    });
    if (result.count > 0) {
      await tx.repairTicket.updateMany({
        where: {
          id: repairTicketId,
          shopId,
          status: RepairStatus.WAITING_FOR_APPROVAL,
        },
        data: { status: RepairStatus.DIAGNOSING },
      });
      await tx.estimateApprovalEvent.create({
        data: {
          estimateId,
          action: EstimateEventAction.EXPIRED,
          actorType: EstimateActorType.SYSTEM,
        },
      });
    }
  }

  private calculate(itemsDto: EstimateItemDto[], taxText: string, discountText: string) {
    const items: CalculatedItem[] = itemsDto.map((item) => {
      const quantity = new Prisma.Decimal(item.quantity);
      const unitPrice = this.decimal(item.unitPrice, 'Unit price');
      if (!quantity.gt(0)) throw new BadRequestException('Quantity must be greater than zero.');
      if (item.type === EstimateItemType.PART && !quantity.isInteger()) {
        throw new BadRequestException('PART quantities must be whole numbers.');
      }
      if (unitPrice.isNegative()) throw new BadRequestException('Unit price cannot be negative.');
      const total = quantity.mul(unitPrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      this.assertMoneyRange(total, 'Line total');
      return {
        type: item.type,
        description: item.description.trim(),
        quantity,
        unitPrice,
        total,
      };
    });
    const subtotal = items.reduce((sum, item) => sum.plus(item.total), new Prisma.Decimal(0))
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const tax = this.decimal(taxText, 'Tax');
    const discount = this.decimal(discountText, 'Discount');
    if (tax.isNegative() || discount.isNegative()) {
      throw new BadRequestException('Tax and discount must be non-negative.');
    }
    if (discount.gt(subtotal)) throw new BadRequestException('Discount cannot exceed subtotal.');
    const total = subtotal.minus(discount).plus(tax).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    this.assertMoneyRange(subtotal, 'Subtotal');
    this.assertMoneyRange(tax, 'Tax');
    this.assertMoneyRange(discount, 'Discount');
    this.assertMoneyRange(total, 'Total');
    return { items, subtotal, tax, discount, total };
  }

  private decimal(value: string, label: string) {
    try {
      return new Prisma.Decimal(value);
    } catch {
      throw new BadRequestException(`${label} must be a valid decimal amount.`);
    }
  }

  private assertMoneyRange(value: Prisma.Decimal, label: string) {
    if (value.isNegative() || value.gt(MONEY_MAX)) {
      throw new BadRequestException(`${label} exceeds the supported currency range.`);
    }
  }

  private optionalText(value: string | null | undefined) {
    return value?.trim() || null;
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private isUniqueConstraintError(error: unknown): error is Prisma.PrismaClientKnownRequestError {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }

  private isSerializationError(error: unknown): error is Prisma.PrismaClientKnownRequestError {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
  }
}
