import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { jest } from '@jest/globals';
import { PaymentMethod, Prisma, ShopRole } from '@prisma/client';
import request from 'supertest';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ShopAuthorizationGuard } from '../auth/rbac/shop-authorization.guard';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

describe('Payments HTTP integration', () => {
  let app: INestApplication;
  let database: any;
  let invoice: any;
  let payments: any[];
  let nextId: number;

  beforeEach(async () => {
    invoice = {
      id: 'invoice_1',
      shopId: 'shop_1',
      total: new Prisma.Decimal('100.00'),
      currencyCode: 'PKR',
    };
    payments = [];
    nextId = 1;
    const roles: Record<string, ShopRole> = {
      owner: ShopRole.OWNER,
      technician: ShopRole.TECHNICIAN,
      admin: ShopRole.ADMIN,
      manager: ShopRole.MANAGER,
      receptionist: ShopRole.RECEPTIONIST,
    };

    const tx: any = {
      shopMember: {
        findFirst: jest.fn(async ({ where }: any) =>
          roles[where.userId]
            ? {
                role: roles[where.userId],
                user: { id: where.userId, name: `${where.userId} name` },
              }
            : null,
        ),
      },
      invoice: {
        findFirst: jest.fn(async ({ where }: any) =>
          invoice.id === where.id && invoice.shopId === where.shopId
            ? invoice
            : null,
        ),
      },
      payment: {
        findMany: jest.fn(async ({ where, skip, take }: any) =>
          payments
            .filter(
              (payment) =>
                payment.invoiceId === where.invoiceId &&
                payment.shopId === where.shopId,
            )
            .sort(
              (a, b) =>
                b.createdAt.getTime() - a.createdAt.getTime() ||
                b.id.localeCompare(a.id),
            )
            .slice(skip, skip + take),
        ),
        findFirst: jest.fn(async ({ where }: any) => {
          const payment = payments.find(
            (row) => row.id === where.id && row.shopId === where.shopId,
          );
          return payment ? { ...payment, invoice } : null;
        }),
        count: jest.fn(
          async ({ where }: any) =>
            payments.filter(
              (payment) =>
                payment.invoiceId === where.invoiceId &&
                payment.shopId === where.shopId,
            ).length,
        ),
        aggregate: jest.fn(async ({ where }: any) => {
          const active = payments.filter(
            (payment) =>
              payment.invoiceId === where.invoiceId &&
              payment.shopId === where.shopId &&
              payment.voidedAt === null,
          );
          const amount = active.reduce(
            (sum, payment) => sum.plus(payment.amount),
            new Prisma.Decimal(0),
          );
          return { _sum: { amount: active.length ? amount : null } };
        }),
        create: jest.fn(async ({ data }: any) => {
          const now = new Date();
          const row = {
            id: `payment_${nextId++}`,
            ...data,
            receivedAt: data.receivedAt ?? now,
            createdAt: now,
            voidedAt: null,
            voidReason: null,
            voidedByUserId: null,
            voidedByName: null,
          };
          payments.push(row);
          return row;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const row = payments.find((payment) => payment.id === where.id);
          Object.assign(row, data);
          return row;
        }),
      },
      $queryRaw: jest.fn(
        async (strings: TemplateStringsArray, id: string, shopId: string) => {
          const query = strings.join('');
          if (query.includes('"Payment"')) {
            return payments.some(
              (payment) => payment.id === id && payment.shopId === shopId,
            )
              ? [{ id }]
              : [];
          }
          return invoice.id === id && invoice.shopId === shopId ? [{ id }] : [];
        },
      ),
    };

    database = {
      shopMember: tx.shopMember,
      $transaction: jest.fn(
        async (callback: (transaction: unknown) => unknown) => callback(tx),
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
      controllers: [PaymentsController],
      providers: [
        PaymentsService,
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

  const auth = (userId = 'owner') => ({ Authorization: `Bearer ${userId}` });

  it('records partial and exact payments over HTTP and rejects an overpayment', async () => {
    await request(app.getHttpServer())
      .post('/shops/shop_1/invoices/invoice_1/payments')
      .set(auth())
      .send({
        amount: '35.25',
        method: 'CASH',
        reference: ' R-1 ',
        notes: ' note ',
      })
      .expect(201)
      .expect(({ body }) => {
        expect(body.summary).toMatchObject({
          invoiceTotal: '100.00',
          amountPaid: '35.25',
          balanceDue: '64.75',
          paymentStatus: 'PARTIALLY_PAID',
          currencyCode: 'PKR',
        });
        expect(body.payment).toMatchObject({
          reference: 'R-1',
          notes: 'note',
          recordedBy: { userId: 'owner', name: 'owner name' },
        });
      });

    await request(app.getHttpServer())
      .post('/shops/shop_1/invoices/invoice_1/payments')
      .set(auth())
      .send({ amount: '64.75', method: 'CARD' })
      .expect(201)
      .expect(({ body }) =>
        expect(body.summary).toMatchObject({
          amountPaid: '100.00',
          balanceDue: '0.00',
          paymentStatus: 'PAID',
        }),
      );

    await request(app.getHttpServer())
      .post('/shops/shop_1/invoices/invoice_1/payments')
      .set(auth())
      .send({ amount: '0.01', method: 'OTHER' })
      .expect(409);
  });

  it('enforces strict DTO validation including unknown fields and amount precision', async () => {
    for (const body of [
      { amount: '1.001', method: 'CASH' },
      { amount: '-1.00', method: 'CASH' },
      { amount: '10000000000.00', method: 'CASH' },
      { amount: '1.00', method: 'BITCOIN' },
      { amount: '1.00', method: 'CASH', extra: 'rejected' },
      { amount: '1.00', method: 'CASH', receivedAt: 'not-a-date' },
    ]) {
      await request(app.getHttpServer())
        .post('/shops/shop_1/invoices/invoice_1/payments')
        .set(auth())
        .send(body)
        .expect(400);
    }
  });

  it('allows technicians to view paginated history without internal notes or actor data', async () => {
    await request(app.getHttpServer())
      .post('/shops/shop_1/invoices/invoice_1/payments')
      .set(auth())
      .send({
        amount: '10.00',
        method: 'MOBILE_WALLET',
        notes: 'OWNER ONLY NOTE',
      })
      .expect(201);

    await request(app.getHttpServer())
      .get('/shops/shop_1/invoices/invoice_1/payments?page=1&limit=1')
      .set(auth('technician'))
      .expect(200)
      .expect(({ body }) => {
        expect(body.meta).toEqual({
          page: 1,
          limit: 1,
          total: 1,
          totalPages: 1,
        });
        expect(body.summary).toMatchObject({
          amountPaid: '10.00',
          balanceDue: '90.00',
        });
        expect(body.data[0]).not.toHaveProperty('notes');
        expect(body.data[0]).not.toHaveProperty('recordedBy');
        expect(body.data[0]).not.toHaveProperty('voidReason');
      });
  });

  it.each(['admin', 'manager', 'receptionist'])(
    'denies %s payment access',
    async (role) => {
      await request(app.getHttpServer())
        .get('/shops/shop_1/invoices/invoice_1/payments')
        .set(auth(role))
        .expect(403);
      await request(app.getHttpServer())
        .post('/shops/shop_1/invoices/invoice_1/payments')
        .set(auth(role))
        .send({ amount: '1.00', method: 'CASH' })
        .expect(403);
    },
  );

  it('requires authentication and hides cross-shop invoices', async () => {
    await request(app.getHttpServer())
      .get('/shops/shop_1/invoices/invoice_1/payments')
      .expect(401);
    await request(app.getHttpServer())
      .get('/shops/other-shop/invoices/invoice_1/payments')
      .set(auth())
      .expect(404);
  });

  it('voids a payment once and rejects a repeated void over HTTP', async () => {
    const created = await request(app.getHttpServer())
      .post('/shops/shop_1/invoices/invoice_1/payments')
      .set(auth())
      .send({ amount: '15.00', method: PaymentMethod.CASH })
      .expect(201);
    const paymentId = created.body.payment.id as string;

    await request(app.getHttpServer())
      .post(`/shops/shop_1/payments/${paymentId}/void`)
      .set(auth())
      .send({ reason: '  Wrong entry  ' })
      .expect(201)
      .expect(({ body }) => {
        expect(body.payment).toMatchObject({
          status: 'VOIDED',
          voidReason: 'Wrong entry',
          voidedBy: { userId: 'owner', name: 'owner name' },
        });
        expect(body.summary).toMatchObject({
          amountPaid: '0.00',
          balanceDue: '100.00',
        });
      });

    await request(app.getHttpServer())
      .post(`/shops/shop_1/payments/${paymentId}/void`)
      .set(auth())
      .send({ reason: 'Again' })
      .expect(409);
  });
});
