import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { jest } from '@jest/globals';
import { RepairStatus, ShopRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ShopAuthorizationGuard } from '../auth/rbac/shop-authorization.guard';
import { DiagnosesController } from '../diagnoses/diagnoses.controller';
import { DiagnosesService } from '../diagnoses/diagnoses.service';
import { PrismaService } from '../prisma/prisma.service';
import { RepairsController } from './repairs.controller';
import { RepairsService } from './repairs.service';

describe('shop-scoped repair authorization over HTTP', () => {
  let app: INestApplication<App>;
  let transaction: any;
  let database: any;

  const assignments: Record<string, string> = {
    repair_a: 'tech_a',
    repair_b: 'tech_b',
  };
  const roles: Record<string, ShopRole> = {
    owner: ShopRole.OWNER,
    receptionist: ShopRole.RECEPTIONIST,
    tech_a: ShopRole.TECHNICIAN,
    tech_b: ShopRole.TECHNICIAN,
  };
  const statuses: Record<string, RepairStatus> = {
    repair_a: RepairStatus.DIAGNOSING,
    repair_b: RepairStatus.DIAGNOSING,
  };

  const auth = (userId: string) => ({
    Authorization: `Bearer ${userId}`,
  });

  const repairRecord = (id: string) => ({
    id,
    ticketNumber: id.toUpperCase(),
    title: 'Screen repair',
    problemDescription: 'Cracked screen',
    status: statuses[id],
    customer: { id: 'customer_1', name: 'Customer' },
    device: { id: 'device_1', type: 'MOBILE', brand: 'Example', model: 'X1' },
    diagnosis: { technician: { id: assignments[id], name: assignments[id] } },
  });

  beforeEach(async () => {
    statuses.repair_a = RepairStatus.DIAGNOSING;
    statuses.repair_b = RepairStatus.DIAGNOSING;
    transaction = {
      shopMember: {
        findFirst: jest.fn(async ({ where }: any) =>
          roles[where.userId]
            ? { id: `member_${where.userId}`, role: roles[where.userId] }
            : null,
        ),
      },
      repairTicket: {
        findFirst: jest.fn(async ({ where }: any) => {
          if (!assignments[where.id]) return null;
          if (
            where.diagnosis?.is?.technicianId &&
            assignments[where.id] !== where.diagnosis.is.technicianId
          ) {
            return null;
          }
          return {
            ...repairRecord(where.id),
            status: statuses[where.id],
          };
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          if (
            where.diagnosis?.is?.technicianId &&
            assignments[where.id] !== where.diagnosis.is.technicianId
          ) {
            return { count: 0 };
          }
          if (where.status && statuses[where.id] !== where.status) {
            return { count: 0 };
          }
          statuses[where.id] = data.status;
          return { count: 1 };
        }),
      },
      diagnosis: {
        findFirst: jest.fn(async ({ where, select }: any) => {
          if (!assignments[where.repairTicketId]) return null;
          if (
            where.technicianId &&
            assignments[where.repairTicketId] !== where.technicianId
          ) {
            return null;
          }
          return {
            id: `diagnosis_${where.repairTicketId}`,
            repairTicketId: where.repairTicketId,
            findings: 'Screen is cracked',
            recommendedFix: 'Replace screen',
            ...(select.internalNotes
              ? { internalNotes: 'Internal workshop note' }
              : {}),
            createdAt: new Date('2026-12-01T10:00:00.000Z'),
            updatedAt: new Date('2026-12-02T10:00:00.000Z'),
            technician: {
              id: assignments[where.repairTicketId],
              name: assignments[where.repairTicketId],
            },
          };
        }),
      },
    };
    database = {
      shopMember: transaction.shopMember,
      $transaction: jest.fn(
        async (callback: (tx: unknown) => unknown) => callback(transaction),
      ),
    };
    const jwtService = {
      verifyAsync: jest.fn(async (token: string) => ({
        sub: token,
        iat: Math.floor(Date.now() / 1000) - 1,
        exp: Math.floor(Date.now() / 1000) + 60,
      })),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [RepairsController, DiagnosesController],
      providers: [
        RepairsService,
        DiagnosesService,
        { provide: PrismaService, useValue: database },
        { provide: JwtService, useValue: jwtService },
        JwtAuthGuard,
        ShopAuthorizationGuard,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => app?.close());

  it('limits technicians to their assigned repairs and diagnoses over HTTP', async () => {
    await request(app.getHttpServer())
      .get('/shops/shop_1/repairs/repair_a')
      .set(auth('tech_a'))
      .expect(200);
    await request(app.getHttpServer())
      .get('/shops/shop_1/repairs/repair_b')
      .set(auth('tech_a'))
      .expect(404);
    await request(app.getHttpServer())
      .patch('/shops/shop_1/repairs/repair_b')
      .set(auth('tech_a'))
      .send({ title: 'Changed' })
      .expect(403);

    await request(app.getHttpServer())
      .get('/shops/shop_1/repairs/repair_a/diagnosis')
      .set(auth('tech_a'))
      .expect(200)
      .expect(({ body }) => {
        expect(body).not.toHaveProperty('internalNotes');
      });
    await request(app.getHttpServer())
      .get('/shops/shop_1/repairs/repair_b/diagnosis')
      .set(auth('tech_a'))
      .expect(404);
    await request(app.getHttpServer())
      .patch('/shops/shop_1/repairs/repair_a/diagnosis')
      .set(auth('tech_a'))
      .send({ findings: 'Changed' })
      .expect(403);
  });

  it('redacts receptionist diagnosis notes and denies restricted repair actions', async () => {
    await request(app.getHttpServer())
      .get('/shops/shop_1/repairs/repair_a/diagnosis')
      .set(auth('receptionist'))
      .expect(200)
      .expect(({ body }) => {
        expect(body).not.toHaveProperty('internalNotes');
      });
    await request(app.getHttpServer())
      .patch('/shops/shop_1/repairs/repair_a/status')
      .set(auth('receptionist'))
      .send({ status: RepairStatus.DIAGNOSING })
      .expect(403);
    await request(app.getHttpServer())
      .delete('/shops/shop_1/repairs/repair_a')
      .set(auth('receptionist'))
      .expect(403);
    await request(app.getHttpServer())
      .post('/shops/shop_1/repairs/repair_a/tracking-link')
      .set(auth('receptionist'))
      .expect(403);
    expect(transaction.repairTicket.updateMany).not.toHaveBeenCalled();
  });

  it('enforces technician transition limits after route authorization', async () => {
    await request(app.getHttpServer())
      .patch('/shops/shop_1/repairs/repair_a/status')
      .set(auth('tech_a'))
      .send({ status: RepairStatus.IN_PROGRESS })
      .expect(200)
      .expect(({ body }) => {
        expect(body.status).toBe(RepairStatus.IN_PROGRESS);
      });

    await request(app.getHttpServer())
      .patch('/shops/shop_1/repairs/repair_a/status')
      .set(auth('tech_a'))
      .send({ status: RepairStatus.CANCELLED })
      .expect(400);
  });
});
